// Gestionale (pag. 6) e landing (pag. 7): azioni rapide corsi, categorie, recensioni nella scheda, copertina home,
// anagrafica e note allieve, ordini (filtri, modifica, export), bonifico, calendario e call fissate dall'admin,
// sicurezza sessioni, dashboard; landing senza corso, campagne, visitatrici uniche, scadenza offerta, pulsanti.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, Client, ADMIN, createStudent, courseIdBySlug, VALID_FORM } from './helpers.js';
import { invalidateSettings } from '../src/services/settings.js';

const SLUG = 'corso-base-laminazione-ciglia';
let ctx; let admin; let courseId;
const setSetting = async (key, patch) => { await ctx.db.query(`UPDATE settings SET value = value || $2::jsonb WHERE key = $1`, [key, patch]); invalidateSettings(); };

before(async () => {
  ctx = await setup({ env: { PAYMENTS_SIMULATION: '1' } });
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  courseId = await courseIdBySlug(ctx.db, SLUG);
});
after(() => ctx.close());

test('corsi: azioni rapide, categorie rinominabili e riordinabili, recensioni dalla scheda corso', async () => {
  await admin.post(`/admin/corsi/${courseId}/rapido`, { action: 'suspend' });
  assert.equal((await ctx.db.query('SELECT sales_open FROM courses WHERE id = $1', [courseId])).rows[0].sales_open, false);
  await admin.post(`/admin/corsi/${courseId}/rapido`, { action: 'draft' });
  assert.equal((await new Client(ctx.base).get(`/corsi/${SLUG}`)).status, 404);
  await admin.post(`/admin/corsi/${courseId}/rapido`, { action: 'publish' });
  await admin.post(`/admin/corsi/${courseId}/rapido`, { action: 'reopen' });
  assert.equal((await admin.post(`/admin/corsi/${courseId}/rapido`, { action: 'boh' })).status, 400);
  await admin.post('/admin/categorie', { name: 'Ciglia' }); await admin.post('/admin/categorie', { name: 'Sopracciglia' });
  const [c1, c2] = (await ctx.db.query('SELECT id FROM categories ORDER BY id')).rows.map((r) => r.id);
  await admin.post('/admin/categorie/salva', { [`name_${c1}`]: 'Ciglia e laminazione', [`pos_${c1}`]: '2', [`name_${c2}`]: 'Sopracciglia', [`pos_${c2}`]: '1' });
  assert.deepEqual((await ctx.db.query('SELECT name FROM categories ORDER BY position')).rows.map((r) => r.name), ['Sopracciglia', 'Ciglia e laminazione']);
  const r = await admin.post('/admin/recensioni', { author: 'Giada', body: 'Corso chiaro e pratico', course_id: String(courseId), authorized: '1', published: '1', back: `/admin/corsi/${courseId}#recensioni` });
  assert.equal(r.location, `/admin/corsi/${courseId}#recensioni`);
  assert.match((await admin.get(`/admin/corsi/${courseId}`)).text, /Corso chiaro e pratico/);
  assert.equal((await admin.post('/admin/recensioni', { author: 'X', body: 'Y', back: 'https://esterno.example' })).location, '/admin/recensioni', 'nessun redirect esterno');
});

test('copertina homepage sostituibile dal gestionale, con pulsanti visibili', async () => {
  const fd = new FormData(); fd.set('_csrf', await admin.csrf('/admin/accedi'));
  fd.set('poster', new Blob([fs.readFileSync('public/img/logo-512.jpg')], { type: 'image/jpeg' }), 'copertina.jpg'); fd.set('poster_alt', 'Nuova copertina');
  assert.equal((await fetch(ctx.base + '/admin/impostazioni/copertina', { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } })).status, 303);
  invalidateSettings();
  const home = (await new Client(ctx.base).get('/')).text;
  assert.match(home, /alt="Nuova copertina"/); assert.match(home, /class="btn" href="\/corsi"/); assert.doesNotMatch(home, /home-poster-link/);
  await admin.post('/admin/impostazioni/copertina', { remove_poster: '1', poster_alt: '' }); invalidateSettings();
  assert.match((await new Client(ctx.base).get('/')).text, /home-academy-formazione\.webp/);
});

