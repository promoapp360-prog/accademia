// "Prenota una call": calendario pubblico in tre passaggi, conferma con .ics, richiamata se il calendario è chiuso;
// calendario del gestionale con cui Mariangela apre e chiude orari e giornate in autonomia.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, ADMIN, VALID_FORM } from './helpers.js';
import { invalidateSettings } from '../src/services/settings.js';
import { availableSlots, romeParts } from '../src/services/booking.js';

let ctx; let admin;
const BK = { enabled: true, slot_minutes: 30, buffer_minutes: 0, days_ahead: 14, min_notice_hours: 0, confirmation: 'manual', modes: ['telefono', 'video'] };
const setBooking = async (patch) => { await ctx.db.query(`UPDATE settings SET value = value || $1::jsonb WHERE key = 'booking'`, [patch]); invalidateSettings(); };
const flat = async () => (await availableSlots(ctx.db, { ...BK, ...(await ctx.db.query(`SELECT value FROM settings WHERE key = 'booking'`)).rows[0].value })).flatMap((d) => d.slots);

before(async () => {
  ctx = await setup();
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
});
after(() => ctx.close());

test('calendario chiuso: la pagina raccoglie comunque il contatto ("Ti richiamiamo noi")', async () => {
  const c = new Client(ctx.base);
  const p = await c.get('/call?corso=1&from=/l/promo&utm_campaign=ig');
  assert.match(p.text, /Il calendario delle call aprirà a breve/); assert.match(p.text, /action="\/call\/richiamami"/);
  const r = await c.post('/call/richiamami', { ...VALID_FORM, email: 'richiama@example.test', phone: '3401010101', when: 'pomeriggio', source_page: '/l/promo', utm_campaign: 'ig', course_id: '1' });
  assert.equal(r.status, 303);
  const ev = (await ctx.db.query(`SELECT e.message, e.campaign, e.source_page, st.label, c.next_followup_at FROM contact_events e JOIN contacts c ON c.id = e.contact_id LEFT JOIN crm_statuses st ON st.id = c.status_id WHERE c.email = 'richiama@example.test'`)).rows[0];
  assert.match(ev.message, /richiamata nel pomeriggio/); assert.equal(ev.campaign, 'ig'); assert.equal(ev.source_page, '/l/promo');
  assert.equal(ev.label, 'Da ricontattare'); assert.ok(ev.next_followup_at);
});

test('Mariangela apre le prenotazioni e aggiunge orari dal calendario del gestionale', async () => {
  await setBooking({ ...BK, enabled: false });
  const tomorrow = romeParts(new Date(Date.now() + 86400000)).iso;
  await admin.post('/admin/call/extra', { day: tomorrow, start_time: '10:00', end_time: '12:00', back: tomorrow });
  await admin.post('/admin/call/apertura', { back: tomorrow });
  invalidateSettings();
  const cal = await admin.get(`/admin/call/calendario?da=${tomorrow}`);
  assert.match(cal.text, /Prenotazioni online aperte/);
  assert.equal((cal.text.match(/aw-slot is-free/g) || []).length, 4, '4 slot da 30 minuti tra le 10 e le 12');
  assert.equal((await flat()).length, 4);
  assert.equal((await admin.post('/admin/call/extra', { day: tomorrow, start_time: '12:00', end_time: '11:00' })).status, 303);
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM availability_extra')).rows[0].n, 1, 'orario invertito rifiutato');
});

