// Regali: corso in regalo e gift card (pagamento simulato e bonifico), email alla destinataria,
// consegna programmata, riscatto sull'account, uso della gift card al checkout, prezzi riservati.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, ADMIN, fakeSmtp, createStudent, courseIdBySlug, VALID_FORM } from './helpers.js';
import { normalizeCode, generateCode, sendDueGifts } from '../src/services/gifts.js';
import { templates, TEMPLATE_KEYS, SAMPLE_DATA } from '../src/services/email.js';
import { buildMessage } from '../src/services/mailer.js';
import { getSettings } from '../src/services/settings.js';

const SLUG = 'corso-base-laminazione-ciglia';
let ctx; let smtp; let admin; let courseId;

before(async () => {
  smtp = await fakeSmtp();
  ctx = await setup({ env: { PAYMENTS_SIMULATION: '1', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_FROM: 'academy@example.test', SMTP_ALLOW_INSECURE: '1', EMAIL_SENDING_ENABLED: '1', PUBLIC_BASE_URL: 'https://academy.example.test' } });
  courseId = await courseIdBySlug(ctx.db, SLUG);
  await ctx.db.query(`UPDATE courses SET sale_mode = 'online', list_price_cents = 40000, offer_price_cents = 35000, sales_open = true WHERE id = $1`, [courseId]);
  await ctx.db.query(`UPDATE settings SET value = value || '{"email":"mariangela@example.test"}' WHERE key = 'academy'`);
  (await import('../src/services/settings.js')).invalidateSettings();
  admin = new Client(ctx.base); await admin.loginAdmin(ADMIN.password);
});
after(async () => { await ctx.close(); await smtp.close(); });

const GIFT = {
  buyer_first_name: 'Elena', buyer_last_name: 'Rossi', buyer_email: 'elena.regalo@example.test', buyer_phone: '333 9998887',
  recipient_first_name: 'Sara', recipient_last_name: 'Bianchi', recipient_email: 'sara.regalo@example.test', recipient_email2: 'sara.regalo@example.test',
  message: 'Buon compleanno!', privacy: '1',
};

async function createGift(data) {
  const c = new Client(ctx.base);
  const r = await c.post('/regala', { ...GIFT, ...data });
  assert.equal(r.status, 303, r.text.slice(0, 300));
  const token = /^\/regalo\/([\w-]+)$/.exec(r.location)[1];
  return { c, token };
}
async function paySimulated(c, token) {
  assert.match((await c.post(`/regalo/${token}/paga`, { provider: 'simulazione', terms: '1' })).location, /\/simulazione$/);
  return c.post(`/regalo/${token}/simulazione`, { esito: 'ok' });
}
const giftRow = async (token) => (await ctx.db.query('SELECT * FROM gifts WHERE checkout_token = $1', [token])).rows[0];

test('codici: formato leggibile, normalizzazione tollerante', () => {
  const c = generateCode();
  assert.match(c, /^MB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeCode(c.toLowerCase().replace(/-/g, ' ')), c);
  assert.equal(normalizeCode('XX-1234'), null);
});

test('pagina Regala: corsi senza prezzi, gift card, validazione email della destinataria', async () => {
  const c = new Client(ctx.base);
  const page = await c.get('/regala');
  assert.equal(page.status, 200);
  assert.match(page.text, /Laminazione ciglia Base/);
  assert.match(page.text, /Gift card/);
  assert.doesNotMatch(page.text, /350,00|400,00/, 'nessun prezzo prima dei dati');
  const bad = await c.post('/regala', { ...GIFT, choice: `course:${courseId}`, recipient_email2: 'altra@example.test' });
  assert.equal(bad.status, 422); assert.match(bad.text, /non coincidono/);
  const noMail = await c.post('/regala', { ...GIFT, choice: 'card', amount: '100', recipient_email: '', recipient_email2: '' });
  assert.equal(noMail.status, 422); assert.match(noMail.text, /indispensabile/);
  const tooMuch = await c.post('/regala', { ...GIFT, choice: 'card', amount: 'altro', amount_custom: '5000' });
  assert.equal(tooMuch.status, 422); assert.match(tooMuch.text, /compreso tra/);
  assert.match((await c.get(`/corsi/${SLUG}`)).text, /Regala questo corso/);
});

