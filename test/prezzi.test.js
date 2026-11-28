// Prezzi riservati: mai esposti prima dello sblocco, sblocco solo dopo salvataggio riuscito, verifica lato server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, Client, courseIdBySlug, VALID_FORM } from './helpers.js';

const SLUG = 'corso-base-laminazione-ciglia';
const OTHER = 'corso-laminazione-avanzato';
// Valori volutamente riconoscibili per cercarli in ogni risposta
const LIST = 98765; const OFFER = 87654; const PROMO = 76543;
const PRICE_PATTERNS = [/987,65/, /876,54/, /765,43/, /987\.65/, /876\.54/, /765\.43/, /98765/, /87654/, /76543/];
const leaks = (text) => PRICE_PATTERNS.filter((re) => re.test(text)).map(String);

let ctx; let courseId; let otherId;
before(async () => {
  ctx = await setup();
  courseId = await courseIdBySlug(ctx.db, SLUG); otherId = await courseIdBySlug(ctx.db, OTHER);
  await ctx.db.query('UPDATE courses SET list_price_cents = $1, offer_price_cents = $2, featured = true WHERE id = $3', [LIST, OFFER, courseId]);
  await ctx.db.query('UPDATE courses SET list_price_cents = $1 WHERE id = $2', [LIST, otherId]);
  await ctx.db.query(`INSERT INTO landings(slug, template, status, course_id, title, content, promo_price_cents) VALUES ('promo','evidenza','published',$1,'Promo ciglia','{"subtitle":"Offerta"}',$2)`, [courseId, PROMO]);
});
after(() => ctx.close());

test('nessun prezzo nelle pagine pubbliche, nei metadati, negli statici e nelle landing non sbloccate', async () => {
  const c = new Client(ctx.base);
  for (const p of ['/', '/corsi', `/corsi/${SLUG}`, `/corsi/${SLUG}/prezzo`, '/l/promo', '/l/promo/prezzo', '/call', '/contatti', '/robots.txt', '/salute']) {
    const r = await c.get(p);
    assert.equal(r.status, 200, p);
    assert.deepEqual(leaks(r.text), [], `prezzo esposto in ${p}`);
  }
  const pub = path.resolve('public');
  const walk = (d) => fs.readdirSync(d).flatMap((f) => (fs.statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)]));
  for (const f of walk(pub).filter((f) => /\.(js|css)$/.test(f))) assert.deepEqual(leaks(fs.readFileSync(f, 'utf8')), [], f);
  const page = (await c.get(`/corsi/${SLUG}`)).text;
  const meta = page.match(/<meta[^>]+>/g).join('\n');
  assert.deepEqual(leaks(meta), []);
});

test('modulo non valido: prezzo nascosto e nessun cookie di sblocco', async () => {
  const c = new Client(ctx.base);
  const r = await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, privacy: '' });
  assert.equal(r.status, 422);
  assert.deepEqual(leaks(r.text), []);
  assert.equal(c.jar.mb_unlock, undefined);
  const n = (await ctx.db.query('SELECT count(*)::int n FROM price_unlocks')).rows[0].n;
  assert.equal(n, 0);
});

test('sblocco solo dopo salvataggio riuscito; il contatto viene registrato con corso e provenienza', async () => {
  const c = new Client(ctx.base);
  const r = await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, source_page: '/corsi/' + SLUG, utm_campaign: 'meta-novembre', city: 'Napoli' });
  assert.equal(r.status, 303);
  assert.ok(c.jar.mb_unlock, 'cookie di sblocco atteso');
  const page = await c.get(`/corsi/${SLUG}/prezzo`);
  assert.match(page.text, /987,65/);
  assert.match(page.text, /876,54/);
  const contact = (await ctx.db.query(`SELECT c.*, e.course_id, e.source_page, e.campaign FROM contacts c JOIN contact_events e ON e.contact_id = c.id WHERE lower(c.email) = $1`, [VALID_FORM.email])).rows[0];
  assert.equal(contact.course_id, courseId);
  assert.equal(contact.campaign, 'meta-novembre');
  assert.ok(contact.privacy_ack_at);
  assert.equal(contact.marketing_consent, false, 'il consenso promozionale è separato e facoltativo');
  // regola predefinita: sblocco solo per il corso richiesto
  const other = await c.get(`/corsi/${OTHER}/prezzo`);
  assert.deepEqual(leaks(other.text), []);
  // la pagina pubblica resta senza prezzo anche dopo lo sblocco
  assert.deepEqual(leaks((await c.get(`/corsi/${SLUG}`)).text), []);
});

