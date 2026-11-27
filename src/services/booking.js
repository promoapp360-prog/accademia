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

export async function availableSlots(db, booking, { now = new Date() } = {}) {
  if (!booking.enabled) return [];
  const slot = Math.max(10, Number(booking.slot_minutes) || 30);
  const step = slot + Math.max(0, Number(booking.buffer_minutes) || 0);
  const daysAhead = Math.min(90, Math.max(1, Number(booking.days_ahead) || 21));
  const minStart = new Date(now.getTime() + (Number(booking.min_notice_hours) || 0) * 3600000);
  const rules = (await db.query('SELECT weekday, start_time, end_time FROM availability_rules')).rows;
  if (!rules.length) return [];
  const blackout = new Set((await db.query(`SELECT to_char(day, 'YYYY-MM-DD') AS d FROM blackout_days`)).rows.map((r) => r.d));
  const until = new Date(now.getTime() + (daysAhead + 1) * 86400000);
  const busy = (await db.query(`SELECT starts_at, ends_at FROM bookings WHERE status <> 'cancelled' AND ends_at > $1 AND starts_at < $2`, [now, until])).rows;
  const days = [];
  for (let i = 0; i <= daysAhead; i++) {
    const p = romeParts(new Date(now.getTime() + i * 86400000));
    if (blackout.has(p.iso)) continue;
    const slots = [];
    for (const r of rules.filter((x) => x.weekday === p.weekday)) {
      const s = hm(r.start_time); const e = hm(r.end_time);
      if (s === null || e === null) continue;
      for (let t = s; t + slot <= e; t += step) {
        const start = romeToUtc(p.y, p.m, p.d, Math.floor(t / 60), t % 60);
        const end = new Date(start.getTime() + slot * 60000);
        if (start < minStart) continue;
        if (busy.some((b) => start < new Date(b.ends_at) && end > new Date(b.starts_at))) continue;
        slots.push({ start, end });
      }
    }
    slots.sort((a, b) => a.start - b.start);
    if (slots.length) days.push({ iso: p.iso, slots });
  }
  return days;
}

export class SlotTakenError extends Error {}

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
    if (e.code === '23P01') throw new SlotTakenError('L\'orario scelto è appena stato prenotato. Scegline un altro.');
    throw e;
  }
}