test('corso in regalo: riepilogo con prezzo, pagamento simulato, email, riscatto sull’account', async () => {
  const { c, token } = await createGift({ choice: `course:${courseId}` });
  const sum = await c.get(`/regalo/${token}`);
  assert.match(sum.text, /350,00/, 'prezzo in offerta mostrato dopo i dati');
  assert.equal((await ctx.db.query(`SELECT count(*)::int AS n FROM contacts WHERE email = 'elena.regalo@example.test'`)).rows[0].n, 1, 'chi regala entra nel CRM');
  const g0 = await giftRow(token);
  assert.equal(g0.status, 'pending'); assert.equal(g0.amount_cents, 35000);
  assert.equal((await c.get(`/riscatta?codice=${g0.code}`)).status, 404, 'codice non utilizzabile prima del pagamento');

  await paySimulated(c, token);
  const g = await giftRow(token);
  assert.equal(g.status, 'active'); assert.ok(g.sent_at); assert.ok(g.expires_at);
  const mail = smtp.messages.find((m) => m.to === 'sara.regalo@example.test');
  assert.equal(mail.subject, 'Elena ti ha fatto un regalo');
  assert.match(mail.text, new RegExp(g.code)); assert.match(mail.html, /Riscatta il tuo corso/); assert.match(mail.html, /Buon compleanno!/);
  assert.match(mail.text, /academy\.example\.test\/riscatta\?codice=/);
  assert.ok(smtp.messages.find((m) => m.to === 'elena.regalo@example.test' && /regalo è pronto/.test(m.subject)), 'conferma a chi regala');
  assert.ok(smtp.messages.find((m) => m.to === 'mariangela@example.test' && /regalo acquistato/.test(m.subject)), 'avviso a Mariangela');
  const log = (await ctx.db.query(`SELECT body FROM email_outbox WHERE to_email = 'sara.regalo@example.test'`)).rows[0].body;
  assert.doesNotMatch(log, new RegExp(g.code), 'il codice non resta nel registro');

  // riscatto: senza account rimanda a registrazione/accesso, poi attiva il corso
  const anon = new Client(ctx.base);
  const info = await anon.get(`/riscatta?codice=${g.code.toLowerCase()}`);
  assert.match(info.text, /Crea il tuo account/);
  const reg = await anon.post('/registrati', { first_name: 'Sara', last_name: 'Bianchi', email: 'sara.regalo@example.test', password: 'password-sara-1', privacy: '1', next: `/riscatta?codice=${g.code}` });
  assert.equal(reg.location, `/riscatta?codice=${g.code}`);
  const red = await anon.post('/riscatta', { codice: g.code });
  assert.equal(red.location, '/area');
  const enr = (await ctx.db.query(`SELECT e.source FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.email = 'sara.regalo@example.test' AND e.course_id = $1`, [courseId])).rows;
  assert.equal(enr.length, 1); assert.equal(enr[0].source, 'gift');
  assert.equal((await giftRow(token)).status, 'used');
  assert.ok(smtp.messages.find((m) => m.to === 'elena.regalo@example.test' && /riscattato/.test(m.subject)));
  const again = await anon.post('/riscatta', { codice: g.code });
  assert.match(again.text, /già stato riscattato/);
});