test('allieve: modifica anagrafica, note interne, ricerca e filtro per note', async () => {
  const st = await createStudent(ctx.db, 'note@example.test');
  await admin.post(`/admin/allieve/${st.id}/dati`, { first_name: 'Noemi', last_name: 'Rossi', email: 'noemi@example.test', phone: '3401112233' });
  const u = (await ctx.db.query('SELECT first_name, email FROM users WHERE id = $1', [st.id])).rows[0];
  assert.equal(u.first_name, 'Noemi'); assert.equal(u.email, 'noemi@example.test');
  await admin.post(`/admin/allieve/${st.id}/dati`, { first_name: 'Noemi', email: ADMIN.email });
  assert.equal((await ctx.db.query('SELECT email FROM users WHERE id = $1', [st.id])).rows[0].email, 'noemi@example.test', 'email di altri rifiutata');
  await admin.post(`/admin/allieve/${st.id}/note`, { body: 'Preferisce essere contattata il pomeriggio' });
  assert.match((await admin.get(`/admin/allieve/${st.id}`)).text, /Preferisce essere contattata il pomeriggio/);
  assert.match((await admin.get('/admin/allieve?q=pomeriggio')).text, /noemi@example\.test/);
  assert.match((await admin.get('/admin/allieve?note=1')).text, /noemi@example\.test/);
  await createStudent(ctx.db, 'senzanote@example.test');
  assert.doesNotMatch((await admin.get('/admin/allieve?note=1')).text, /senzanote@example\.test/);
});

test('vendite: filtri, modifica ordine, export coerente con i filtri', async () => {
  const other = await courseIdBySlug(ctx.db, 'corso-laminazione-avanzato');
  const ct = (await ctx.db.query(`INSERT INTO contacts(first_name, last_name, email) VALUES ('Lucia','Bianchi','lucia@example.test') RETURNING id`)).rows[0].id;
  const o1 = await admin.post('/admin/vendite/nuovo', { contact_id: String(ct), course_id: String(courseId), agreed_price: '400,00', method: 'bonifico' });
  await admin.post('/admin/vendite/nuovo', { contact_id: String(ct), course_id: String(other), agreed_price: '250,00', method: 'contanti' });
  const id = o1.location.split('/').pop();
  assert.match((await admin.get(`/admin/vendite?corso=${courseId}`)).text, /1 ordini/);
  assert.match((await admin.get('/admin/vendite?metodo=contanti')).text, /1 ordini/);
  assert.match((await admin.get('/admin/vendite?q=lucia')).text, /2 ordini/);
  const csv = await admin.get(`/admin/vendite?corso=${courseId}&export=1`);
  assert.equal(csv.text.trim().split('\r\n').length, 2, 'intestazione + 1 ordine filtrato');
  await admin.post(`/admin/vendite/${id}/modifica`, { agreed_price: '380,00', discount_note: 'Sconto fedeltà', method: 'bonifico', notes: 'Rata unica' });
  const o = (await ctx.db.query('SELECT agreed_price_cents, discount_note, notes FROM orders WHERE id = $1', [id])).rows[0];
  assert.equal(o.agreed_price_cents, 38000); assert.equal(o.discount_note, 'Sconto fedeltà'); assert.equal(o.notes, 'Rata unica');
});

