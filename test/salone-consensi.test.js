import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableProviders } from '../src/services/payments.js';
import { confirmSalonPayment } from '../src/services/orders.js';
import { digitalGateState, acceptDigitalStart, confirmationText, snapshotHash } from '../src/services/course-contracts.js';
import { legalDocuments, BUSINESS, COMPANY_INFO, DIGITAL_CONSENTS } from '../src/services/legal-documents.js';
import { hasGoogleConsent, hasMetaConsent, hasInternalStatsConsent, hasExternalTrackingConsent } from '../src/services/tracking-consent.js';
import { digitalConsent } from '../src/views/digital-consent.js';
import { videoBlock } from '../src/views/html.js';

test('Il salone non richiede Stripe; si può disabilitare e non compare nel flusso regali', () => {
  assert.deepEqual(availableProviders({}), ['salone']);
  assert.deepEqual(availableProviders({}, { payment_methods: { salon: false } }), []);
  assert.deepEqual(availableProviders({}, {}, { salon: false }), []);
  assert.deepEqual(availableProviders({ payments: { stripe: {}, paypal: {} } }), ['salone', 'stripe', 'paypal']);
});

test('Conferma salone rifiuta ordini annullati, rimborsati, simulati, senza account o di altri metodi', async () => {
  for (const patch of [{ status: 'cancelled' }, { status: 'refunded' }, { simulated: true }, { user_id: null }, { method: 'stripe', provider: 'stripe' }]) {
    let writes = 0;
    const c = { async query(sql) {
      if (sql.startsWith('SELECT * FROM orders')) return { rows: [{ id: 1, status: 'pending', user_id: 7, provider: 'salone', method: 'salone', ...patch }] };
      writes++; throw new Error('Non deve registrare incassi');
    } };
    await assert.rejects(() => confirmSalonPayment({ tx: fn => fn(c) }, 1, 2), e => e.status === 400);
    assert.equal(writes, 0);
  }
});

test('Una conferma di saldo già pagato non registra un nuovo movimento', async () => {
  const c = { async query(sql) {
    assert.match(sql, /FOR UPDATE/);
    return { rows: [{ id: 1, status: 'paid', user_id: 7, provider: 'salone', method: 'salone' }] };
  } };
  assert.equal((await confirmSalonPayment({ tx: fn => fn(c) }, 1, 2)).duplicate, true);
});

test('Con un acconto viene registrato solo il saldo residuo e poi attivato un solo accesso', async () => {
  const amounts = []; let grants = 0;
  const order = { id: 1, status: 'partial', user_id: 7, course_id: 4, provider: 'salone', method: 'salone', agreed_price_cents: 5000 };
  const c = { async query(sql, values) {
    if (sql.startsWith('SELECT * FROM orders')) return { rows: [order] };
    if (sql.startsWith('SELECT COALESCE(sum')) return { rows: [{ net: 2000 }] };
    if (sql.startsWith('SELECT o.*, co.slug, co.access_days')) return { rows: [{ ...order, slug: 'corso-test', access_days: 30 }] };
    if (sql.startsWith('INSERT INTO payments')) { amounts.push(values[1]); return { rowCount: 1, rows: [] }; }
    if (sql.startsWith('SELECT o.agreed_price_cents')) return { rows: [{ ...order, paid: 5000, refunded: 0 }] };
    if (sql.startsWith('INSERT INTO enrollments')) { grants++; return { rows: [{ id: 1 }] }; }
    if (sql.startsWith('UPDATE orders')) return { rowCount: 1, rows: [] };
    throw new Error('Query inattesa: ' + sql);
  } };
  const result = await confirmSalonPayment({ tx: fn => fn(c) }, 1, 2);
  assert.deepEqual(amounts, [3000]);
  assert.equal(result.status, 'paid');
  assert.equal(grants, 1);
});

test('Il controllo dell’avvio include pacchetti, proprietario, saldo e iscrizioni attive', async () => {
  const db = { async query(sql, values) {
    assert.deepEqual(values, [7, 4]);
    for (const required of [/o\.user_id = \$1/, /o\.status = 'paid'/, /e\.revoked_at IS NULL/, /e\.starts_at <= now/, /e\.expires_at > now/, /SELECT bundle_id FROM bundle_items/]) assert.match(sql, required);
    return { rows: [{ order_id: 1, within_withdrawal: true, started_at: null }] };
  } };
  assert.equal((await digitalGateState(db, 7, 4)).order_id, 1);
  for (const row of [undefined, { within_withdrawal: false }, { within_withdrawal: true, started_at: new Date() }]) {
    assert.equal(await digitalGateState({ query: async () => ({ rows: row ? [row] : [] }) }, 7, 4), null);
  }
});

