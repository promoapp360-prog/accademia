// Calendario call: calcolo degli slot liberi (ora italiana) e prenotazione senza sovrapposizioni.
const TZ = 'Europe/Rome';

function tzOffsetMinutes(date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
    .formatToParts(date).find((p) => p.type === 'timeZoneName').value; // es. "GMT+01:00"
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10));
}

// Converte data/ora italiana in istante UTC
export function romeToUtc(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - tzOffsetMinutes(new Date(guess)) * 60000;
  t = guess - tzOffsetMinutes(new Date(t)) * 60000;
  return new Date(t);
}

export function romeParts(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(date).map((p) => [p.type, p.value]));
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday];
  return { y: +parts.year, m: +parts.month, d: +parts.day, weekday: wd, iso: `${parts.year}-${parts.month}-${parts.day}` };
}

const hm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; };

// Tutti gli slot teorici di un giorno (orari settimanali + orari straordinari), in ordine.
// Un giorno "chiuso" (blackout) esclude gli orari settimanali ma non quelli straordinari aggiunti per quella data.
function candidateSlots(p, booking, rules, extras, blackout) {
  const slot = Math.max(10, Number(booking.slot_minutes) || 30);
  const step = slot + Math.max(0, Number(booking.buffer_minutes) || 0);
  const ranges = [...(blackout.has(p.iso) ? [] : rules.filter((x) => x.weekday === p.weekday)), ...extras.filter((x) => x.day === p.iso)];
  const seen = new Set(); const out = [];
  for (const r of ranges) {
    const s = hm(r.start_time); const e = hm(r.end_time);
    if (s === null || e === null) continue;
    for (let t = s; t + slot <= e; t += step) {
      const start = romeToUtc(p.y, p.m, p.d, Math.floor(t / 60), t % 60);
      if (seen.has(start.getTime())) continue;
      seen.add(start.getTime());
      out.push({ start, end: new Date(start.getTime() + slot * 60000) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

async function loadCalendarData(db, from, until) {
  const rules = (await db.query('SELECT weekday, start_time, end_time FROM availability_rules')).rows;
  const extras = (await db.query(`SELECT id, to_char(day, 'YYYY-MM-DD') AS day, start_time, end_time FROM availability_extra WHERE day >= ($1::timestamptz AT TIME ZONE 'Europe/Rome')::date - 1 AND day <= ($2::timestamptz AT TIME ZONE 'Europe/Rome')::date + 1`, [from, until])).rows;
  const blackout = new Set((await db.query(`SELECT to_char(day, 'YYYY-MM-DD') AS d FROM blackout_days`)).rows.map((r) => r.d));
  const busy = (await db.query(`SELECT id, starts_at, ends_at, status FROM bookings WHERE status <> 'cancelled' AND ends_at > $1 AND starts_at < $2`, [from, until])).rows;
  const blocks = (await db.query(`SELECT id, starts_at, ends_at FROM slot_blocks WHERE ends_at > $1 AND starts_at < $2`, [from, until])).rows;
  return { rules, extras, blackout, busy, blocks };
}

const overlaps = (a, list) => list.find((b) => a.start < new Date(b.ends_at) && a.end > new Date(b.starts_at));

// Orari prenotabili online nei prossimi giorni, raggruppati per giorno
export async function availableSlots(db, booking, { now = new Date() } = {}) {
  if (!booking.enabled) return [];
  const daysAhead = Math.min(90, Math.max(1, Number(booking.days_ahead) || 21));
  const minStart = new Date(now.getTime() + (Number(booking.min_notice_hours) || 0) * 3600000);
  const until = new Date(now.getTime() + (daysAhead + 1) * 86400000);
  const data = await loadCalendarData(db, now, until);
  if (!data.rules.length && !data.extras.length) return [];
  const days = [];
  for (let i = 0; i <= daysAhead; i++) {
    const p = romeParts(new Date(now.getTime() + i * 86400000));
    if (days.some((d) => d.iso === p.iso)) continue;
    const slots = candidateSlots(p, booking, data.rules, data.extras, data.blackout)
      .filter((s) => s.start >= minStart && !overlaps(s, data.busy) && !overlaps(s, data.blocks));
    if (slots.length) days.push({ iso: p.iso, slots });
  }
  return days;
}

// Vista completa di un giorno per il gestionale: ogni slot con il suo stato
export async function daySchedule(db, booking, iso, { now = new Date() } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  const p = romeParts(romeToUtc(y, m, d, 12, 0));
  const from = romeToUtc(y, m, d, 0, 0); const until = new Date(from.getTime() + 86400000 + 3600000);
  const data = await loadCalendarData(db, from, until);
  const slots = candidateSlots(p, booking, data.rules, data.extras, data.blackout).map((s) => {
    const bk = overlaps(s, data.busy); const bl = overlaps(s, data.blocks);
    return { ...s, state: bk ? 'booked' : bl ? 'blocked' : s.start < now ? 'past' : 'free', bookingId: bk?.id, blockId: bl?.id };
  });
  return { slots, closed: data.blackout.has(iso), extras: data.extras.filter((x) => x.day === iso), bookings: data.busy };
}

export class SlotTakenError extends Error {}

// Due inserimenti contemporanei sullo stesso orario: PostgreSQL ne accetta uno e all'altro
// risponde con violazione del vincolo di esclusione (23P01) oppure, se entrambi hanno già
// scritto la riga, interrompe uno dei due con un deadlock (40P01). In entrambi i casi
// l'orario è stato preso da un'altra persona.
export const isSlotConflict = (e) => e?.code === '23P01' || e?.code === '40P01';

// Prenota uno slot: deve essere tra quelli disponibili; la sovrapposizione è comunque impedita dal database.
export async function bookSlot(db, booking, { contactId, courseId, startIso, mode, notes = '' }) {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) throw new SlotTakenError('Orario non valido.');
  const days = await availableSlots(db, booking);
  const match = days.flatMap((d) => d.slots).find((s) => s.start.getTime() === start.getTime());
  if (!match) throw new SlotTakenError('L\'orario scelto non è più disponibile. Scegline un altro.');
  const status = booking.confirmation === 'auto' ? 'confirmed' : 'pending';
  try {
    const r = await db.query(`INSERT INTO bookings(contact_id, course_id, starts_at, ends_at, status, mode, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, status`,
      [contactId, courseId, match.start, match.end, status, mode, notes]);
    return r.rows[0];
  } catch (e) {
    if (isSlotConflict(e)) throw new SlotTakenError('L\'orario scelto è appena stato prenotato. Scegline un altro.');
    throw e;
  }
}
