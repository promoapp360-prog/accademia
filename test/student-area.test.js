import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerStudentRoutes } from '../src/routes/student.js';
import { registerAccountRoutes } from '../src/routes/account.js';
import { studentCatalog, studentOrders, studentCertificates, studentResume } from '../src/services/student-area.js';
import { renderDashboard, renderStudentCatalog, renderStudentOrders, renderStudentCertificates, renderStudentCart } from '../src/views/student-dashboard.js';

const student = { id: 71, role: 'student', first_name: 'Allieva', last_name: 'Prova', email: 'allieva@example.test' };
const course = { id: 4, title: 'Laminazione Base', slug: 'corso-base-laminazione-ciglia', subtitle: '', duration: 'Online' };
const pendingOrder = { id: 31, title: course.title, status: 'pending', agreed_price_cents: 12345, payment_token: 'token-ordine-proprio' };
const newRoutes = ['/area', '/area/corsi', '/area/esplora', '/area/acquisti', '/area/materiali', '/area/attestati', '/area/assistenza'];

function context(path, user = student) {
  const result = {};
  return {
    result, user, url: new URL(path, 'https://academy.example.test'), params: {}, body: {},
    cookies: {}, csrf: 'csrf-di-test', nonce: 'nonce-di-test',
    settings: { academy: {}, tracking: {}, accounts: { registration_open: true }, payment_methods: { salon: true } },
    html(value, status = 200) { result.html = String(value); result.status = status; },
    redirect(path) { result.location = path; },
    flashNext() {}, setCookie() {},
  };
}

function harness({ owned = [], orders = [], certificates = [], catalog = [course] } = {}) {
  const handlers = new Map();
  const queries = [];
  const db = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('WITH grants')) return { rows: owned };
      if (sql.includes('e.starts_at > now()') && sql.includes('FROM enrollments e')) return { rows: [] };
      if (sql.includes('SELECT count(l.id)')) return { rows: [{ total: 3, done: 1, last_lesson_id: 11 }] };
      if (sql.includes('AS has_access')) return { rows: catalog };
      if (sql.includes('FROM orders o')) return { rows: orders };
      if (sql.includes('FROM certificates ce')) return { rows: certificates };
      if (sql.includes('FROM lesson_progress p')) return { rows: [{ courseId: 4, courseTitle: course.title, lessonId: 11, lessonTitle: 'Lezione 1' }] };
      if (sql.startsWith('SELECT 1 FROM users')) return { rows: [] };
      if (sql.startsWith('UPDATE users SET first_name')) return { rows: [], rowCount: 1 };
      if (sql.startsWith('INSERT INTO users')) return { rows: [{ id: student.id }] };
      if (sql.startsWith('UPDATE contacts SET user_id') || sql.startsWith('INSERT INTO sessions')) return { rows: [], rowCount: 1 };
      throw Error('Query inattesa: ' + sql);
    },
    async tx(fn) { return fn(db); },
  };
  const router = {
    get(path, ...callbacks) { handlers.set(`GET ${path}`, callbacks); },
    post(path, ...callbacks) { handlers.set(`POST ${path}`, callbacks); },
  };
  const deps = { db, config: {}, rateLimit: () => true };
  registerStudentRoutes(router, deps);
  registerAccountRoutes(router, deps);
  return {
    queries, db,
    async request(path, { user = student, method = 'GET', body = {} } = {}) {
      const ctx = context(path, user);
      ctx.body = body;
      const callbacks = handlers.get(`${method} ${path}`);
      assert.ok(callbacks, `${method} ${path} deve essere registrata`);
      for (const callback of callbacks) if (await callback(ctx) === false) break;
      return ctx.result;
    },
  };
}

