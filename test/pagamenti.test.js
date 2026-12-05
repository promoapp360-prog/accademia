// Acquisto online: simulatore, Stripe e PayPal (server finti locali, nessuna chiamata esterna),
// attivazione automatica del corso, idempotenza, firma webhook, isolamento tra allieve.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { setup, Client, ADMIN, createStudent, courseIdBySlug, VALID_FORM } from './helpers.js';
import { loadConfig } from '../src/config.js';
import { stripeVerifySignature } from '../src/services/payments.js';

const SLUG = 'corso-base-laminazione-ciglia';
let ctx; let fake; let courseId; const calls = { stripe: {}, paypal: {} };

function startFake() {
  const srv = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/v1/checkout/sessions' && req.method === 'POST') {
      const p = new URLSearchParams(body);
      calls.stripe = { amount: +p.get('line_items[0][price_data][unit_amount]'), order: p.get('metadata[order_id]'), auth: req.headers.authorization };
      return send(200, { id: 'cs_test_abc123', url: 'https://checkout.stripe.com/c/pay/cs_test_abc123' });
    }
    if (req.url === '/v1/checkout/sessions/cs_test_abc123') return send(200, { id: 'cs_test_abc123', status: 'complete', payment_status: calls.stripe.unpaid ? 'unpaid' : 'paid', currency: 'eur', amount_total: calls.stripe.amount, metadata: { order_id: calls.stripe.order }, payment_intent: 'pi_test_1' });
    if (req.url === '/v1/oauth2/token') return send(200, { access_token: 'tok' });
    if (req.url === '/v2/checkout/orders' && req.method === 'POST') {
      const b = JSON.parse(body); calls.paypal = { value: b.purchase_units[0].amount.value, custom: b.purchase_units[0].custom_id };
      return send(201, { id: 'PPORDER123', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=PPORDER123' }] });
    }
    if (req.url === '/v2/checkout/orders/PPORDER123/capture') {
      return send(201, { id: 'PPORDER123', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAPTURE1', status: 'COMPLETED', custom_id: calls.paypal.custom, amount: { currency_code: 'EUR', value: calls.paypal.value } }] } }] });
    }
    send(404, { error: 'non trovato' });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

before(async () => {
  fake = await startFake();
  const api = `http://127.0.0.1:${fake.address().port}`;
  ctx = await setup({ env: { PAYMENTS_ENABLED: '1', PAYMENTS_SIMULATION: '1', STRIPE_SECRET_KEY: 'sk_test_finta', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_API_BASE: api,
    PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'sec', PAYPAL_API_BASE: api } });
  courseId = await courseIdBySlug(ctx.db, SLUG);
  await ctx.db.query(`UPDATE courses SET sale_mode = 'online', list_price_cents = 40000, offer_price_cents = 35000 WHERE id = $1`, [courseId]);
});
after(async () => { await ctx.close(); await new Promise((r) => fake.close(r)); });

async function buyer(email) {
  const st = await createStudent(ctx.db, email);
  const c = new Client(ctx.base);
  await c.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email, phone: '33' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') });
  await c.login(email, st.password);
  return { c, st };
}

test('il simulatore non è mai attivo in produzione', () => {
  assert.equal(loadConfig({ NODE_ENV: 'production', PAYMENTS_SIMULATION: '1' }).payments.simulation, false);
  assert.equal(loadConfig({ STRIPE_SECRET_KEY: 'sk_live_x' }).payments.stripe, null, 'senza PAYMENTS_ENABLED=1 nessun pagamento reale');
});

test('serve login e prezzo sbloccato per acquistare', async () => {
  const anon = new Client(ctx.base);
  assert.match((await anon.get(`/acquista/${SLUG}`)).headers.get('location'), /^\/accedi\?next=/);
  const st = await createStudent(ctx.db, 'senza-sblocco@example.test');
  const c = new Client(ctx.base); await c.login(st.email, st.password);
  assert.equal((await c.get(`/acquista/${SLUG}`)).headers.get('location'), `/corsi/${SLUG}/prezzo`);
  await ctx.db.query(`UPDATE courses SET sale_mode = 'contact' WHERE id = $1`, [courseId]);
  assert.equal((await c.get(`/acquista/${SLUG}`)).status, 404, 'solo corsi in modalità acquisto online');
  await ctx.db.query(`UPDATE courses SET sale_mode = 'online' WHERE id = $1`, [courseId]);
});

test('simulazione: pagamento riuscito → ordine pagato, corso attivo, incassi reali invariati', async () => {
  const { c, st } = await buyer('sim@example.test');
  assert.match((await c.get(`/corsi/${SLUG}/prezzo`)).text, /Acquista ora/);
  const r = await c.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1' });
  assert.match(r.location, /^\/paga\/[\w-]+\/simulazione$/);
  const token = r.location.split('/')[2];
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 403, 'prima del pagamento nessun accesso');
  const ko = await c.post(`/paga/${token}/simulazione`, { esito: 'ko' });
  assert.equal(ko.status, 402);
  const ok = await c.post(`/paga/${token}/simulazione`, { esito: 'ok' });
  assert.equal(ok.status, 200); assert.match(ok.text, /SIMULAZIONE/);
  const o = (await ctx.db.query('SELECT status, simulated, agreed_price_cents, access_granted_at FROM orders WHERE user_id = $1', [st.id])).rows[0];
  assert.equal(o.status, 'paid'); assert.equal(o.simulated, true); assert.equal(o.agreed_price_cents, 35000, 'prezzo in offerta calcolato dal server');
  assert.ok(o.access_granted_at);
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 200);
  const admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  const dash = await admin.get('/admin');
  assert.match(dash.text, /Simulatore di pagamento attivo/);
  assert.match(dash.text, /tile-n">0,00\s€<\/span><span>Incassi del mese/, 'le simulazioni non contano negli incassi');
  assert.doesNotMatch((await admin.get('/admin/vendite')).text, /SIMULATO/, 'nascosti per default');
  assert.match((await admin.get('/admin/vendite?simulati=1')).text, /SIMULATO/);
  // già iscritta: non si ricompra
  assert.equal((await c.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1' })).location, '/area');
});

test('codice sconto al checkout e link di pagamento non utilizzabile da un\'altra allieva', async () => {
  await ctx.db.query(`INSERT INTO discount_codes(code, kind, value) VALUES ('PROVA20','percent',20)`);
  const { c, st } = await buyer('sconto@example.test');
  const r = await c.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1', discount_code: 'prova20' });
  const token = r.location.split('/')[2];
  assert.equal((await ctx.db.query('SELECT agreed_price_cents FROM orders WHERE user_id = $1', [st.id])).rows[0].agreed_price_cents, 28000);
  const other = await buyer('altra@example.test');
  assert.equal((await other.c.get(`/paga/${token}`)).status, 403);
  assert.equal((await other.c.post(`/paga/${token}/simulazione`, { esito: 'ok' })).status, 403);
  // riprovare non crea un secondo ordine né consuma di nuovo il codice
  await c.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1', discount_code: 'PROVA20' });
  assert.equal((await ctx.db.query('SELECT count(*)::int n FROM orders WHERE user_id = $1', [st.id])).rows[0].n, 1);
  assert.equal((await ctx.db.query(`SELECT uses FROM discount_codes WHERE code = 'PROVA20'`)).rows[0].uses, 1);
});

test('Stripe (test): sessione con importo del server, conferma verificata, webhook firmato e idempotente', async () => {
  const { c, st } = await buyer('stripe@example.test');
  const r = await c.post(`/acquista/${SLUG}`, { provider: 'stripe', terms: '1' });
  assert.equal(r.location, 'https://checkout.stripe.com/c/pay/cs_test_abc123');
  assert.equal(calls.stripe.amount, 35000); assert.equal(calls.stripe.auth, 'Bearer sk_test_finta');
  const order = (await ctx.db.query('SELECT id, checkout_token FROM orders WHERE user_id = $1', [st.id])).rows[0];
  // ritorno con session_id manomesso: rifiutato
  assert.equal((await c.get(`/paga/${order.checkout_token}/esito?p=stripe&session_id=cs_test_altro`)).status, 402);
  calls.stripe.unpaid = true;
  assert.equal((await c.get(`/paga/${order.checkout_token}/esito?p=stripe&session_id=cs_test_abc123`)).status, 402, 'non ancora pagato');
  calls.stripe.unpaid = false;
  // webhook con firma valida
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_abc123', status: 'complete', payment_status: 'paid', currency: 'eur', amount_total: 35000, metadata: { order_id: String(order.id) }, payment_intent: 'pi_test_1' } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${payload}`).digest('hex');
  const bad = await fetch(ctx.base + '/pagamenti/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': `t=${t},v1=${'0'.repeat(64)}`, 'content-type': 'application/json' } });
  assert.equal(bad.status, 400);
  const good = await fetch(ctx.base + '/pagamenti/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' } });
  assert.equal(good.status, 200);
  // ritorno dell'allieva dopo il webhook: nessun doppio pagamento
  assert.equal((await c.get(`/paga/${order.checkout_token}/esito?p=stripe&session_id=cs_test_abc123`)).status, 200);
  const pays = (await ctx.db.query('SELECT count(*)::int n FROM payments WHERE order_id = $1', [order.id])).rows[0].n;
  assert.equal(pays, 1);
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 200);
  assert.equal(stripeVerifySignature('whsec_test', payload, `t=${t - 1000},v1=${sig}`), false, 'firma scaduta');
});

