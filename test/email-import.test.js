// Email di servizio (spente di default, attive con Secrets + EMAIL_SENDING_ENABLED), importazione allieve, sitemap e media.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, Client, ADMIN, fakeSmtp, courseIdBySlug, VALID_FORM } from './helpers.js';

let smtp; let ctx; let admin;
before(async () => {
  smtp = await fakeSmtp();
  ctx = await setup({ env: { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_FROM: 'academy@example.test', SMTP_ALLOW_INSECURE: '1', EMAIL_SENDING_ENABLED: '1', PUBLIC_BASE_URL: 'https://academy.example.test' } });
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  await ctx.db.query(`UPDATE settings SET value = value || '{"email":"mariangela@example.test"}' WHERE key = 'academy'`);
  (await import('../src/services/settings.js')).invalidateSettings();
});
after(async () => { await ctx.close(); await smtp.close(); });

test('email spente di default: nessun invio, solo registro', async () => {
  const off = await setup({ reset: false });
  try {
    assert.equal(off.config.emailEnabled, false);
    const c = new Client(off.base);
    assert.doesNotMatch((await c.get('/password-dimenticata')).text, /Invia le istruzioni/);
  } finally { await off.close(); }
});

test('registrazione con email di conferma e link funzionante', async () => {
  const c = new Client(ctx.base);
  const r = await c.post('/registrati', { first_name: 'Elena', last_name: 'Test', email: 'elena@example.test', password: 'password-elena-1', privacy: '1' });
  assert.equal(r.status, 303);
  const m = smtp.messages.find((x) => x.to === 'elena@example.test');
  assert.equal(m.subject, 'Benvenuta in Academy: conferma la tua email');
  assert.match(m.html, /Conferma la mia email/); assert.match(m.raw, /Content-ID: <logo>/);
  const link = /https:\/\/academy\.example\.test(\/verifica\/[\w-]+)/.exec(m.text)[1];
  assert.equal((await c.get(link)).status, 303);
  assert.ok((await ctx.db.query(`SELECT email_verified_at FROM users WHERE email = 'elena@example.test'`)).rows[0].email_verified_at);
  const log = (await ctx.db.query(`SELECT body, status FROM email_outbox WHERE to_email = 'elena@example.test'`)).rows[0];
  assert.equal(log.status, 'sent'); assert.doesNotMatch(log.body, /verifica/, 'link personale non salvato nel registro');
});

test('recupero password autonomo: email solo per account esistenti, risposta identica', async () => {
  const c = new Client(ctx.base);
  const before = smtp.messages.length;
  const r1 = await c.post('/password-dimenticata', { email: 'elena@example.test' });
  const r2 = await c.post('/password-dimenticata', { email: 'nessuno@example.test' });
  assert.equal(r1.location, r2.location);
  assert.equal(smtp.messages.length, before + 1);
  const link = /(\/reimposta\/[\w-]+)/.exec(smtp.messages.at(-1).text)[1];
  assert.equal((await c.post(link, { password: 'nuova-password-elena' })).status, 303);
  await new Client(ctx.base).login('elena@example.test', 'nuova-password-elena');
});

test('richiesta prezzo e call: avviso a Mariangela e conferma alla persona', async () => {
  await new Client(ctx.base).post('/corsi/corso-base-laminazione-ciglia/prezzo', VALID_FORM);
  const priceReceipt = smtp.messages.find((x) => x.to === VALID_FORM.email);
  assert.equal(priceReceipt.subject, 'Abbiamo ricevuto la tua richiesta di informazioni');
  assert.match(priceReceipt.text, /Corso base di laminazione ciglia/);
  const notice = smtp.messages.find((x) => x.to === 'mariangela@example.test' && /richiesta prezzo/.test(x.subject));
  assert.ok(notice); assert.match(notice.text, /academy\.example\.test\/admin\/crm\/\d+/);
  assert.doesNotMatch(notice.text, /€/);
  await ctx.db.query(`UPDATE settings SET value = '{"enabled":true,"slot_minutes":30,"buffer_minutes":0,"days_ahead":7,"min_notice_hours":0,"confirmation":"auto","modes":["telefono"]}' WHERE key = 'booking'`);
  for (let d = 0; d < 7; d++) await ctx.db.query(`INSERT INTO availability_rules(weekday, start_time, end_time) VALUES ($1,'08:00','20:00')`, [d]);
  (await import('../src/services/settings.js')).invalidateSettings();
  const { availableSlots } = await import('../src/services/booking.js');
  const slot = (await availableSlots(ctx.db, { enabled: true, slot_minutes: 30, days_ahead: 7, min_notice_hours: 0 }))[1].slots[0];
  const r = await new Client(ctx.base).post('/call', { ...VALID_FORM, email: 'call@example.test', phone: '3337778888', slot: slot.start.toISOString(), mode: 'telefono' });
  assert.equal(r.status, 303);
  assert.equal(smtp.messages.find((x) => x.to === 'call@example.test').subject, 'Consulenza confermata');
});

