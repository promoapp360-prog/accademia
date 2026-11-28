// Landing: interruttore online/offline, date programmate, comportamento offline, condivisione, struttura e aspetto.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, ADMIN, courseIdBySlug } from './helpers.js';

let ctx; let admin; let courseId; let id;
const getL = async () => (await ctx.db.query('SELECT * FROM landings WHERE id = $1', [id])).rows[0];
const iso = (d) => new Date(d.getTime() + 60 * 60_000).toISOString().slice(0, 16); // ora italiana approssimata per datetime-local

before(async () => {
  ctx = await setup({ env: { PUBLIC_BASE_URL: 'https://academy.example.test' } });
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  courseId = await courseIdBySlug(ctx.db, 'corso-base-laminazione-ciglia');
  await admin.post('/admin/landing/nuova', { title: 'Promo dicembre', course_id: String(courseId), template: 'elegante' });
  id = (await ctx.db.query(`SELECT id FROM landings WHERE title = 'Promo dicembre'`)).rows[0].id;
});
after(() => ctx.close());

test('bozza non raggiungibile; interruttore dalla lista: online e poi offline con messaggio', async () => {
  const v = new Client(ctx.base);
  assert.equal((await v.get('/l/promo-dicembre')).status, 404);
  const list = await admin.get('/admin/landing');
  assert.match(list.text, /lp-switch/); assert.match(list.text, /Bozza · offline/);
  await admin.post(`/admin/landing/${id}/stato`, { status: 'published', back: '/admin/landing' });
  assert.equal((await v.get('/l/promo-dicembre')).status, 200);
  assert.match((await admin.get('/admin/landing')).text, /is-on/);
  const off = await admin.post(`/admin/landing/${id}/stato`, { status: 'disabled', back: '/admin/landing' });
  assert.equal(off.headers.get('location'), '/admin/landing');
  const p = await v.get('/l/promo-dicembre');
  assert.equal(p.status, 410); assert.match(p.text, /non è più attiva/); assert.match(p.text, /noindex/);
});

test('offline: reindirizzamento scelto (corso, catalogo, call) e testo personalizzato', async () => {
  const v = new Client(ctx.base);
  const save = (extra) => admin.post(`/admin/landing/${id}`, { title: 'Promo dicembre', slug: 'promo-dicembre', template: 'elegante', course_id: String(courseId), ord_description: '1', show_sec_description: '1', ...extra });
  await save({ offline_mode: 'corso' });
  let r = await v.get('/l/promo-dicembre'); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/corsi/corso-base-laminazione-ciglia');
  await save({ offline_mode: 'call' }); assert.equal((await v.get('/l/promo-dicembre')).headers.get('location'), '/call');
  await save({ offline_mode: 'messaggio', offline_title: 'Offerta conclusa', offline_text: 'Le iscrizioni riaprono a gennaio.' });
  r = await v.get('/l/promo-dicembre'); assert.equal(r.status, 410); assert.match(r.text, /Offerta conclusa/); assert.match(r.text, /riaprono a gennaio/);
});

test('date programmate: prima dell\'inizio e dopo la fine la landing è spenta anche se online', async () => {
  const v = new Client(ctx.base);
  await admin.post(`/admin/landing/${id}/stato`, { status: 'published' });
  await ctx.db.query(`UPDATE landings SET online_from = now() + interval '2 days', online_until = NULL WHERE id = $1`, [id]);
  assert.equal((await v.get('/l/promo-dicembre')).status, 410);
  assert.match((await admin.get('/admin/landing')).text, /Programmata/);
  await ctx.db.query(`UPDATE landings SET online_from = now() - interval '2 days', online_until = now() - interval '1 hour' WHERE id = $1`, [id]);
  assert.equal((await v.get('/l/promo-dicembre')).status, 410);
  assert.match((await admin.get('/admin/landing')).text, /Scaduta/);
  await ctx.db.query(`UPDATE landings SET online_from = NULL, online_until = now() + interval '1 day' WHERE id = $1`, [id]);
  assert.equal((await v.get('/l/promo-dicembre')).status, 200);
  // date incoerenti rifiutate dal gestionale
  const now = new Date();
  await admin.post(`/admin/landing/${id}`, { title: 'Promo dicembre', slug: 'promo-dicembre', template: 'elegante', course_id: String(courseId), online_from: iso(new Date(now.getTime() + 86400_000)), online_until: iso(now) });
  assert.ok((await getL()).online_until > now);
});

test('condivisione: link, WhatsApp/Facebook/Telegram/email con canale, anteprima social nei meta', async () => {
  await ctx.db.query(`UPDATE landings SET online_from = NULL, online_until = NULL, status = 'published' WHERE id = $1`, [id]);
  await admin.post(`/admin/landing/${id}`, { title: 'Promo dicembre', slug: 'promo-dicembre', template: 'elegante', course_id: String(courseId), share_title: 'Solo per dicembre', share_text: 'Posti limitati', ord_description: '1', show_sec_description: '1' });
  const ed = await admin.get(`/admin/landing/${id}`);
  assert.match(ed.text, /https:\/\/academy\.example\.test\/l\/promo-dicembre/);
  assert.match(ed.text, /wa\.me\/\?text=/); assert.match(ed.text, /facebook\.com\/sharer/); assert.match(ed.text, /t\.me\/share/); assert.match(ed.text, /mailto:\?subject=/);
  assert.match(ed.text, /utm_campaign%3Dwhatsapp|utm_campaign=whatsapp/);
  const p = await new Client(ctx.base).get('/l/promo-dicembre');
  assert.match(p.text, /<meta property="og:title" content="Solo per dicembre">/);
  assert.match(p.text, /<meta property="og:description" content="Posti limitati">/);
  assert.match(p.text, /og:image" content="https:\/\/academy\.example\.test\//);
});

test('struttura e aspetto: sezioni nascoste e riordinate, colore, apertura, pagina senza menu, niente pulsante fisso', async () => {
  await admin.post(`/admin/landing/${id}`, { title: 'Promo dicembre', slug: 'promo-dicembre', template: 'elegante', course_id: String(courseId),
    description: 'Testo descrizione', benefits: 'Beneficio uno', program: 'Lezione uno',
    ord_description: '3', ord_benefits: '1', ord_program: '2', show_sec_benefits: '1', show_sec_program: '1',
    accent: 'oro', hero: 'diviso', minimal: '1', noindex: '1' });
  const t = (await new Client(ctx.base).get('/l/promo-dicembre')).text;
  assert.doesNotMatch(t, /Testo descrizione/, 'descrizione nascosta');
  assert.ok(t.indexOf('Beneficio uno') < t.indexOf('Lezione uno'), 'benefici prima del programma');
  assert.match(t, /lp-accent-oro/);
  assert.match(t, /site-header-minimal/); assert.doesNotMatch(t, /class="nav"/);
  assert.match(t, /site-footer-compact/); assert.match(t, /href="\/privacy"/);
  assert.doesNotMatch(t, /lp-sticky/);
  assert.match(t, /name="robots" content="noindex"/);
  const k = (await getL()).content;
  assert.deepEqual(k.order.slice(0, 3), ['benefits', 'program', 'description']);
  assert.ok(k.hidden.includes('description'));
});