test('se il salvataggio fallisce il prezzo resta nascosto', async () => {
  const failing = await setup({ reset: false,
    dbWrapper: (db) => ({ ...db, tx: (fn) => db.tx((c) => fn({ query: (s, p) => { if (/INSERT INTO price_unlocks/.test(s)) throw new Error('guasto simulato'); return c.query(s, p); } })) }),
  });
  try {
    const id = await courseIdBySlug(failing.db, SLUG);
    await failing.db.query('UPDATE courses SET list_price_cents = $1 WHERE id = $2', [LIST, id]);
    const c = new Client(failing.base);
    const r = await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: 'guasto@example.test', phone: '3401231234' });
    assert.equal(r.status, 422);
    assert.deepEqual(leaks(r.text), []);
    assert.equal(c.jar.mb_unlock, undefined);
    // la transazione è stata annullata: nessun contatto parziale
    assert.equal((await failing.db.query(`SELECT count(*)::int n FROM contacts WHERE email = 'guasto@example.test'`)).rows[0].n, 0);
  } finally { await failing.close(); }
});

test('cookie falsificato, scaduto o URL diretto non sbloccano il prezzo', async () => {
  const c = new Client(ctx.base);
  c.jar.mb_unlock = 'x'.repeat(43);
  assert.deepEqual(leaks((await c.get(`/corsi/${SLUG}/prezzo`)).text), []);
  const ok = new Client(ctx.base);
  await ok.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: 'scade@example.test', phone: '3471112222' });
  assert.match((await ok.get(`/corsi/${SLUG}/prezzo`)).text, /987,65/);
  await ctx.db.query(`UPDATE price_unlocks SET expires_at = now() - interval '1 minute'`);
  assert.deepEqual(leaks((await ok.get(`/corsi/${SLUG}/prezzo`)).text), []);
});

test('landing: prezzo promozionale solo dopo l\'invio del modulo dalla landing', async () => {
  const c = new Client(ctx.base);
  assert.deepEqual(leaks((await c.get('/l/promo')).text), []);
  const r = await c.post('/l/promo/prezzo', { ...VALID_FORM, email: 'landing@example.test', phone: '3209998888' });
  assert.equal(r.status, 303);
  const page = await c.get('/l/promo/prezzo');
  assert.match(page.text, /765,43/);
  const ev = (await ctx.db.query(`SELECT landing_id FROM contact_events WHERE landing_id IS NOT NULL`)).rows;
  assert.equal(ev.length, 1);
  // landing offline: pagina di cortesia senza prezzi, prezzo non raggiungibile
  await ctx.db.query(`UPDATE landings SET status = 'disabled'`);
  const off = await c.get('/l/promo');
  assert.equal(off.status, 410); assert.deepEqual(leaks(off.text), []);
  assert.equal((await c.get('/l/promo/prezzo')).status, 404);
});

test('impostazione "tutti i corsi" e riconoscimento contatto già registrato', async () => {
  await ctx.db.query(`UPDATE settings SET value = '{"scope":"all","duration_days":0,"dedupe":"email_or_phone"}' WHERE key = 'price_unlock'`);
  (await import('../src/services/settings.js')).invalidateSettings();
  const c = new Client(ctx.base);
  await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, phone: '+39 333 1234567' });
  assert.match((await c.get(`/corsi/${OTHER}/prezzo`)).text, /987,65/);
  const n = (await ctx.db.query('SELECT count(*)::int n FROM contacts WHERE lower(email) = $1', [VALID_FORM.email])).rows[0].n;
  assert.equal(n, 1, 'stesso contatto, nessun duplicato');
});

test('richieste POST senza token CSRF vengono rifiutate', async () => {
  const c = new Client(ctx.base);
  await c.get('/');
  const r = await c.post(`/corsi/${SLUG}/prezzo`, VALID_FORM, { csrf: false });
  assert.equal(r.status, 403);
  assert.equal(c.jar.mb_unlock, undefined);
});
