// Requisiti del documento operativo aggiunti: Formazione, risultati in home, landing con modulo e clic,
// eventi di conversione con consenso, annullamento e promemoria call, materiali, filtri allieve, modello attestato, preferenze avvisi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, Client, ADMIN, createStudent, courseIdBySlug, VALID_FORM, fakeSmtp } from './helpers.js';
import { sendDueReminders } from '../src/services/reminders.js';
import { invalidateSettings } from '../src/services/settings.js';

const SLUG = 'corso-base-laminazione-ciglia';
let ctx; let smtp; let admin; let courseId;
const setSetting = async (key, patch) => { await ctx.db.query(`UPDATE settings SET value = value || $2::jsonb WHERE key = $1`, [key, patch]); invalidateSettings(); };

before(async () => {
  smtp = await fakeSmtp();
  ctx = await setup({ env: { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_FROM: 'academy@example.test', SMTP_ALLOW_INSECURE: '1', EMAIL_SENDING_ENABLED: '1' } });
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  courseId = await courseIdBySlug(ctx.db, SLUG);
  await setSetting('academy', { email: 'mariangela@example.test', whatsapp: '393331112222' });
});
after(async () => { await ctx.close(); await smtp.close(); });

test('menu con Formazione e link Admin nel footer; pagina Formazione; catalogo per categorie', async () => {
  const home = await new Client(ctx.base).get('/');
  assert.match(home.text, /href="\/formazione"/); assert.match(home.text, /href="\/admin\/accedi"[^>]*>Admin</);
  const f = await new Client(ctx.base).get('/formazione');
  assert.equal(f.status, 200); assert.match(f.text, /Percorsi formativi/); assert.match(f.text, /Corso completo ciglia \+ sopracciglia/);
  const cat = (await ctx.db.query(`INSERT INTO categories(name) VALUES ('Ciglia') RETURNING id`)).rows[0].id;
  await ctx.db.query('UPDATE courses SET category_id = $1 WHERE id = $2', [cat, courseId]);
  const list = (await new Client(ctx.base).get('/corsi')).text;
  assert.match(list, /<h2>Ciglia<\/h2>/); assert.match(list, /<h2>Altri corsi<\/h2>/);
});

test('risultati prima/dopo dei corsi in evidenza mostrati in homepage', async () => {
  const img = fs.readFileSync('public/img/logo-192.jpg');
  const a = (await ctx.db.query(`INSERT INTO files(name, mime, size, data, is_public) VALUES ('p.jpg','image/jpeg',$1,$2,true) RETURNING id`, [img.length, img])).rows[0].id;
  await ctx.db.query(`UPDATE courses SET before_after = $1, featured = true WHERE id = $2`, [JSON.stringify([{ before: a, after: a, caption: 'Laminazione' }]), courseId]);
  const home = await new Client(ctx.base).get('/');
  assert.match(home.text, /Prima e dopo/); assert.match(home.text, /Laminazione/);
});