test('Una nuova allieva ha una dashboard utile anche senza acquisti e senza accesso alle lezioni', async () => {
  const h = harness();
  const { html, status } = await h.request('/area');
  assert.equal(status, 200);
  assert.match(html, /Ciao, Allieva/);
  assert.match(html, /Qui troverai le tue lezioni/);
  assert.match(html, /href="\/area\/esplora"/);
  assert.match(html, /Il tuo riepilogo/);
  assert.doesNotMatch(html, /iframe|youtube|href="\/admin|Navigazione principale|Gestionale/);
  assert.doesNotMatch(html, /href="\/area\/lezioni\//);
  assert.ok(!h.queries.some(({ sql }) => sql.includes('FROM lesson_progress p')));
  assert.ok(!h.queries.some(({ sql }) => /^\s*(INSERT|UPDATE|DELETE)/.test(sql)));
});

test('Le nuove sezioni sono protette: anonime al login, amministratori al gestionale', async () => {
  for (const path of [...newRoutes, '/area/profilo']) {
    const h = harness();
    assert.match((await h.request(path, { user: null })).location, /^\/accedi\?next=/);
    assert.equal((await h.request(path, { user: { ...student, role: 'admin' } })).location, '/admin');
    assert.equal(h.queries.length, 0);
  }
});

test('Tutte le pagine allieve hanno navigazione dedicata, noindex e logout CSRF', async () => {
  const h = harness();
  for (const path of [...newRoutes, '/area/profilo']) {
    const { html } = await h.request(path);
    assert.match(html, /Navigazione area allieve/);
    assert.match(html, /name="robots" content="noindex"/);
    assert.match(html, /action="\/esci"/);
    assert.match(html, /name="_csrf" value="csrf-di-test"/);
    assert.match(html, /Sviluppato da/);
    assert.match(html, /student-area\.css/);
    assert.equal((html.match(/id="main"/g) || []).length, 1);
    assert.match(html, new RegExp(`href="${path}"[^>]*aria-current="page"`));
    assert.doesNotMatch(html, /href="\/admin/);
  }
});

test('Dashboard con iscrizione valida mostra avanzamento e ultima lezione autorizzata', async () => {
  const h = harness({ owned: [course], orders: [pendingOrder] });
  const { html } = await h.request('/area');
  assert.match(html, /href="\/area\/lezioni\/11"/);
  assert.match(html, /Riprendi da dove eri rimasta/);
  assert.match(html, /1 di 3 lezioni/);
  assert.match(html, /33%/);
  const lastLesson = h.queries.find(({ sql }) => sql.includes('AS "lessonId"'));
  assert.deepEqual(lastLesson.params, [student.id, JSON.stringify([course.id])]);
  assert.match(lastLesson.sql, /l\.published/);
  assert.match(lastLesson.sql, /last_viewed_at DESC/);
});

test('Catalogo autenticato mostra il prezzo solo per acquisti disponibili in salone', async () => {
  let sqlRead;
  const db = { async query(sql, params) {
    sqlRead = sql;
    assert.deepEqual(params, [student.id]);
    return { rows: [
      { ...course, sale_mode: 'contact', sales_open: true, has_access: false, list_price_cents: 10000 },
      { ...course, id: 5, has_access: true, sale_mode: 'online', sales_open: true },
      { ...course, id: 6, sale_mode: 'online', sales_open: false },
      { ...course, id: 7, sale_mode: 'call', sales_open: true, list_price_cents: 15000 },
    ] };
  } };
  const on = await studentCatalog(db, student.id, { payments: { simulation: true } }, {});
  assert.deepEqual(on.map(c => c.can_buy), [true, false, false, true]);
  assert.equal(on[0].salon_price_cents, 10000);
  const off = await studentCatalog(db, student.id, {}, { payment_methods: { salon: false } });
  assert.ok(off.every(c => !c.can_buy));
  assert.match(sqlRead, /c\.status = 'published'/);
  assert.match(sqlRead, /e\.user_id = \$1/);
  assert.match(sqlRead, /revoked_at IS NULL/);
  assert.match(sqlRead, /e\.starts_at <= now\(\)/);
  assert.match(sqlRead, /e\.expires_at > now\(\)/);
  assert.match(sqlRead, /bundle_items/);
  assert.match(sqlRead, /list_price_cents/);
  assert.doesNotMatch(sqlRead, /video_url|lessons|password/i);
});

test('Il catalogo allieve collega i corsi acquistabili al carrello senza esporre prezzi pubblicamente', () => {
  const html = String(renderStudentCatalog({ ctx: { csrf: 'token' }, courses: [
    { ...course, id: 1, slug: 'base', can_buy: true, salon_price_cents: 10000 },
    { ...course, id: 2, slug: 'mio', has_access: true, can_buy: false },
    { ...course, id: 3, slug: 'completo', has_access: true, is_bundle: true },
    { ...course, id: 4, slug: 'su-richiesta', can_buy: false },
  ] }));
  assert.match(html, /action="\/area\/carrello\/aggiungi\/base"/);
  assert.match(html, /Aggiungi al carrello/);
  assert.match(html, /href="\/area\/corsi\/2"/);
  assert.match(html, /href="\/area\/corsi"/);
  assert.match(html, /href="\/corsi\/su-richiesta"/);
  assert.match(html, /href="\/call"/);
  assert.match(html, /€|EUR/);
  assert.doesNotMatch(html, /iframe|youtube|href="\/acquista\/|action="\/area\/carrello\/aggiungi\/mio"/);
  assert.match(String(renderStudentCatalog({ courses: [course] })), /corso-base-laminazione-ciglia\.webp/);
});

test('Il catalogo consente l’acquisto diretto quando Stripe è attivo anche senza pagamento in sede', async () => {
  const row = { ...course, sales_open: true, has_access: false, list_price_cents: 15000, offer_price_cents: null };
  const db = { async query() { return { rows: [row] }; } };
  const [withStripe] = await studentCatalog(db, student.id, { payments: { stripe: { secretKey: 'configured' } } }, {
    payment_methods: { salon: false, stripe: true },
  });
  const [withoutStripe] = await studentCatalog(db, student.id, { payments: {} }, {
    payment_methods: { salon: false, stripe: true },
  });
  assert.equal(withStripe.can_buy, true);
  assert.equal(withoutStripe.can_buy, false);
});

test('Il carrello mostra Stripe e pagamento in centro, richiedendo le condizioni', () => {
  const html = String(renderStudentCart({
    ctx: { csrf: 'token' },
    confirmation: true,
    courses: [{ ...course, salon_price_cents: 12000 }],
    paymentMethods: ['stripe', 'salone'],
  }));
  assert.match(html, /Pagamento presso il centro/);
  assert.match(html, /Pagamento online con Stripe/);
  assert.match(html, /Klarna se disponibili/);
  assert.match(html, /name="provider" value="stripe"/);
  assert.match(html, /name="terms"/);
  assert.match(html, /Conferma ordine con obbligo di pagamento/);
  assert.match(html, /corso sarà sbloccato/);
  assert.doesNotMatch(html, /PayPal/);
});

test('Acquisti e attestati sono selezionati esclusivamente per la proprietaria', async () => {
  const seen = [];
  const db = { async query(sql, params) { seen.push(sql); assert.deepEqual(params, [student.id]); return { rows: [] }; } };
  await studentOrders(db, student.id);
  await studentCertificates(db, student.id);
  assert.match(seen[0], /WHERE o\.user_id = \$1/);
  assert.match(seen[0], /CASE WHEN o\.status IN \('pending','partial'\)/);
  assert.match(seen[1], /WHERE ce\.user_id = \$1/);
  const noQuery = { query() { throw Error('Nessun corso autorizzato'); } };
  assert.equal(await studentResume(noQuery, student.id, []), null);
});

test('Pagamenti riprendibili solo per ordini aperti e attestati scaricabili solo se rilasciati', () => {
  const orders = String(renderStudentOrders({ orders: [
    pendingOrder,
    { ...pendingOrder, id: 32, status: 'partial', payment_token: 'parziale' },
    { ...pendingOrder, id: 35, method: 'salone', payment_token: 'attesa-salone' },
    { ...pendingOrder, id: 33, status: 'paid', payment_token: 'pagato' },
    { ...pendingOrder, id: 34, status: 'cancelled', payment_token: 'annullato' },
  ] }));
  assert.match(orders, /href="\/paga\/token-ordine-proprio"/);
  assert.match(orders, /href="\/paga\/parziale"/);
  assert.doesNotMatch(orders, /href="\/paga\/attesa-salone"/);
  assert.match(orders, /in attesa della conferma del saldo/);
  assert.doesNotMatch(orders, /href="\/paga\/(?:pagato|annullato)"/);
  const certs = String(renderStudentCertificates({ certificates: [
    { id: 1, title: 'Base', status: 'issued' }, { id: 2, title: 'Altro', status: 'pending' },
    { id: 3, title: 'Avanzato', status: 'revoked' },
  ] }));
  assert.match(certs, /href="\/area\/attestati\/1"/);
  assert.doesNotMatch(certs, /href="\/area\/attestati\/[23]"/);
});

test('Dati e titoli sono escapati e i contatori derivano dai dati reali', () => {
  const html = String(renderDashboard({
    user: { first_name: '<script>alert(1)</script>' },
    courses: [{ ...course, progress: { total: 7, done: 2, percent: 29, state: 'in corso' } }],
    certificates: [{ status: 'issued' }, { status: 'pending' }], orders: [pendingOrder], catalog: [],
  }));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<strong>2<\/strong><span>Lezioni completate/);
  assert.match(html, /<strong>1<\/strong><span>Attestati disponibili/);
  assert.match(html, /<strong>1<\/strong><span>Ordini da completare/);
});

test('Il profilo amministrativo usa il gestionale e non è accessibile alle allieve', async () => {
  const h = harness();
  const { html } = await h.request('/admin/profilo', { user: { ...student, role: 'admin' } });
  assert.match(html, /<body class="admin">/);
  assert.match(html, /action="\/admin\/profilo"/);
  assert.doesNotMatch(html, /Navigazione area allieve/);
  await assert.rejects(h.request('/admin/profilo'), { status: 403 });
  await assert.rejects(h.request('/admin/profilo', { method: 'POST' }), { status: 403 });
  assert.equal(h.queries.length, 0);
});

test('Modifica profilo valida conserva il proprio ruolo e aggiorna solo l’account autenticato', async () => {
  const h = harness();
  const result = await h.request('/area/profilo', { method: 'POST', body: {
    first_name: 'Nome', last_name: 'Prova', email: student.email, phone: '', id: '999', role: 'admin',
  } });
  assert.equal(result.location, '/area/profilo');
  const updates = h.queries.filter(({ sql }) => sql.startsWith('UPDATE'));
  assert.equal(updates.length, 1);
  assert.equal(updates[0].params.at(-1), student.id);
  assert.doesNotMatch(updates[0].sql, /SET role|password_hash/);
  const invalid = await h.request('/area/profilo', { method: 'POST', body: {
    first_name: '', last_name: '', email: student.email,
  } });
  assert.equal(invalid.status, 422);
  assert.match(invalid.html, /Inserisci il nome/);
  assert.match(invalid.html, /Navigazione area allieve/);
});

test('La registrazione apre la dashboard senza creare acquisti o abilitazioni ai corsi', async () => {
  const h = harness();
  const registration = await h.request('/registrati', { user: null, method: 'POST', body: {
    first_name: 'Allieva', last_name: 'Prova', email: student.email,
    password: 'Password-fittizia-123', privacy: '1', role: 'admin',
  } });
  assert.equal(registration.location, '/area');
  const insert = h.queries.find(({ sql }) => sql.startsWith('INSERT INTO users'));
  assert.match(insert.sql, /'student'/);
  assert.ok(h.queries.some(({ sql }) => sql.startsWith('INSERT INTO sessions')));
  assert.ok(!h.queries.some(({ sql }) => /INSERT INTO (enrollments|orders|payments)/.test(sql)));
  const dashboard = await h.request('/area');
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.html, /Qui troverai le tue lezioni/);
});