test('PayPal (sandbox): cattura verificata e corso attivato', async () => {
  const { c, st } = await buyer('paypal@example.test');
  const r = await c.post(`/acquista/${SLUG}`, { provider: 'paypal', terms: '1' });
  assert.match(r.location, /sandbox\.paypal\.com\/checkoutnow\?token=PPORDER123/);
  assert.equal(calls.paypal.value, '350.00');
  const order = (await ctx.db.query('SELECT id, checkout_token FROM orders WHERE user_id = $1', [st.id])).rows[0];
  assert.equal((await c.get(`/paga/${order.checkout_token}/esito?p=paypal&token=ALTRO999`)).status, 402);
  const ok = await c.get(`/paga/${order.checkout_token}/esito?p=paypal&token=PPORDER123`);
  assert.equal(ok.status, 200);
  assert.equal((await ctx.db.query('SELECT status FROM orders WHERE id = $1', [order.id])).rows[0].status, 'paid');
  assert.equal((await c.get(`/area/corsi/${courseId}`)).status, 200);
});

test('link di pagamento generato dal gestionale per un\'offerta individuale', async () => {
  const st = await createStudent(ctx.db, 'offerta@example.test');
  const contact = (await ctx.db.query(`INSERT INTO contacts(first_name, email, user_id) VALUES ('Offerta','offerta@example.test',$1) RETURNING id`, [st.id])).rows[0].id;
  const admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
  const o = await admin.post('/admin/vendite/nuovo', { contact_id: String(contact), course_id: String(courseId), agreed_price: '300,00', method: 'link' });
  const id = o.location.split('/').pop();
  await admin.post(`/admin/vendite/${id}/link-sito`);
  const link = /\/paga\/([\w-]+)/.exec((await admin.get(`/admin/vendite/${id}`)).text)[1];
  const c = new Client(ctx.base); await c.login(st.email, st.password);
  const page = await c.get(`/paga/${link}`);
  assert.match(page.text, /300,00/);
  const start = await c.post(`/paga/${link}/avvia`, { provider: 'simulazione', terms: '1' });
  assert.match(start.location, /simulazione$/);
  await c.post(`/paga/${link}/simulazione`, { esito: 'ok' });
  assert.equal((await ctx.db.query('SELECT status FROM orders WHERE id = $1', [id])).rows[0].status, 'paid');
});