test('landing: modulo nella pagina, clic contati, evento Lead solo con consenso', async () => {
  await ctx.db.query(`INSERT INTO landings(slug, template, status, course_id, title, content) VALUES ('lp','elegante','published',$1,'Promo',$2)`, [courseId, { show_form: true, show_whatsapp: true }]);
  const page = await new Client(ctx.base).get('/l/lp?utm_campaign=ig-dic');
  assert.match(page.text, /action="\/l\/lp\/prezzo"/); assert.match(page.text, /name="utm_campaign" value="ig-dic"/);
  const c = new Client(ctx.base);
  c.jar.mb_stats = 'yes';
  assert.equal((await c.get('/l/lp/clic/prezzo?utm_campaign=ig-dic')).headers.get('location'), '/l/lp/prezzo?utm_campaign=ig-dic');
  assert.match((await c.get('/l/lp/clic/whatsapp')).headers.get('location'), /^https:\/\/wa\.me\/393331112222/);
  assert.equal((await c.get('/l/lp/clic/altro')).status, 404);
  const clicks = (await ctx.db.query(`SELECT clicks FROM landings WHERE slug = 'lp'`)).rows[0].clicks;
  assert.deepEqual(clicks, { prezzo: 1, whatsapp: 1 });
  await setSetting('tracking', { meta_pixel_id: '123456789' });
  const withConsent = new Client(ctx.base); withConsent.jar.mb_consent = 'all';
  await withConsent.post('/l/lp/prezzo', { ...VALID_FORM, email: 'lead1@example.test', phone: '3331230001', source_page: '/l/lp', utm_campaign: 'ig-dic' });
  const p1 = await withConsent.get('/l/lp/prezzo');
  assert.match(p1.text, /fbq\('track','Lead'\)/);
  assert.doesNotMatch((await withConsent.get('/l/lp/prezzo')).text, /track','Lead'/, 'evento una sola volta');
  const noConsent = new Client(ctx.base);
  await noConsent.post('/l/lp/prezzo', { ...VALID_FORM, email: 'lead2@example.test', phone: '3331230002' });
  assert.doesNotMatch((await noConsent.get('/l/lp/prezzo')).text, /fbq|connect\.facebook/);
  assert.equal((await ctx.db.query(`SELECT campaign FROM contact_events WHERE landing_id IS NOT NULL ORDER BY id LIMIT 1`)).rows[0].campaign, 'ig-dic');
  await setSetting('tracking', { meta_pixel_id: '' });
  const adminList = await admin.get('/admin/landing');
  assert.match(adminList.text, /prezzo 1/);
});

test('call: link di annullamento nell\'email, annullamento entro il limite, promemoria inviato una volta', async () => {
  await setSetting('booking', { enabled: true, slot_minutes: 30, days_ahead: 7, min_notice_hours: 0, confirmation: 'auto', modes: ['telefono'], cancel_hours: 2, reminder_hours: 48 });
  for (let d = 0; d < 7; d++) await ctx.db.query(`INSERT INTO availability_rules(weekday, start_time, end_time) VALUES ($1,'00:00','23:59')`, [d]);
  const { availableSlots } = await import('../src/services/booking.js');
  const slot = (await availableSlots(ctx.db, { enabled: true, slot_minutes: 30, days_ahead: 7 }))[1].slots[2];
  const c = new Client(ctx.base);
  await c.post('/call', { ...VALID_FORM, email: 'annulla@example.test', phone: '3339990001', slot: slot.start.toISOString(), mode: 'telefono' });
  const mail = smtp.messages.find((m) => m.to === 'annulla@example.test');
  const link = /(\/call\/annulla\/[\w-]+)/.exec(mail.text)[1];
  const log = (await ctx.db.query(`SELECT body FROM email_outbox WHERE to_email = 'annulla@example.test'`)).rows[0].body;
  assert.doesNotMatch(log, /annulla\//, 'link personale non salvato nel registro');
  // promemoria: entro 48 ore → inviato, una sola volta
  const sent = await sendDueReminders(ctx.db, ctx.config);
  assert.equal(sent, 1);
  assert.equal(await sendDueReminders(ctx.db, ctx.config), 0);
  assert.ok(smtp.messages.some((m) => m.to === 'annulla@example.test' && /Promemoria/.test(m.subject)));
  assert.match((await c.get(link)).text, /Conferma annullamento/);
  assert.equal((await c.post(link)).status, 303);
  assert.equal((await ctx.db.query(`SELECT status FROM bookings WHERE starts_at = $1`, [slot.start])).rows[0].status, 'cancelled');
  assert.ok(smtp.messages.some((m) => m.to === 'mariangela@example.test' && /annullata/.test(m.subject)));
  // troppo tardi per annullare online
  await ctx.db.query(`UPDATE bookings SET status = 'confirmed', starts_at = now() + interval '1 hour', ends_at = now() + interval '90 minutes' WHERE starts_at = $1`, [slot.start]);
  assert.match((await c.get(link)).text, /Non è più possibile annullare/);
  assert.equal((await c.post(link)).status, 400);
});

test('preferenze avvisi: avviso disattivato non viene inviato', async () => {
  await setSetting('notifications', { price_request: false });
  const before = smtp.messages.filter((m) => m.to === 'mariangela@example.test' && /richiesta prezzo/.test(m.subject)).length;
  await new Client(ctx.base).post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: 'silenzio@example.test', phone: '3337770001' });
  assert.equal(smtp.messages.filter((m) => m.to === 'mariangela@example.test' && /richiesta prezzo/.test(m.subject)).length, before);
  await setSetting('notifications', { price_request: true });
});