test('Il consenso conserva una copia, hash e due dichiarazioni, senza dichiarare già iniziata la visione', async () => {
  let stored;
  const db = { async query(sql, p) {
    if (sql.startsWith('INSERT')) {
      assert.match(sql, /ON CONFLICT \(order_id\) DO NOTHING/);
      assert.doesNotMatch(sql, /started_at/);
      stored = { snapshot: p[2], snapshot_hash: p[3] };
    }
    return { rows: stored ? [stored] : [] };
  } };
  const receipt = await acceptDigitalStart(db, { state: { order_id: 2, title: 'Corso', contract: { condizioni: 'Versione accettata' } },
    user: { id: 7, first_name: 'Test', email: 'test@example.test' }, settings: {} });
  assert.equal(receipt.snapshot_hash.length, 64);
  assert.deepEqual(receipt.snapshot.dichiarazioni_accettate, DIGITAL_CONSENTS);
  assert.match(confirmationText(receipt.snapshot), /Versione accettata/);
  assert.equal(snapshotHash({ a: 1, b: { c: 2, d: 3 } }), snapshotHash({ b: { d: 3, c: 2 }, a: 1 }));
});

test('Le due caselle non sono preselezionate; download e avvio sono azioni distinte', () => {
  const page = String(digitalConsent({ csrf: 'test' }, 4, { withdrawal_until: new Date() }, '/area/lezioni/1'));
  assert.equal((page.match(/type="checkbox"/g) || []).length, 2);
  assert.doesNotMatch(page, /checked/);
  assert.match(page, /\/area\/corsi\/4\/consenso/);
  assert.match(page, /\/area\/corsi\/4\/avvia/);
  assert.doesNotMatch(page, /youtube|<iframe/);
});

test('Le informative includono venditore, recapito, diritti e la distinzione fra digitale e servizi', () => {
  const docs = legalDocuments({ academy: {} });
  for (const text of Object.values(docs)) {
    assert.ok(text.includes(COMPANY_INFO));
    assert.ok(text.includes(BUSINESS.email));
  }
  assert.match(docs.privacy_html, /artt\. 15–22/);
  assert.match(docs.terms_html, /59, comma 1, lettera o/);
  assert.match(docs.terms_html, /non esclude i rimedi/);
  assert.match(docs.terms_html, /non elimina automaticamente il recesso/);
  assert.match(docs.cookie_html, /186 giorni/);
  assert.match(docs.cookie_html, /mb_stats, mb_google, mb_meta e mb_media/);
  assert.match(docs.cookie_html, /pulsante di chiusura del banner/);
});

test('Il consenso ai cookie facoltativi è spento di default e separato per categoria', () => {
  const settings = { tracking: { google_tag_id: 'G-TEST1234', meta_pixel_id: '1234567890' } };
  const empty = { settings, cookies: {} };
  assert.equal(hasInternalStatsConsent(empty), false);
  assert.equal(hasGoogleConsent(empty), false);
  assert.equal(hasMetaConsent(empty), false);
  assert.equal(hasExternalTrackingConsent(empty), false);

  const onlyGoogle = { settings, cookies: { mb_consent: 'custom', mb_google: 'yes', mb_meta: 'no', mb_stats: 'no' } };
  assert.equal(hasGoogleConsent(onlyGoogle), true);
  assert.equal(hasMetaConsent(onlyGoogle), false);
  assert.equal(hasInternalStatsConsent(onlyGoogle), false);
  assert.equal(hasExternalTrackingConsent(onlyGoogle), true);

  const onlyStats = { settings, cookies: { mb_consent: 'custom', mb_stats: 'yes', mb_google: 'no', mb_meta: 'no' } };
  assert.equal(hasInternalStatsConsent(onlyStats), true);
  assert.equal(hasExternalTrackingConsent(onlyStats), false);

  const legacyAll = { settings, cookies: { mb_consent: 'all' } };
  assert.equal(hasInternalStatsConsent(legacyAll), true);
  assert.equal(hasGoogleConsent(legacyAll), true);
  assert.equal(hasMetaConsent(legacyAll), true);

  const unconfigured = { settings: { tracking: {} }, cookies: { mb_consent: 'all', mb_google: 'yes', mb_meta: 'yes' } };
  assert.equal(hasGoogleConsent(unconfigured), false);
  assert.equal(hasMetaConsent(unconfigured), false);
  assert.equal(hasExternalTrackingConsent(unconfigured), false);
});

test('Il lettore non effettua richieste esterne prima della scelta e rimuove autoplay dall’URL', () => {
  const block = String(videoBlock('https://youtu.be/Abcdefgh123?autoplay=1', '<Titolo>'));
  assert.match(block, /data-video-src="https:\/\/www.youtube-nocookie.com\/embed\/Abcdefgh123"/);
  assert.doesNotMatch(block, /<iframe|<img|autoplay/);
  assert.match(block, /&lt;Titolo&gt;/);
  assert.match(block, /Carica video YouTube/);
});