test('bonifico sul sito: istruzioni con IBAN, ordine in attesa, corso attivato quando l\'admin registra l\'incasso', async () => {
  await ctx.db.query(`UPDATE courses SET sale_mode = 'online', list_price_cents = 30000 WHERE id = $1`, [courseId]);
  assert.match((await admin.post('/admin/impostazioni/pagamenti', { pm_bank: '1', bank_iban: 'non valido' })).location, /impostazioni/);
  invalidateSettings();
  assert.equal((await ctx.db.query(`SELECT value->>'bank' AS b FROM settings WHERE key = 'payment_methods'`)).rows[0].b, 'false', 'IBAN non valido: bonifico non attivato');
  await admin.post('/admin/impostazioni/pagamenti', { pm_bank: '1', bank_holder: 'Mary Beauty di Prova', bank_iban: 'IT60 X054 2811 1010 0000 0123 456' });
  invalidateSettings();
  const st = await createStudent(ctx.db, 'bonifico@example.test');
  const c = new Client(ctx.base);
  await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: st.email, phone: '3405556667' });
  await c.login(st.email, st.password);
  assert.match((await c.get(`/acquista/${SLUG}`)).text, /Bonifico bancario/);
  const r = await c.post(`/acquista/${SLUG}`, { provider: 'bonifico', terms: '1' });
  assert.match(r.location, /\/bonifico$/);
  const page = await c.get(r.location);
  assert.match(page.text, /IT60X0542811101000000123456/); assert.match(page.text, /Mary Beauty di Prova/);
  const ord = (await ctx.db.query('SELECT id, status, method FROM orders WHERE user_id = $1', [st.id])).rows[0];
  assert.equal(ord.status, 'pending'); assert.equal(ord.method, 'bonifico');
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 403);
  assert.match((await admin.get('/admin')).text, /in attesa di bonifico/);
  await admin.post(`/admin/vendite/${ord.id}/movimento`, { kind: 'payment', amount: '300,00', method: 'bonifico' });
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 200, 'corso attivato alla registrazione dell\'incasso');
  await admin.post('/admin/impostazioni/pagamenti', {}); invalidateSettings();
  assert.doesNotMatch((await c.get(`/corsi/${SLUG}/prezzo`)).text, /Bonifico/);
});

test('call: calendario settimanale, call fissata dall\'admin, sovrapposizione rifiutata', async () => {
  const ct = (await ctx.db.query(`INSERT INTO contacts(first_name, last_name, email) VALUES ('Sara','Call','sara.call@example.test') RETURNING id`)).rows[0].id;
  const d = new Date(Date.now() + 3 * 86400000);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d);
  const r = await admin.post('/admin/call/nuova', { contact_id: String(ct), starts_at: `${day}T10:00`, minutes: '30', mode: 'telefono' });
  assert.match(r.location, /^\/admin\/call\/\d+$/);
  const dup = await admin.post('/admin/call/nuova', { contact_id: String(ct), starts_at: `${day}T10:15`, minutes: '30' });
  assert.match(dup.location, /nuova/);
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM bookings')).rows[0].n, 1);
  const cal = await admin.get(`/admin/call/calendario?da=${day}`);
  assert.equal(cal.status, 200); assert.match(cal.text, /aw-time">10:00<\/span> Sara Call/);
  assert.match((await admin.get(`/admin/crm/${ct}`)).text, /Fissa una call/);
});

test('dashboard con ultime richieste; esci da tutti i dispositivi', async () => {
  await new Client(ctx.base).post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: 'dash@example.test', phone: '3409998887', first_name: 'Dalia' });
  assert.match((await admin.get('/admin')).text, /Ultime richieste prezzo[\s\S]*Dalia/);
  const second = new Client(ctx.base); await second.loginAdmin(ADMIN.password);
  assert.match((await admin.get('/admin/impostazioni')).text, /Sessioni admin attive: <strong>2<\/strong>/);
  await admin.post('/admin/impostazioni/esci-ovunque');
  assert.equal((await second.get('/admin')).status, 303, 'anche l\'altra sessione è chiusa');
  await admin.loginAdmin(ADMIN.password);
});

