// Autorizzazione lato server, ruoli, isolamento dati tra allieve, accesso ai corsi assegnati, progressi e attestati.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, ADMIN, createStudent, courseIdBySlug } from './helpers.js';
import { bootstrapAdmin, hashPassword, verifyPassword } from '../src/services/auth.js';
import { loadConfig } from '../src/config.js';

let ctx; let anna; let bea; let base; let bundle; let other; let lessonIds = []; let fileId;
before(async () => {
  ctx = await setup();
  base = await courseIdBySlug(ctx.db, 'corso-base-laminazione-ciglia');
  other = await courseIdBySlug(ctx.db, 'corso-laminazione-sopracciglia-tinta-grafica');
  bundle = await courseIdBySlug(ctx.db, 'percorso-completo');
  anna = await createStudent(ctx.db, 'anna@example.test');
  bea = await createStudent(ctx.db, 'bea@example.test');
  const m = (await ctx.db.query(`INSERT INTO modules(course_id, title) VALUES ($1,'Modulo 1') RETURNING id`, [base])).rows[0].id;
  for (const [i, t] of ['Introduzione', 'Pratica'].entries()) lessonIds.push((await ctx.db.query(`INSERT INTO lessons(module_id, title, position, body) VALUES ($1,$2,$3,'Testo riservato ${t}') RETURNING id`, [m, t, i])).rows[0].id);
  await ctx.db.query(`INSERT INTO lessons(module_id, title, position, published) VALUES ($1,'Bozza nascosta',9,false)`, [m]);
  fileId = (await ctx.db.query(`INSERT INTO files(name, mime, size, data, is_public) VALUES ('dispensa.pdf','application/pdf',8,$1,false) RETURNING id`, [Buffer.from('%PDF-1.4')])).rows[0].id;
  await ctx.db.query('INSERT INTO lesson_files(lesson_id, file_id, title) VALUES ($1,$2,$3)', [lessonIds[0], fileId, 'Dispensa']);
  await ctx.db.query(`INSERT INTO enrollments(user_id, course_id) VALUES ($1,$2)`, [anna.id, base]);
  await ctx.db.query(`UPDATE courses SET certificate_mode = 'auto' WHERE id = $1`, [base]);
  await ctx.db.query(`INSERT INTO orders(user_id, course_id, agreed_price_cents, status) VALUES ($1,$2,12345,'paid')`, [anna.id, base]);
});
after(() => ctx.close());

test('password con scrypt: hash non in chiaro e verifica corretta', async () => {
  const h = await hashPassword('una-password-lunga');
  assert.ok(h.startsWith('scrypt$') && !h.includes('una-password-lunga'));
  assert.equal(await verifyPassword('una-password-lunga', h), true);
  assert.equal(await verifyPassword('sbagliata-123456', h), false);
});

