// Giro completo del gestionale: ogni pagina risponde e i salvataggi principali funzionano end-to-end.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, Client, ADMIN, courseIdBySlug, VALID_FORM } from './helpers.js';

let ctx; let admin; let courseId;
before(async () => {
  ctx = await setup();
  admin = new Client(ctx.base); await admin.login(ADMIN.email, ADMIN.password);
  courseId = await courseIdBySlug(ctx.db, 'corso-base-laminazione-ciglia');
});
after(() => ctx.close());

async function multipart(client, path, fields, files = {}) {
  const fd = new FormData();
  fd.set('_csrf', await client.csrf());
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const [k, f] of Object.entries(files)) fd.set(k, new Blob([f.data], { type: f.type }), f.name);
  const res = await fetch(ctx.base + path, { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: client.cookieHeader() } });
  client.store(res);
  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
}

test('corso: modifica scheda, prezzi riservati, copertina e FAQ', async () => {
  const logo = fs.readFileSync('public/img/logo-192.jpg');
  const r = await multipart(admin, `/admin/corsi/${courseId}`, {
    title: 'Corso base laminazione ciglia', slug: 'corso-base-laminazione-ciglia', subtitle: 'Percorso di livello base.', status: 'published', sales_open: '1',
    description: 'Descrizione di prova', program: 'Teoria\nPratica', list_price: '450,00', offer_price: '', sale_mode: 'contact', certificate_mode: 'manual',
    faq_count: '3', faq_q_0: 'Serve esperienza?', faq_a_0: 'Risposta di prova',
  }, { cover: { data: logo, type: 'image/jpeg', name: 'copertina.jpg' } });
  assert.equal(r.status, 303);
  const c = (await ctx.db.query('SELECT list_price_cents, cover_file_id, faq FROM courses WHERE id = $1', [courseId])).rows[0];
  assert.equal(c.list_price_cents, 45000);
  assert.ok(c.cover_file_id);
  assert.equal(c.faq[0].q, 'Serve esperienza?');
  const pub = await new Client(ctx.base).get('/corsi/corso-base-laminazione-ciglia');
  assert.match(pub.text, /Serve esperienza\?/);
  assert.doesNotMatch(pub.text, /450,00/);
  assert.equal((await new Client(ctx.base).get(`/file/${c.cover_file_id}`)).status, 200);
  // un file non immagine come copertina viene rifiutato
  const bad = await multipart(admin, `/admin/corsi/${courseId}`, { title: 'x', faq_count: '0' }, { cover: { data: Buffer.from('<script>alert(1)</script>'), type: 'image/jpeg', name: 'finto.jpg' } });
  assert.equal(bad.status, 400);
});

test('moduli, lezioni e materiali', async () => {
  await admin.post(`/admin/corsi/${courseId}/moduli`, { title: 'Teoria' });
  const mod = (await ctx.db.query('SELECT id FROM modules WHERE course_id = $1', [courseId])).rows[0].id;
  const r = await admin.post(`/admin/moduli/${mod}/lezioni`, { title: 'Lezione 1' });
  const lessonId = Number(r.location.split('/').pop());
  const up = await multipart(admin, `/admin/lezioni/${lessonId}`, { title: 'Lezione 1', module_id: String(mod), position: '1', video_url: 'https://vimeo.com/123456', body: 'Contenuto', published: '1', material_title: 'Scheda tecnica' },
    { material: { data: Buffer.from('%PDF-1.4 prova'), type: 'application/pdf', name: 'scheda.pdf' } });
  assert.equal(up.status, 303);
  const f = (await ctx.db.query('SELECT f.is_public, f.mime FROM lesson_files lf JOIN files f ON f.id = lf.file_id WHERE lf.lesson_id = $1', [lessonId])).rows[0];
  assert.equal(f.is_public, false); assert.equal(f.mime, 'application/pdf');
  for (const p of [`/admin/corsi/${courseId}/contenuti`, `/admin/lezioni/${lessonId}`]) assert.equal((await admin.get(p)).status, 200, p);
});

