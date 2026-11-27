// Calendario call: slot in ora italiana, nessuna doppia prenotazione (anche in concorrenza).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, VALID_FORM } from './helpers.js';
import { availableSlots, bookSlot, romeToUtc, SlotTakenError } from '../src/services/booking.js';
import { invalidateSettings } from '../src/services/settings.js';

const BOOKING = { enabled: true, slot_minutes: 30, buffer_minutes: 0, days_ahead: 7, min_notice_hours: 0, confirmation: 'manual', modes: ['telefono'] };
let ctx;
before(async () => {
  ctx = await setup();
  await ctx.db.query(`UPDATE settings SET value = $1 WHERE key = 'booking'`, [BOOKING]);
  for (let d = 0; d < 7; d++) await ctx.db.query(`INSERT INTO availability_rules(weekday, start_time, end_time) VALUES ($1,'00:00','23:59')`, [d]);
  invalidateSettings();
});
after(() => ctx.close());

test('conversione ora italiana con ora legale e solare', () => {
  assert.equal(romeToUtc(2026, 7, 15, 10, 0).toISOString(), '2026-07-15T08:00:00.000Z');
  assert.equal(romeToUtc(2026, 12, 15, 10, 0).toISOString(), '2026-12-15T09:00:00.000Z');
});

test('uno slot prenotato non è più disponibile e non può essere prenotato due volte', async () => {
  const days = await availableSlots(ctx.db, BOOKING);
  const slot = days[1].slots[3];
  await bookSlot(ctx.db, BOOKING, { contactId: null, courseId: null, startIso: slot.start.toISOString(), mode: 'telefono' });
  const after = (await availableSlots(ctx.db, BOOKING)).flatMap((d) => d.slots).map((s) => s.start.getTime());
  assert.ok(!after.includes(slot.start.getTime()));
  await assert.rejects(bookSlot(ctx.db, BOOKING, { contactId: null, courseId: null, startIso: slot.start.toISOString(), mode: 'telefono' }), SlotTakenError);
  // anche un inserimento diretto sovrapposto viene bloccato dal database
  await assert.rejects(ctx.db.query(`INSERT INTO bookings(starts_at, ends_at) VALUES ($1, $2)`, [new Date(slot.start.getTime() + 10 * 60000), new Date(slot.start.getTime() + 40 * 60000)]), (e) => e.code === '23P01');
});

test('orari fuori disponibilità o inventati vengono rifiutati', async () => {
  const odd = new Date(Date.now() + 2 * 86400000); odd.setUTCMinutes(7, 0, 0);
  await assert.rejects(bookSlot(ctx.db, BOOKING, { contactId: null, courseId: null, startIso: odd.toISOString(), mode: 'telefono' }), SlotTakenError);
});

test('due richieste contemporanee sullo stesso slot: ne passa una sola', async () => {
  const slot = (await availableSlots(ctx.db, BOOKING))[2].slots[5];
  const clients = [new Client(ctx.base), new Client(ctx.base)];
  const results = await Promise.all(clients.map((c, i) => c.post('/call', { ...VALID_FORM, email: `call${i}@example.test`, phone: `33300000${i}0`, slot: slot.start.toISOString(), mode: 'telefono' })));
  const ok = results.filter((r) => r.status === 303).length;
  const ko = results.filter((r) => r.status === 422).length;
  assert.equal(ok, 1); assert.equal(ko, 1);
  const n = (await ctx.db.query(`SELECT count(*)::int n FROM bookings WHERE starts_at = $1 AND status <> 'cancelled'`, [slot.start])).rows[0].n;
  assert.equal(n, 1);
  // la prenotazione è collegata al contatto CRM
  const linked = (await ctx.db.query(`SELECT count(*)::int n FROM bookings b JOIN contacts c ON c.id = b.contact_id WHERE b.starts_at = $1`, [slot.start])).rows[0].n;
  assert.equal(linked, 1);
});

test('una call annullata libera lo slot', async () => {
  const slot = (await availableSlots(ctx.db, BOOKING))[3].slots[0];
  const b = await bookSlot(ctx.db, BOOKING, { contactId: null, courseId: null, startIso: slot.start.toISOString(), mode: 'telefono' });
  await ctx.db.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [b.id]);
  await bookSlot(ctx.db, BOOKING, { contactId: null, courseId: null, startIso: slot.start.toISOString(), mode: 'telefono' });
});