test('richiesta informazioni: conferma alla persona e avviso all’Academy', async () => {
  const r = await new Client(ctx.base).post('/contatti', { ...VALID_FORM, email: 'info@example.test', message: 'Vorrei conoscere i dettagli del corso.' });
  assert.equal(r.status, 303);
  const confirmation = smtp.messages.find((x) => x.to === 'info@example.test');
  assert.equal(confirmation.subject, 'Abbiamo ricevuto la tua richiesta di informazioni');
  assert.match(confirmation.text, /Mariangela la esaminerà/);
  const notice = smtp.messages.find((x) => x.to === 'mariangela@example.test' && /richiesta di informazioni/.test(x.subject));
  assert.ok(notice);
  assert.match(notice.text, /\/admin\/crm\/\d+/);
});

test('invito allieva con invio del link via email', async () => {
  await admin.post('/admin/allieve/nuova', { first_name: 'Ivana', last_name: 'Invito', email: 'ivana@example.test' });
  const m = smtp.messages.find((x) => x.to === 'ivana@example.test');
  assert.match(m.text, /\/reimposta\//);
});

test('importazione CSV: anteprima senza modifiche, poi conferma', async () => {
  const csv = 'email;nome;cognome;corso;scadenza\nstan1@example.test;Anna;Uno;Laminazione ciglia BASE;2027-12-31\nstan2@example.test;Bea;Due;percorso-completo;\nnon-valida;X;Y;Laminazione ciglia BASE;\nstan3@example.test;C;Tre;Corso inesistente;\n';
  const fd = new FormData(); fd.set('_csrf', await admin.csrf('/admin/accedi')); fd.set('csv_text', csv); fd.set('step', 'preview');
  const prev = await fetch(ctx.base + '/admin/allieve/importa', { method: 'POST', body: fd, headers: { cookie: admin.cookieHeader() } });
  const text = await prev.text();
  assert.match(text, /2 da importare/); assert.match(text, /email non valida/); assert.match(text, /corso non riconosciuto/);
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM users WHERE email LIKE 'stan%'`)).rows[0].n, 0, 'anteprima non modifica nulla');
  const r = await admin.post('/admin/allieve/importa', { csv_text: csv, step: 'confirm' });
  assert.equal(r.status, 303);
  const e = (await ctx.db.query(`SELECT u.email, e.source, e.expires_at FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.email LIKE 'stan%' ORDER BY u.email`)).rows;
  assert.equal(e.length, 2); assert.equal(e[0].source, 'migration'); assert.ok(e[0].expires_at); assert.equal(e[1].expires_at, null);
  await admin.post('/admin/allieve/importa', { csv_text: csv, step: 'confirm' });
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.email LIKE 'stan%'`)).rows[0].n, 2, 'reimportare non duplica');
});

test('foto docente, video e galleria in homepage; sitemap e canonical senza prezzi', async () => {
  const fd = new FormData(); fd.set('_csrf', await admin.csrf('/admin/accedi'));
  const img = fs.readFileSync('public/img/logo-192.jpg');
  fd.set('teacher_photo', new Blob([img], { type: 'image/jpeg' }), 'docente.jpg'); fd.set('gallery_new', new Blob([img], { type: 'image/jpeg' }), 'g.jpg');
  fd.set('intro_video_url', 'https://youtu.be/abcdefghijk');
  assert.equal((await fetch(ctx.base + '/admin/impostazioni/media', { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } })).status, 303);
  await admin.post('/admin/impostazioni', { name: 'Mary Beauty Expert Academy', teacher_name: 'Mariangela', teacher_bio: 'Biografia di prova', unlock_scope: 'course', unlock_days: '30', unlock_dedupe: 'email_or_phone', registration_open: '1' });
  (await import('../src/services/settings.js')).invalidateSettings();
  const a = (await ctx.db.query(`SELECT value FROM settings WHERE key = 'academy'`)).rows[0].value;
  assert.ok(a.teacher_photo_file_id, 'salvare le impostazioni non cancella la foto'); assert.equal(a.home_gallery.length, 1);
  const home = await new Client(ctx.base).get('/');
  assert.match(home.text, /youtube-nocookie\.com\/embed\/abcdefghijk/); assert.match(home.text, /home-intro-photo/);
  assert.match(home.text, /<link rel="canonical" href="https:\/\/academy\.example\.test\/">/);
  await ctx.db.query(`UPDATE courses SET list_price_cents = 77777`);
  const sm = await new Client(ctx.base).get('/sitemap.xml');
  assert.match(sm.text, /\/corsi\/corso-base-laminazione-ciglia/); assert.doesNotMatch(sm.text, /prezzo|777/);
  assert.match((await new Client(ctx.base).get('/robots.txt')).text, /Sitemap: https:\/\/academy\.example\.test\/sitemap\.xml/);
  void courseIdBySlug;
});