test('landing senza corso: modulo informazioni nel CRM con provenienza e campagna', async () => {
  await ctx.db.query(`INSERT INTO landings(slug, template, status, title, content) VALUES ('benessere','essenziale','published','Trattamenti viso',$1)`, [{ show_form: true, call_label: 'Parla con noi' }]);
  const c = new Client(ctx.base);
  const p = await c.get('/l/benessere?utm_campaign=fb-viso');
  assert.match(p.text, /Richiedi informazioni/); assert.match(p.text, /action="\/l\/benessere\/info"/); assert.match(p.text, /Parla con noi/);
  assert.doesNotMatch(p.text, /prezzo/i);
  const bad = await c.post('/l/benessere/info', { first_name: 'A' });
  assert.equal(bad.status, 422);
  const ok = await c.post('/l/benessere/info', { ...VALID_FORM, email: 'viso@example.test', phone: '3471234000', message: 'Vorrei info sui trattamenti', utm_campaign: 'fb-viso' });
  assert.equal(ok.location, '/l/benessere#modulo');
  const ev = (await ctx.db.query(`SELECT e.kind, e.campaign, e.source_page, l.slug FROM contact_events e JOIN landings l ON l.id = e.landing_id WHERE l.slug = 'benessere'`)).rows[0];
  assert.deepEqual(ev, { kind: 'info_request', campaign: 'fb-viso', source_page: '/l/benessere', slug: 'benessere' });
  const id = (await ctx.db.query(`SELECT id FROM landings WHERE slug = 'benessere'`)).rows[0].id;
  const detail = await admin.get(`/admin/landing/${id}?campagna=Promo Viso`);
  assert.match(detail.text, /utm_campaign=promo-viso-instagram/); assert.match(detail.text, /fb-viso/); assert.match(detail.text, /Copia link/);
});

test('landing: visitatrici uniche, scadenza offerta visibile senza prezzo, foto prima/dopo rimovibili una per una', async () => {
  const img = fs.readFileSync('public/img/logo-192.jpg');
  const f = (await ctx.db.query(`INSERT INTO files(name, mime, size, data, is_public) VALUES ('p.jpg','image/jpeg',$1,$2,true) RETURNING id`, [img.length, img])).rows[0].id;
  const ends = new Date(Date.now() + 5 * 86400000);
  const id = (await ctx.db.query(`INSERT INTO landings(slug, template, status, course_id, title, content, promo_price_cents, promo_ends_at) VALUES ('offerta','evidenza','published',$1,'Offerta',$2,12345,$3) RETURNING id`,
    [courseId, { show_deadline: true, before_after: [{ before: f, after: f }, { before: f, after: f }] }, ends])).rows[0].id;
  const v = new Client(ctx.base);
  const page = await v.get('/l/offerta'); await v.get('/l/offerta'); await new Client(ctx.base).get('/l/offerta');
  assert.match(page.text, /Condizioni riservate valide fino al/); assert.doesNotMatch(page.text, /123,45|12345/);
  const l = (await ctx.db.query('SELECT views, unique_views FROM landings WHERE id = $1', [id])).rows[0];
  assert.equal(l.views, 3); assert.equal(l.unique_views, 2);
  const fd = new FormData(); fd.set('_csrf', await admin.csrf('/admin/accedi'));
  for (const [k, val] of Object.entries({ title: 'Offerta', slug: 'offerta', template: 'evidenza', course_id: String(courseId), faq_count: '0', show_deadline: '1', promo_price: '123,45' })) fd.set(k, val);
  fd.append('remove_ba[]', '0');
  await fetch(ctx.base + `/admin/landing/${id}`, { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } });
  assert.equal((await ctx.db.query('SELECT content FROM landings WHERE id = $1', [id])).rows[0].content.before_after.length, 1);
  assert.match((await admin.get('/admin/landing')).text, /2 uniche/);
});