test('gift card: uso parziale al checkout, poi pagamento interamente con il credito residuo', async () => {
  const { c, token } = await createGift({ choice: 'card', amount: 'altro', amount_custom: '500', recipient_email: 'luisa@example.test', recipient_email2: 'luisa@example.test' });
  await paySimulated(c, token);
  const g = await giftRow(token);
  assert.equal(g.balance_cents, 50000);

  const st = await createStudent(ctx.db, 'luisa@example.test');
  const s = new Client(ctx.base);
  await s.post(`/corsi/${SLUG}/prezzo`, { ...VALID_FORM, email: 'luisa@example.test', phone: '3331112223' });
  await s.login(st.email, st.password);
  assert.match((await s.get(`/acquista/${SLUG}`)).text, /Gift card/);
  const bad = await s.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1', gift_code: 'MB-AAAA-AAAA' });
  assert.equal(bad.location, `/acquista/${SLUG}`);
  const r = await s.post(`/acquista/${SLUG}`, { provider: 'simulazione', terms: '1', gift_code: g.code });
  assert.equal(r.status, 200); assert.match(r.text, /Pagato con la gift card/); assert.match(r.text, /150,00/);
  const o = (await ctx.db.query(`SELECT o.status, o.access_granted_at FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = 'luisa@example.test'`)).rows[0];
  assert.equal(o.status, 'paid'); assert.ok(o.access_granted_at);
  const g2 = await giftRow(token);
  assert.equal(g2.balance_cents, 15000); assert.equal(g2.status, 'active');

  // secondo corso più caro del credito: la gift card copre una parte, il resto si paga
  const other = await courseIdBySlug(ctx.db, 'corso-laminazione-avanzato');
  await ctx.db.query(`UPDATE courses SET sale_mode = 'online', list_price_cents = 30000, sales_open = true WHERE id = $1`, [other]);
  await s.post('/corsi/corso-laminazione-avanzato/prezzo', { ...VALID_FORM, email: 'luisa@example.test', phone: '3331112223' });
  const r2 = await s.post('/acquista/corso-laminazione-avanzato', { provider: 'simulazione', terms: '1', gift_code: g.code });
  assert.match(r2.location, /\/simulazione$/);
  const o2 = (await ctx.db.query(`SELECT o.id, o.agreed_price_cents, (SELECT sum(amount_cents) FROM payments p WHERE p.order_id = o.id)::int AS received FROM orders o WHERE o.course_id = $1 AND o.user_id = $2`, [other, st.id])).rows[0];
  assert.equal(o2.received, 15000);
  assert.equal((await giftRow(token)).status, 'used');
  const sim = await s.get(r2.location);
  assert.match(sim.text, /150,00/, 'resta da pagare solo il residuo');
});