test('bootstrap admin fallisce in modo sicuro senza Secrets o con password debole', async () => {
  const cfg = loadConfig({});
  assert.equal((await bootstrapAdmin(ctx.db, { ...cfg, adminPassword: '' })).created, false);
  assert.equal((await bootstrapAdmin(ctx.db, { ...cfg, adminPassword: 'corta' })).reason, 'weak_password');
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM users WHERE role = 'admin'`)).rows[0].n, 1);
});

test('gestionale: anonimi reindirizzati al login, allieve respinte (403), admin ammesso', async () => {
  const anon = new Client(ctx.base);
  for (const p of ['/admin', '/admin/crm', '/admin/crm/export.csv', '/admin/vendite', '/admin/corsi', '/admin/allieve/export.csv']) {
    const r = await anon.get(p); assert.equal(r.status, 303, p); assert.match(r.headers.get('location'), /^\/admin\/accedi/);
  }
  const s = new Client(ctx.base); await s.login(anna.email, anna.password);
  assert.equal((await s.get('/admin')).status, 403);
  assert.equal((await s.get('/admin/crm/export.csv')).status, 403);
  assert.equal((await s.post('/admin/allieve/' + bea.id + '/accessi', { course_id: base })).status, 403);
  const a = new Client(ctx.base); await a.loginAdmin(ADMIN.password);
  assert.equal((await a.get('/admin')).status, 200);
});

test('admin accede con la sola password, senza accesso dal login allieve', async () => {
  const anon = new Client(ctx.base);
  const login = await anon.get('/admin/accedi');
  assert.equal(login.status, 200);
  assert.match(login.text, /name="password"/);
  assert.doesNotMatch(login.text, /type="email"/);
  assert.equal((await anon.post('/admin/accedi', { password: 'password-sbagliata' })).status, 401);

  const studentForm = await new Client(ctx.base).post('/accedi', {
    email: 'admin@system.invalid', password: ADMIN.password,
  });
  assert.equal(studentForm.status, 401);

  const admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  assert.equal((await admin.get('/admin')).status, 200);
});

test('login errato non rivela se l\'account esiste', async () => {
  const c = new Client(ctx.base);
  const r1 = await c.post('/accedi', { email: anna.email, password: 'sbagliata-xxxxx' });
  const r2 = await c.post('/accedi', { email: 'inesistente@example.test', password: 'sbagliata-xxxxx' });
  assert.equal(r1.status, 401); assert.equal(r2.status, 401);
  assert.match(r1.text, /Email o password non corretti/); assert.match(r2.text, /Email o password non corretti/);
});

test('l\'allieva vede solo i corsi assegnati e solo i propri acquisti', async () => {
  const a = new Client(ctx.base); await a.login(anna.email, anna.password);
  const b = new Client(ctx.base); await b.login(bea.email, bea.password);
  const pa = await a.get('/area');
  assert.match(pa.text, /Corso base laminazione ciglia/);
  assert.match(pa.text, /123,45/);
  const pb = await b.get('/area');
  assert.doesNotMatch(pb.text, /Corso base laminazione ciglia/);
  assert.doesNotMatch(pb.text, /123,45/);
  assert.equal((await b.get(`/area/corsi/${base}`)).status, 403);
  assert.equal((await b.get(`/area/lezioni/${lessonIds[0]}`)).status, 403);
  assert.doesNotMatch((await b.get(`/area/lezioni/${lessonIds[0]}`)).text, /Testo riservato/);
  assert.equal((await b.get(`/area/file/${fileId}`)).status, 403);
  assert.equal((await b.post(`/area/lezioni/${lessonIds[0]}/completa`)).status, 403);
  assert.equal((await a.get(`/area/file/${fileId}`)).status, 200);
  // file riservato non raggiungibile dal percorso pubblico
  assert.equal((await new Client(ctx.base).get(`/file/${fileId}`)).status, 404);
  // lezione non pubblicata non accessibile
  const hidden = (await ctx.db.query(`SELECT id FROM lessons WHERE NOT published`)).rows[0].id;
  assert.equal((await a.get(`/area/lezioni/${hidden}`)).status, 404);
  // anonimo
  assert.equal((await new Client(ctx.base).get(`/area/lezioni/${lessonIds[0]}`)).status, 303);
});

test('percorso completo abilita i tre corsi inclusi; scadenza e revoca tolgono l\'accesso; sospendere le vendite no', async () => {
  const b = new Client(ctx.base); await b.login(bea.email, bea.password);
  const e = (await ctx.db.query(`INSERT INTO enrollments(user_id, course_id) VALUES ($1,$2) RETURNING id`, [bea.id, bundle])).rows[0].id;
  const area = await b.get('/area');
  for (const t of ['Corso base laminazione ciglia', 'Corso laminazione avanzato', 'Corso laminazione sopracciglia e tinta grafica']) assert.match(area.text, new RegExp(t));
  assert.equal((await b.get(`/area/corsi/${other}`)).status, 200);
  await ctx.db.query(`UPDATE courses SET sales_open = false WHERE id = $1`, [bundle]);
  assert.equal((await b.get(`/area/corsi/${other}`)).status, 200, 'sospendere le vendite non revoca gli accessi');
  await ctx.db.query(`UPDATE enrollments SET expires_at = now() - interval '1 day' WHERE id = $1`, [e]);
  assert.equal((await b.get(`/area/corsi/${other}`)).status, 403, 'accesso scaduto');
  await ctx.db.query(`UPDATE enrollments SET expires_at = NULL, revoked_at = now() WHERE id = $1`, [e]);
  assert.equal((await b.get(`/area/corsi/${other}`)).status, 403, 'accesso revocato');
});

test('avanzamento: da iniziare → in corso → completato, ripresa dall\'ultima lezione e attestato PDF', async () => {
  const a = new Client(ctx.base); await a.login(anna.email, anna.password);
  assert.match((await a.get('/area')).text, /Da iniziare/);
  await a.get(`/area/lezioni/${lessonIds[0]}`);
  const r = await a.post(`/area/lezioni/${lessonIds[0]}/completa`);
  assert.equal(r.location, `/area/lezioni/${lessonIds[1]}`);
  let page = await a.get(`/area/corsi/${base}`);
  assert.match(page.text, /in corso/);
  assert.match(page.text, new RegExp(`/area/lezioni/${lessonIds[0]}`));
  await a.post(`/area/lezioni/${lessonIds[1]}/completa`);
  page = await a.get('/area');
  assert.match(page.text, /Completati/);
  const cert = (await ctx.db.query('SELECT id, status FROM certificates WHERE user_id = $1', [anna.id])).rows[0];
  assert.equal(cert.status, 'issued');
  const pdf = await a.get(`/area/attestati/${cert.id}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.buf.subarray(0, 5).toString(), '%PDF-');
  // un'altra allieva non può scaricarlo
  const b = new Client(ctx.base); await b.login(bea.email, bea.password);
  assert.equal((await b.get(`/area/attestati/${cert.id}`)).status, 404);
});

test('ordine: accesso attivabile solo a pagamento confermato', async () => {
  const admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  const c = (await ctx.db.query(`INSERT INTO contacts(first_name, email, user_id) VALUES ('Bea','bea@example.test',$1) RETURNING id`, [bea.id])).rows[0].id;
  const o = (await ctx.db.query(`INSERT INTO orders(contact_id, user_id, course_id, agreed_price_cents) VALUES ($1,$2,$3,50000) RETURNING id`, [c, bea.id, other])).rows[0].id;
  const r1 = await admin.post(`/admin/vendite/${o}/attiva`);
  assert.equal(r1.status, 400);
  await admin.post(`/admin/vendite/${o}/movimento`, { kind: 'payment', amount: '200,00', method: 'bonifico' });
  assert.equal((await ctx.db.query('SELECT status FROM orders WHERE id = $1', [o])).rows[0].status, 'partial');
  assert.equal((await admin.post(`/admin/vendite/${o}/attiva`)).status, 400);
  await admin.post(`/admin/vendite/${o}/movimento`, { kind: 'payment', amount: '300,00', method: 'bonifico' });
  assert.equal((await ctx.db.query('SELECT status FROM orders WHERE id = $1', [o])).rows[0].status, 'paid');
  assert.equal((await admin.post(`/admin/vendite/${o}/attiva`)).status, 303);
  const b = new Client(ctx.base); await b.login(bea.email, bea.password);
  assert.equal((await b.get(`/area/corsi/${other}`)).status, 200);
});