test('CRM: richiesta dal sito, scheda, nota, stato, inserimento manuale con deduplica, export', async () => {
  await new Client(ctx.base).post('/corsi/corso-base-laminazione-ciglia/prezzo', VALID_FORM);
  const id = (await ctx.db.query('SELECT id FROM contacts LIMIT 1')).rows[0].id;
  assert.equal((await admin.get(`/admin/crm/${id}`)).status, 200);
  await admin.post(`/admin/crm/${id}/nota`, { message: 'Richiamare lunedì' });
  const st = (await ctx.db.query(`SELECT id FROM crm_statuses WHERE label = 'Interessato'`)).rows[0].id;
  const r = await admin.post(`/admin/crm/${id}`, { first_name: 'Giulia', last_name: 'Prova', email: VALID_FORM.email, phone: VALID_FORM.phone, status_id: String(st), origin: 'web', agreed_price: '400,00', next_followup_at: '2026-12-01T10:00' });
  assert.equal(r.status, 303);
  const c = (await ctx.db.query('SELECT status_id, agreed_price_cents, next_followup_at FROM contacts WHERE id = $1', [id])).rows[0];
  assert.equal(c.status_id, st); assert.equal(c.agreed_price_cents, 40000); assert.equal(c.next_followup_at.toISOString(), '2026-12-01T09:00:00.000Z');
  await admin.post('/admin/crm/nuovo', { first_name: 'Giulia', last_name: 'Prova', email: '', phone: '+39 333 123 4567', origin: 'whatsapp', status_id: String(st) });
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM contacts')).rows[0].n, 1, 'stesso telefono: unito alla scheda esistente');
  await admin.post('/admin/crm/nuovo', { first_name: 'Marta', last_name: 'Nuova', phone: '3478889999', origin: 'telefono', status_id: String(st) });
  const csv = await admin.get('/admin/crm/export.csv');
  assert.equal(csv.status, 200); assert.match(csv.text, /Marta/); assert.match(csv.headers.get('content-type'), /text\/csv/);
  for (const p of ['/admin/crm', '/admin/crm?q=giulia', `/admin/crm?stato=${st}&ricontatto=1`, '/admin/crm/nuovo']) assert.equal((await admin.get(p)).status, 200, p);
});