test('consegna programmata e bonifico registrato dal gestionale', async () => {
  const future = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const { c, token } = await createGift({ choice: 'card', amount: '100', deliver_on: future, recipient_email: 'futura@example.test', recipient_email2: 'futura@example.test' });
  await ctx.db.query(`UPDATE settings SET value = '{"stripe":false,"paypal":false,"bank":true}' WHERE key = 'payment_methods'`);
  await ctx.db.query(`INSERT INTO settings(key, value) VALUES ('bank', '{"holder":"Academy","iban":"IT60X0542811101000000123456"}') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  (await import('../src/services/settings.js')).invalidateSettings();
  assert.match((await c.post(`/regalo/${token}/paga`, { provider: 'bonifico', terms: '1' })).location, /\/bonifico$/);
  assert.ok(smtp.messages.find((m) => m.to === 'elena.regalo@example.test' && m.subject === 'Istruzioni per il bonifico' && /IT60X0542811101000000123456/.test(m.text)));
  const g = await giftRow(token);
  assert.equal(g.status, 'pending');
  assert.match((await admin.get(`/admin/regali/${g.id}`)).text, /Registra pagamento ricevuto/);
  await admin.post(`/admin/regali/${g.id}/pagato`, {});
  const g2 = await giftRow(token);
  assert.equal(g2.status, 'active'); assert.equal(g2.sent_at, null, 'non ancora consegnato: data futura');
  assert.ok(!smtp.messages.find((m) => m.to === 'futura@example.test'));
  await ctx.db.query('UPDATE gifts SET deliver_on = current_date - 1 WHERE id = $1', [g.id]);
  await sendDueGifts(ctx.db, ctx.config, await getSettings(ctx.db));
  assert.ok(smtp.messages.find((m) => m.to === 'futura@example.test'), 'consegnato alla data');
  assert.match((await admin.get('/admin/regali')).text, /futura@example\.test/);
  await ctx.db.query(`UPDATE settings SET value = '{"stripe":true,"paypal":true,"bank":false}' WHERE key = 'payment_methods'`);
  (await import('../src/services/settings.js')).invalidateSettings();
});

test('email: tutti i modelli hanno HTML curato e testo, il messaggio è multipart con logo', async () => {
  const s = await getSettings(ctx.db);
  for (const k of TEMPLATE_KEYS) {
    const t = templates[k](s, SAMPLE_DATA[k]);
    assert.ok(t.subject && t.body.length > 20, k);
    assert.match(t.html, /^<!doctype html>/, k); assert.match(t.html, /cid:logo/, k);
    assert.doesNotMatch(t.html, /undefined|\[object Object\]/, k);
  }
  const x = templates.giftReceived(s, { ...SAMPLE_DATA.giftReceived, message: '<script>alert(1)</script>' });
  assert.doesNotMatch(x.html, /<script>alert/); assert.match(x.html, /&lt;script&gt;/);
  const msg = buildMessage({ from: 'a@example.test', to: 'b@example.test', subject: 'Prova', text: 'ciao', html: '<p><img src="cid:logo"></p>' });
  assert.match(msg, /multipart\/related/); assert.match(msg, /multipart\/alternative/); assert.match(msg, /Content-ID: <logo>/);
  assert.equal((await admin.get('/admin/email/modelli/giftReceived')).status, 200);
  assert.match((await admin.get('/admin/email/modelli')).text, /Regalo: email alla destinataria/);
});

test('corso senza prezzo: richiesta di regalo, Mariangela fissa il prezzo, link di pagamento, regalo consegnato', async () => {
  const other = await courseIdBySlug(ctx.db, 'corso-laminazione-sopracciglia-tinta-grafica');
  await ctx.db.query(`UPDATE courses SET list_price_cents = NULL, offer_price_cents = NULL WHERE id = $1`, [other]);
  const c0 = new Client(ctx.base);
  assert.match((await c0.get('/regala')).text, /su richiesta/);
  const { c, token } = await createGift({ choice: `course:${other}`, buyer_email: 'richiesta@example.test', recipient_email: 'dest-rich@example.test', recipient_email2: 'dest-rich@example.test' });
  const g = await giftRow(token);
  assert.equal(g.amount_cents, null); assert.equal(g.status, 'pending');
  const sum = await c.get(`/regalo/${token}`);
  assert.match(sum.text, /Prezzo su richiesta/); assert.doesNotMatch(sum.text, /Paga e prepara il regalo/);
  assert.equal((await c.post(`/regalo/${token}/paga`, { provider: 'simulazione', terms: '1' })).location, `/regalo/${token}`, 'niente pagamento senza prezzo');
  assert.ok(smtp.messages.find((m) => m.to === 'richiesta@example.test' && /richiesta di regalo/.test(m.subject)));
  assert.ok(smtp.messages.find((m) => m.to === 'mariangela@example.test' && /prezzo da definire/.test(m.subject)));
  assert.match((await admin.get(`/admin/regali/${g.id}`)).text, /Fissa il prezzo/);
  await admin.post(`/admin/regali/${g.id}/prezzo`, { price: '280' });
  const link = smtp.messages.find((m) => m.to === 'richiesta@example.test' && /completa il pagamento/.test(m.subject));
  assert.ok(link); assert.match(link.text, /280,00/); assert.match(link.text, new RegExp(`/regalo/${token}`));
  await paySimulated(c, token);
  assert.equal((await giftRow(token)).status, 'active');
  assert.ok(smtp.messages.find((m) => m.to === 'dest-rich@example.test'), 'regalo consegnato');
});
