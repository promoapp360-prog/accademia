// Revisione UX: modulo del prezzo essenziale, domande facoltative dopo lo sblocco, riepilogo errori con i campi
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client } from './helpers.js';

let ctx;
before(async () => { ctx = await setup(); });
after(() => ctx.close());

test('il modulo del prezzo chiede solo i dati essenziali; gli errori elencano i campi con il collegamento', async () => {
  const c = new Client(ctx.base);
  const f = await c.get('/corsi/corso-base-laminazione-ciglia/prezzo');
  assert.match(f.text, /name="first_name"/); assert.match(f.text, /name="phone"/);
  for (const k of ['city', 'experience', 'business', 'message']) assert.doesNotMatch(f.text, new RegExp(`name="${k}"`), k);
  const e = await c.post('/corsi/corso-base-laminazione-ciglia/prezzo', { first_name: 'Sara' });
  assert.equal(e.status, 422);
  assert.match(e.text, /error-summary/); assert.match(e.text, /href="#f-email"/); assert.match(e.text, /href="#f-privacy"/);
});

test('dopo lo sblocco le domande facoltative aggiornano il contatto senza sovrascrivere', async () => {
  const c = new Client(ctx.base);
  await c.get('/corsi/corso-base-laminazione-ciglia/prezzo');
  const r = await c.post('/corsi/corso-base-laminazione-ciglia/prezzo', { first_name: 'Sara', last_name: 'Neri', email: 'sara.profilo@example.test', phone: '3331112222', privacy: '1' });
  assert.ok([200, 303].includes(r.status));
  const p = await c.get('/corsi/corso-base-laminazione-ciglia/prezzo');
  assert.match(p.text, /Aiutaci a consigliarti meglio/);
  const s = await c.post('/corsi/corso-base-laminazione-ciglia/profilo', { city: 'Bari', experience: '2 anni', message: 'Vorrei lavorare sulle ciglia difficili' });
  assert.equal(s.status, 303); assert.match(s.headers.get('location'), /profilo=ok/);
  const ct = (await ctx.db.query(`SELECT id, city, experience FROM contacts WHERE email = 'sara.profilo@example.test'`)).rows[0];
  assert.equal(ct.city, 'Bari'); assert.equal(ct.experience, '2 anni');
  const ev = (await ctx.db.query(`SELECT message FROM contact_events WHERE contact_id = $1 AND message LIKE 'Dopo lo sblocco%'`, [ct.id])).rows;
  assert.equal(ev.length, 1);
  await c.post('/corsi/corso-base-laminazione-ciglia/profilo', { city: 'Milano' });
  assert.equal((await ctx.db.query('SELECT city FROM contacts WHERE id = $1', [ct.id])).rows[0].city, 'Bari');
  // senza sblocco non si aggiorna nulla
  const anon = new Client(ctx.base); await anon.get('/corsi');
  const x = await anon.post('/corsi/corso-base-laminazione-ciglia/profilo', { city: 'Roma' });
  assert.equal(x.status, 303); assert.doesNotMatch(x.headers.get('location'), /profilo=ok/);
});

test('card con un solo pulsante prezzo e invito coerente alla consulenza', async () => {
  const c = new Client(ctx.base);
  const t = (await c.get('/')).text;
  assert.match(t, /class="card-actions"><a class="btn btn-small" href="\/corsi\/[^"]+\/prezzo">Vedi il prezzo<\/a><a class="card-more"/);
  assert.doesNotMatch(t, /Prenota (?:una |la )call|Prenota ora/);
  const corso = (await c.get('/corsi/corso-base-laminazione-ciglia')).text;
  assert.equal((corso.match(/>Vedi il prezzo<\/a>/g) || []).length, 1);
  assert.doesNotMatch(corso, /class="course-sticky"/);
});