test('area allieve: materiali didattici e immagini nella lezione; filtri allieve nel gestionale', async () => {
  const st = await createStudent(ctx.db, 'materiali@example.test');
  await ctx.db.query('INSERT INTO enrollments(user_id, course_id) VALUES ($1,$2)', [st.id, courseId]);
  const m = (await ctx.db.query(`INSERT INTO modules(course_id, title) VALUES ($1,'M') RETURNING id`, [courseId])).rows[0].id;
  const l = (await ctx.db.query(`INSERT INTO lessons(module_id, title) VALUES ($1,'Lezione con foto') RETURNING id`, [m])).rows[0].id;
  const img = fs.readFileSync('public/img/logo-192.jpg');
  const fi = (await ctx.db.query(`INSERT INTO files(name, mime, size, data) VALUES ('schema.jpg','image/jpeg',$1,$2) RETURNING id`, [img.length, img])).rows[0].id;
  const fp = (await ctx.db.query(`INSERT INTO files(name, mime, size, data) VALUES ('dispensa.pdf','application/pdf',8,$1) RETURNING id`, [Buffer.from('%PDF-1.4')])).rows[0].id;
  await ctx.db.query(`INSERT INTO lesson_files(lesson_id, file_id, title) VALUES ($1,$2,'Schema'),($1,$3,'Dispensa tecnica')`, [l, fi, fp]);
  const s = new Client(ctx.base); await s.login(st.email, st.password);
  const lesson = await s.get(`/area/lezioni/${l}`);
  assert.match(lesson.text, new RegExp(`<img src="/area/file/${fi}"`)); assert.match(lesson.text, /Dispensa tecnica/);
  const mat = await s.get('/area/materiali');
  assert.match(mat.text, /Dispensa tecnica/); assert.match(mat.text, /Lezione con foto/);
  const other = await createStudent(ctx.db, 'nomateriali@example.test');
  const o = new Client(ctx.base); await o.login(other.email, other.password);
  assert.doesNotMatch((await o.get('/area/materiali')).text, /Dispensa tecnica/);
  await ctx.db.query(`INSERT INTO orders(user_id, course_id, agreed_price_cents, status) VALUES ($1,$2,30000,'pending')`, [st.id, courseId]);
  const due = await admin.get('/admin/allieve?pagamenti=1');
  assert.match(due.text, /materiali@example\.test/); assert.doesNotMatch(due.text, /nomateriali@example\.test/);
  assert.match((await admin.get('/admin/allieve?attivita=attive')).text, /materiali@example\.test/);
  assert.match((await admin.get('/admin/allieve?attivita=mai')).text, /nomateriali@example\.test/);
});

test('modello attestato modificabile, con avvertenza fissa', async () => {
  await admin.post('/admin/impostazioni/attestato', { heading: 'ATTESTATO DI PARTECIPAZIONE', intro: 'Si attesta che', middle: 'ha frequentato il corso', footer: 'Rilasciato da {academy}.' });
  invalidateSettings();
  const pdf = await admin.get('/admin/impostazioni/attestato-prova.pdf');
  const txt = pdf.buf.toString('latin1');
  assert.match(txt, /ATTESTATO DI PARTECIPAZIONE/); assert.match(txt, /Rilasciato da Mary Beauty Expert Academy\./);
  assert.match(txt, /Non costituisce titolo, qualifica o certificazione ufficiale\./);
  assert.match((await admin.get('/admin/impostazioni')).text, /Modello dell'attestato/);
});