test('landing costruita da Mariangela: sezioni con immagine, video e pulsanti verso i corsi scelti, più video, corsi in vetrina', async () => {
  const other = await courseIdBySlug(ctx.db, 'corso-laminazione-avanzato');
  await ctx.db.query(`UPDATE courses SET list_price_cents = 55555 WHERE id IN ($1,$2)`, [courseId, other]);
  const r = await admin.post('/admin/landing/nuova', { title: 'Black Friday Lash', course_id: String(courseId), template: 'elegante' });
  const id = r.location.split('/').pop();
  const fd = new FormData(); fd.set('_csrf', await admin.csrf('/admin/accedi'));
  const img = fs.readFileSync('public/img/logo-192.jpg');
  const fields = { title: 'Black Friday Lash', slug: 'black-friday', template: 'elegante', course_id: String(courseId), faq_count: '0', cta_target: 'prezzo',
    videos_count: '3', video_url_0: 'https://youtu.be/aaaaaaaaaaa', video_title_0: 'Il metodo', video_url_1: 'https://vimeo.com/123456789', video_title_1: '',
    blocks_count: '3',
    bl_title_0: 'Il corso avanzato', bl_text_0: 'Cinque tecniche in un percorso.', bl_layout_0: 'img-right', bl_btn_0: 'Vai al corso avanzato', bl_target_0: `corso:${other}`, bl_pos_0: '2',
    bl_title_1: 'Prezzo riservato', bl_text_1: 'Scopri quanto costa', bl_btn_1: 'Vedi il prezzo', bl_target_1: `prezzo:${other}`, bl_pos_1: '1',
    bl_title_2: 'Link sbagliato', bl_btn_2: 'Esterno', bl_target_2: 'url', bl_url_2: 'javascript:alert(1)',
    courses_title: 'Scegli il tuo corso', [`sc_${courseId}`]: '1', [`sc_${other}`]: '1' };
  for (const [k2, v] of Object.entries(fields)) fd.set(k2, v);
  fd.set('bl_image_0', new Blob([img], { type: 'image/jpeg' }), 'sezione.jpg');
  const bad = await fetch(ctx.base + `/admin/landing/${id}`, { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } });
  assert.match(bad.headers.get('location'), /#sezioni$/, 'link non https rifiutato');
  fd.set('bl_target_2', 'whatsapp'); fd.delete('bl_url_2');
  await fetch(ctx.base + `/admin/landing/${id}`, { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } });
  const content = (await ctx.db.query('SELECT content FROM landings WHERE id = $1', [id])).rows[0].content;
  assert.deepEqual(content.blocks.map((x) => x.title), ['Prezzo riservato', 'Il corso avanzato', 'Link sbagliato'], 'ordine per numero');
  assert.ok(content.blocks[1].image_id); assert.equal(content.videos.length, 2);
  await admin.post(`/admin/landing/${id}/stato`, { status: 'published' });
  const v = new Client(ctx.base);
  const page = await v.get('/l/black-friday?utm_campaign=bf');
  assert.match(page.text, /Il corso avanzato/); assert.match(page.text, /youtube-nocookie\.com\/embed\/aaaaaaaaaaa/); assert.match(page.text, /player\.vimeo\.com\/video\/123456789/);
  assert.match(page.text, /Scegli il tuo corso/); assert.doesNotMatch(page.text, /555,55|55555/, 'nessun prezzo nella landing');
  // pulsante della sezione → pagina del corso scelto
  const toCourse = await v.get('/l/black-friday/clic/b1?utm_campaign=bf');
  assert.equal(toCourse.headers.get('location'), '/corsi/corso-laminazione-avanzato?utm_campaign=bf');
  const toPrice = await v.get('/l/black-friday/clic/b0');
  assert.match(toPrice.headers.get('location'), /^\/corsi\/corso-laminazione-avanzato\/prezzo\?from=%2Fl%2Fblack-friday/);
  assert.equal((await v.get(`/l/black-friday/clic/c${other}`)).headers.get('location'), '/corsi/corso-laminazione-avanzato');
  const other2 = await courseIdBySlug(ctx.db, 'percorso-completo');
  assert.equal((await v.get(`/l/black-friday/clic/c${other2}`)).status, 404, 'solo i corsi scelti in vetrina');
  assert.equal((await v.get('/l/black-friday/clic/b9')).status, 404);
  // il prezzo del corso scelto resta bloccato
  assert.doesNotMatch((await v.get('/corsi/corso-laminazione-avanzato/prezzo')).text, /555,55/);
  const clicks = (await ctx.db.query('SELECT clicks FROM landings WHERE id = $1', [id])).rows[0].clicks;
  assert.equal(clicks['sezione-2'], 1); assert.equal(clicks[`corso-${other}`], 1);
  assert.equal((await admin.get(`/admin/landing/${id}`)).status, 200);
});