test('flusso pubblico: giorno → orario → dati → conferma, con riepilogo, .ics e Lead', async () => {
  const slots = await flat();
  const day = romeParts(slots[0].start).iso;
  const c = new Client(ctx.base);
  const p1 = await c.get('/call?corso=1&utm_campaign=ig');
  assert.match(p1.text, /class="cal-cell cal-open[^"]*is-selected/); assert.match(p1.text, /Scegli un giorno evidenziato/);
  assert.match(p1.text, /Prenota una consulenza gratuita/); assert.match(p1.text, /dura 30 minuti e si svolge al telefono o in videochiamata/);
  const timeLink = /href="(\/call\?[^"]*ora=[^"#]+)#dati"/.exec(p1.text)[1].replace(/&amp;/g, '&');
  assert.match(timeLink, /corso=1/); assert.match(timeLink, /utm_campaign=ig/);
  const p2 = await c.get(timeLink);
  assert.match(p2.text, /Conferma la prenotazione/); assert.match(p2.text, /dalle 10:00 alle 10:30/);
  assert.match(p2.text, /<option value="1" selected>/, 'corso di interesse preselezionato');
  const r = await c.post('/call', { ...VALID_FORM, email: 'prenota@example.test', phone: '3402020202', slot: slots[0].start.toISOString(), day, mode: 'video', course_id: '1', utm_campaign: 'ig', source_page: '/call' });
  assert.match(r.location, /^\/call\/prenotata\/[\w-]+$/);
  const done = await c.get(r.location);
  assert.match(done.text, /Richiesta ricevuta/); assert.match(done.text, /videochiamata/); assert.match(done.text, /Aggiungi al calendario/);
  const ics = await c.get(r.location.replace('prenotata', 'ics'));
  assert.match(ics.headers.get('content-type'), /text\/calendar/); assert.match(ics.text, /BEGIN:VEVENT/); assert.match(ics.text, /DTSTART:\d{8}T\d{6}Z/);
  const bk = (await ctx.db.query(`SELECT b.status, b.mode, e.campaign FROM bookings b JOIN contact_events e ON e.contact_id = b.contact_id AND e.kind = 'call_booked' WHERE b.starts_at = $1`, [slots[0].start])).rows[0];
  assert.deepEqual(bk, { status: 'pending', mode: 'video', campaign: 'ig' });
  // lo stesso orario non è più offerto e non si può riprenotare
  assert.ok(!(await flat()).some((x) => x.start.getTime() === slots[0].start.getTime()));
  const again = await new Client(ctx.base).post('/call', { ...VALID_FORM, email: 'altra@example.test', phone: '3403030303', slot: slots[0].start.toISOString(), day });
  assert.equal(again.status, 422); assert.match(again.text, /appena stato prenotato|non è più disponibile/);
  // errore di compilazione: l'orario scelto resta selezionato
  const bad = await new Client(ctx.base).post('/call', { slot: slots[1].start.toISOString(), day, first_name: 'Solo nome' });
  assert.equal(bad.status, 422); assert.match(bad.text, /dalle 10:30 alle 11:00/);
});

test('calendario del gestionale: chiudere e riaprire un orario, chiudere la giornata, confermare una call', async () => {
  const before = await flat();
  const day = romeParts(before[0].start).iso;
  await admin.post('/admin/call/blocca', { start: before[0].start.toISOString(), end: before[0].end.toISOString(), back: day });
  assert.equal((await flat()).length, before.length - 1, 'orario chiuso non più prenotabile');
  const cal = await admin.get(`/admin/call/calendario?da=${day}`);
  assert.match(cal.text, /aw-slot is-blocked/); assert.match(cal.text, /aw-slot is-booked pending/);
  const blockId = (await ctx.db.query('SELECT id FROM slot_blocks')).rows[0].id;
  await admin.post(`/admin/call/sblocca/${blockId}`, { back: day });
  assert.equal((await flat()).length, before.length);
  await admin.post('/admin/call/giorno', { day, action: 'chiudi', back: day });
  // gli orari straordinari restano, quelli settimanali no: qui ci sono solo straordinari, quindi restano visibili
  assert.match((await admin.get(`/admin/call/calendario?da=${day}`)).text, /Giornata chiusa/);
  await admin.post('/admin/call/giorno', { day, action: 'riapri', back: day });
  const bid = (await ctx.db.query(`SELECT id FROM bookings WHERE status = 'pending'`)).rows[0].id;
  await admin.post(`/admin/call/${bid}/stato`, { status: 'confirmed', back: day });
  assert.equal((await ctx.db.query('SELECT status FROM bookings WHERE id = $1', [bid])).rows[0].status, 'confirmed');
  assert.equal((await admin.post(`/admin/call/${bid}/stato`, { status: 'boh' })).status, 400);
  // chiudere le prenotazioni non cancella le call esistenti
  await admin.post('/admin/call/apertura', { back: day }); invalidateSettings();
  assert.match((await new Client(ctx.base).get('/call')).text, /Ti richiameremo|richiamiamo|Lascia il tuo numero/);
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM bookings WHERE status <> 'cancelled'`)).rows[0].n, 1);
});

test('orari settimanali: giornata chiusa esclude gli orari ricorrenti', async () => {
  await setBooking({ ...BK, enabled: true });
  await ctx.db.query('DELETE FROM availability_extra');
  for (let d = 0; d < 7; d++) await ctx.db.query(`INSERT INTO availability_rules(weekday, start_time, end_time) VALUES ($1,'15:00','16:00')`, [d]);
  const day = romeParts(new Date(Date.now() + 2 * 86400000)).iso;
  const count = async () => (await flat()).filter((x) => romeParts(x.start).iso === day).length;
  assert.equal(await count(), 2);
  await admin.post('/admin/call/giorno', { day, action: 'chiudi' });
  assert.equal(await count(), 0);
  await admin.post('/admin/call/extra', { day, start_time: '18:00', end_time: '18:30' });
  assert.equal(await count(), 1, 'orario straordinario aperto in una giornata chiusa');
});