test('allieva su invito: link di attivazione mostrato una volta, impostazione password, assegnazione corso', async () => {
  const r = await admin.post('/admin/allieve/nuova', { first_name: 'Chiara', last_name: 'Invito', email: 'chiara@example.test' });
  assert.equal(r.status, 303);
  const page = await admin.get(r.location);
  const link = /\/reimposta\/([\w-]+)/.exec(page.text);
  assert.ok(link, 'link di attivazione visibile');
  assert.doesNotMatch((await admin.get(r.location)).text, /\/reimposta\//, 'mostrato una sola volta');
  const s = new Client(ctx.base);
  assert.equal((await s.get(`/reimposta/${link[1]}`)).status, 200);
  assert.equal((await s.post(`/reimposta/${link[1]}`, { password: 'nuova-password-chiara' })).status, 303);
  assert.equal((await s.get(`/reimposta/${link[1]}`)).status, 400, 'link monouso');
  await s.login('chiara@example.test', 'nuova-password-chiara');
  const uid = Number(r.location.split('/').pop());
  await admin.post(`/admin/allieve/${uid}/accessi`, { course_id: String(courseId), days: '30' });
  const e = (await ctx.db.query('SELECT expires_at FROM enrollments WHERE user_id = $1', [uid])).rows[0];
  assert.ok(e.expires_at > new Date(Date.now() + 29 * 86400000));
  assert.match((await s.get('/area')).text, /Corso base laminazione ciglia/);
  for (const p of ['/admin/allieve', `/admin/allieve/${uid}`, '/admin/allieve/export.csv', '/admin/attestati']) assert.equal((await admin.get(p)).status, 200, p);
});

test('landing: creazione, modifica, anteprima, pubblicazione, duplicazione', async () => {
  const r = await admin.post('/admin/landing/nuova', { title: 'Promo Natale', course_id: String(courseId), template: 'essenziale' });
  const id = Number(r.location.split('/').pop());
  const save = await multipart(admin, `/admin/landing/${id}`, { title: 'Promo Natale', slug: 'promo-natale', template: 'essenziale', course_id: String(courseId),
    subtitle: 'Solo per dicembre', benefits: 'Uno\nDue', faq_count: '3', promo_price: '399,00', show_call: '1', cta_label: 'Scopri il prezzo' });
  assert.equal(save.status, 303);
  assert.equal((await admin.get(`/admin/landing/${id}/anteprima`)).status, 200);
  assert.equal((await new Client(ctx.base).get('/l/promo-natale')).status, 404, 'bozza non pubblica');
  await admin.post(`/admin/landing/${id}/stato`, { status: 'published' });
  const pub = await new Client(ctx.base).get('/l/promo-natale');
  assert.equal(pub.status, 200); assert.match(pub.text, /Solo per dicembre/); assert.doesNotMatch(pub.text, /399/);
  assert.equal((await admin.post(`/admin/landing/${id}/duplica`)).status, 303);
  assert.equal((await admin.get('/admin/landing')).status, 200);
});

test('impostazioni, call, vendite, recensioni, email e dashboard', async () => {
  const s = await admin.post('/admin/impostazioni', { name: 'Mary Beauty Expert Academy', teacher_name: 'Mariangela', whatsapp: '+39 333 000 0000', instagram: 'javascript:alert(1)',
    tagline: 'Prova', unlock_scope: 'course', unlock_days: '15', unlock_dedupe: 'email_or_phone', pf_city: 'required', pf_experience: 'off', pf_business: 'optional', pf_message: 'optional', registration_open: '1' });
  assert.equal(s.status, 303);
  const acad = (await ctx.db.query(`SELECT value FROM settings WHERE key = 'academy'`)).rows[0].value;
  assert.equal(acad.instagram, '', 'link non http rifiutato'); assert.equal(acad.whatsapp, '393330000000');
  const { invalidateSettings } = await import('../src/services/settings.js'); invalidateSettings();
  const form = await new Client(ctx.base).post('/corsi/corso-base-laminazione-ciglia/prezzo', { ...VALID_FORM, email: 'citta@example.test' });
  assert.equal(form.status, 422, 'città resa obbligatoria dalle impostazioni');
  await admin.post('/admin/call/impostazioni', { enabled: '1', slot_minutes: '45', buffer_minutes: '15', days_ahead: '14', min_notice_hours: '12', confirmation: 'auto', mode_telefono: '1', mode_video: '1' });
  await admin.post('/admin/call/fasce', { weekday: '2', start_time: '10:00', end_time: '13:00' });
  await admin.post('/admin/call/chiusure', { day: '2026-12-25', reason: 'Natale' });
  invalidateSettings();
  assert.equal((await admin.get('/admin/call')).status, 200);
  assert.equal((await new Client(ctx.base).get('/call')).status, 200);
  const contact = (await ctx.db.query('SELECT id FROM contacts LIMIT 1')).rows[0].id;
  const o = await admin.post('/admin/vendite/nuovo', { contact_id: String(contact), course_id: String(courseId), agreed_price: '400,00', method: 'bonifico' });
  assert.equal(o.status, 303);
  for (const p of [o.location, '/admin/vendite', '/admin/vendite?export=1', '/admin/vendite/nuovo', '/admin/impostazioni', '/admin/email', '/admin', '/admin/corsi', '/admin/recensioni']) assert.equal((await admin.get(p)).status, 200, p);
  await admin.post('/admin/recensioni', { author: 'Sara', body: 'Recensione autentica di prova', course_id: String(courseId), authorized: '1', published: '1' });
  assert.match((await new Client(ctx.base).get('/corsi/corso-base-laminazione-ciglia')).text, /Recensione autentica di prova/);
  await admin.post('/admin/recensioni', { author: 'Non autorizzata', body: 'Non deve comparire', published: '1' });
  assert.doesNotMatch((await new Client(ctx.base).get('/')).text, /Non deve comparire/);
  await admin.post('/admin/impostazioni/stati', { label_1: 'Nuovo contatto', pos_1: '0', default: '1', new_label: 'Richiamare a gennaio' });
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM crm_statuses WHERE is_default`)).rows[0].n, 1);
});

test('duplicazione corso con contenuti, poi pagine pubbliche e area allieve senza errori', async () => {
  const r = await admin.post(`/admin/corsi/${courseId}/duplica`);
  assert.equal(r.status, 303);
  assert.equal((await admin.get(r.location)).status, 200);
  for (const p of ['/', '/academy', '/corsi', '/contatti', '/privacy', '/termini', '/cookie', '/registrati', '/password-dimenticata']) assert.equal((await new Client(ctx.base).get(p)).status, 200, p);
});
