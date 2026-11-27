// Lezioni progressive, codici sconto, firma sull'attestato, statistiche per periodo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, Client, ADMIN, createStudent, courseIdBySlug } from './helpers.js';

let ctx; let admin; let courseId; let student; let lessons = [];
before(async () => {
  ctx = await setup();
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  courseId = await courseIdBySlug(ctx.db, 'corso-base-laminazione-ciglia');
  student = await createStudent(ctx.db, 'progressiva@example.test');
  const m = (await ctx.db.query(`INSERT INTO modules(course_id, title) VALUES ($1,'M1') RETURNING id`, [courseId])).rows[0].id;
  for (let i = 0; i < 3; i++) lessons.push((await ctx.db.query(`INSERT INTO lessons(module_id, title, position) VALUES ($1,$2,$3) RETURNING id`, [m, `L${i + 1}`, i])).rows[0].id);
  await ctx.db.query('INSERT INTO enrollments(user_id, course_id) VALUES ($1,$2)', [student.id, courseId]);
  await ctx.db.query(`UPDATE courses SET list_price_cents = 50000, certificate_mode = 'auto' WHERE id = $1`, [courseId]);
});
after(() => ctx.close());

test('lezioni progressive: si apre solo la lezione successiva a quelle completate', async () => {
  const s = new Client(ctx.base); await s.login(student.email, student.password);
  assert.equal((await s.get(`/area/lezioni/${lessons[2]}`)).status, 200, 'di default tutte libere');
  await ctx.db.query('UPDATE courses SET sequential = true WHERE id = $1', [courseId]);
  assert.equal((await s.get(`/area/lezioni/${lessons[0]}`)).status, 200);
  assert.equal((await s.get(`/area/lezioni/${lessons[1]}`)).status, 403);
  assert.equal((await s.post(`/area/lezioni/${lessons[2]}/completa`)).status, 403);
  assert.match((await s.get(`/area/corsi/${courseId}`)).text, /si sblocca completando/);
  await s.post(`/area/lezioni/${lessons[0]}/completa`);
  assert.equal((await s.get(`/area/lezioni/${lessons[1]}`)).status, 200);
  assert.equal((await s.get(`/area/lezioni/${lessons[2]}`)).status, 403);
});

test('codici sconto: calcolo dal listino, limite utilizzi, corso e scadenza', async () => {
  assert.equal((await admin.post('/admin/sconti', { code: 'natale10', kind: 'percent', value: '10', course_id: String(courseId), max_uses: '1' })).status, 303);
  await admin.post('/admin/sconti', { code: 'SCADUTO', kind: 'fixed', value: '50,00', valid_until: '2020-01-01' });
  const contact = (await ctx.db.query(`INSERT INTO contacts(first_name, email) VALUES ('Sara','sara@example.test') RETURNING id`)).rows[0].id;
  const r = await admin.post('/admin/vendite/nuovo', { contact_id: String(contact), course_id: String(courseId), agreed_price: '', discount_code: 'Natale10', method: 'bonifico' });
  assert.equal(r.status, 303); assert.match(r.location, /^\/admin\/vendite\/\d+$/);
  const o = (await ctx.db.query('SELECT agreed_price_cents, discount_note, discount_code_id FROM orders ORDER BY id DESC LIMIT 1')).rows[0];
  assert.equal(o.agreed_price_cents, 45000); assert.match(o.discount_note, /NATALE10/); assert.ok(o.discount_code_id);
  const again = await admin.post('/admin/vendite/nuovo', { contact_id: String(contact), course_id: String(courseId), discount_code: 'NATALE10' });
  assert.match(again.location, /vendite\/nuovo/, 'codice esaurito');
  const other = await courseIdBySlug(ctx.db, 'corso-laminazione-avanzato');
  await admin.post('/admin/sconti/1/stato'); await admin.post('/admin/sconti/1/stato');
  await ctx.db.query('UPDATE discount_codes SET max_uses = NULL WHERE id = 1');
  assert.match((await admin.post('/admin/vendite/nuovo', { course_id: String(other), agreed_price: '100,00', discount_code: 'NATALE10' })).location, /vendite\/nuovo/, 'corso diverso');
  assert.match((await admin.post('/admin/vendite/nuovo', { course_id: String(courseId), agreed_price: '100,00', discount_code: 'SCADUTO' })).location, /vendite\/nuovo/, 'scaduto');
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM orders')).rows[0].n, 1);
  assert.equal((await admin.post('/admin/sconti', { code: 'natale10', kind: 'percent', value: '5' })).status, 303);
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM discount_codes')).rows[0].n, 2, 'codice duplicato rifiutato');
  assert.equal((await admin.get('/admin/sconti')).status, 200);
});

test('firma sull\'attestato e anteprima PDF in gestionale', async () => {
  const fd = new FormData();
  fd.set('_csrf', await admin.csrf('/admin/accedi'));
  fd.set('signature', new Blob([fs.readFileSync('public/img/logo-192.jpg')], { type: 'image/jpeg' }), 'firma.jpg');
  const res = await fetch(ctx.base + '/admin/impostazioni/firma', { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: admin.cookieHeader() } });
  assert.equal(res.status, 303);
  (await import('../src/services/settings.js')).invalidateSettings();
  assert.equal((await admin.get('/admin/impostazioni/firma.jpg')).status, 200);
  assert.equal((await new Client(ctx.base).get('/admin/impostazioni/firma.jpg')).status, 303, 'firma non pubblica');
  const s = new Client(ctx.base); await s.login(student.email, student.password);
  for (const l of lessons) await s.post(`/area/lezioni/${l}/completa`);
  const cert = (await ctx.db.query('SELECT id FROM certificates WHERE user_id = $1', [student.id])).rows[0];
  const pdf = await s.get(`/area/attestati/${cert.id}`);
  assert.equal(pdf.buf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.buf.toString('latin1'), /\/Im2 8 0 R/);
  assert.equal((await admin.get(`/admin/attestati/${cert.id}/pdf`)).status, 200);
});

test('statistiche per periodo', async () => {
  await new Client(ctx.base).post('/corsi/corso-base-laminazione-ciglia/prezzo', { first_name: 'A', last_name: 'B', email: 'stat@example.test', phone: '3331112233', privacy: '1', utm_campaign: 'meta-dic' });
  const r = await admin.get('/admin/statistiche');
  assert.equal(r.status, 200); assert.match(r.text, /meta-dic/);
  assert.equal((await admin.get('/admin/statistiche?dal=2026-01-01&al=2026-01-31')).status, 200);
  assert.equal((await admin.get('/admin/statistiche?dal=xx')).status, 200);
});
