// Regali: corso in regalo o gift card a importo.
// - L'importo è sempre calcolato dal server (prezzo del corso o importo scelto entro i limiti).
// - Il regalo si attiva solo con pagamento verificato (Stripe/PayPal/simulatore) o registrato dall'Academy (bonifico).
// - La destinataria riceve un codice: il corso si attiva sul suo account, la gift card si scala dagli acquisti.
import crypto from 'node:crypto';
import { priceInfo } from './contacts.js';
import { grantAccess } from './access.js';
import { recordPaymentTx } from './orders.js';
import { sendTemplate, notifyAdmin } from './email.js';
import { euro, dateIt } from '../views/html.js';

export class GiftError extends Error {}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // senza caratteri ambigui (0/O, 1/I)
export function generateCode() {
  const pick = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `MB-${pick(4)}-${pick(4)}`;
}

// Accetta il codice con o senza trattini/spazi, in minuscolo o maiuscolo
export function normalizeCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^MB[A-Z0-9]{8}$/.test(s)) return null;
  return `MB-${s.slice(2, 6)}-${s.slice(6, 10)}`;
}

export function giftSettings(settings) {
  const g = settings.gifts || {};
  const amounts = (Array.isArray(g.amounts) ? g.amounts : []).map(Number).filter((n) => Number.isFinite(n) && n > 0).slice(0, 8);
  return {
    enabled: g.enabled !== false,
    amounts: amounts.length ? amounts : [50, 100, 150, 250],
    min: Math.max(1, Number(g.min_euro) || 25),
    max: Math.max(Number(g.min_euro) || 25, Number(g.max_euro) || 1000),
    validityDays: Math.max(0, Number(g.validity_days) || 0),
  };
}

// Corsi regalabili: tutti i corsi pubblicati. Con vendite aperte e prezzo definito si paga subito;
// gli altri sono "prezzo su richiesta" (price = null). Il prezzo NON va mostrato prima dell'invio dei dati.
export async function giftableCourses(db) {
  const rows = (await db.query(`SELECT id, slug, title, subtitle, cover_file_id, is_bundle, sales_open, list_price_cents, offer_price_cents, offer_ends_at
    FROM courses WHERE status = 'published' ORDER BY position, id`)).rows;
  return rows.map((c) => {
    const p = priceInfo(c); const price = p.offer ?? p.list;
    return { ...c, price: c.sales_open && price > 0 ? price : null };
  });
}

export const giftTitle = (g) => (g.kind === 'course' ? `Corso in regalo: ${g.course_title}` : `Gift card ${euro(g.amount_cents)}`);
export const fullName = (f, l) => `${f || ''} ${l || ''}`.trim();

export async function giftByToken(db, token) {
  if (!/^[\w-]{30,60}$/.test(String(token || ''))) return null;
  return (await db.query(`SELECT g.*, c.title AS course_title, c.slug AS course_slug FROM gifts g LEFT JOIN courses c ON c.id = g.course_id WHERE g.checkout_token = $1`, [token])).rows[0] || null;
}

export async function giftByCode(db, raw) {
  const code = normalizeCode(raw);
  if (!code) return null;
  return (await db.query(`SELECT g.*, c.title AS course_title, c.slug AS course_slug FROM gifts g LEFT JOIN courses c ON c.id = g.course_id WHERE g.code = $1`, [code])).rows[0] || null;
}

// Il regalo è utilizzabile? Restituisce un messaggio d'errore o null
export function giftProblem(g) {
  if (!g) return 'Codice regalo inesistente. Controlla di averlo scritto correttamente.';
  if (g.status === 'pending') return 'Questo regalo non è ancora stato pagato.';
  if (g.status === 'cancelled') return 'Questo regalo è stato annullato.';
  if (g.status === 'used') return g.kind === 'course' ? 'Questo regalo è già stato riscattato.' : 'Il credito di questa gift card è esaurito.';
  if (g.expires_at && new Date(g.expires_at) < new Date()) return `Questo codice è scaduto il ${dateIt(g.expires_at)}.`;
  return null;
}

// Attiva il regalo dopo un pagamento confermato (idempotente). Restituisce { activated, gift, underpaid }
export async function activateGift(db, { giftId, provider, providerRef, amountCents, validityDays = 0 }) {
  return db.tx(async (c) => {
    const g = (await c.query('SELECT * FROM gifts WHERE id = $1 FOR UPDATE', [giftId])).rows[0];
    if (!g) throw new GiftError('Regalo inesistente');
    if (g.status !== 'pending') return { activated: false, gift: g };
    if (!g.amount_cents) throw new GiftError('Prezzo del regalo non ancora definito');
    if (providerRef && (await c.query('SELECT 1 FROM gifts WHERE provider = $1 AND provider_ref = $2', [provider, providerRef])).rows.length) return { activated: false, gift: g };
    if (amountCents < g.amount_cents) {
      await c.query('UPDATE gifts SET notes = notes || $2, updated_at = now() WHERE id = $1', [g.id, `\nPagamento di ${euro(amountCents)} inferiore al dovuto (${provider} ${providerRef || ''}): da verificare.`]);
      return { activated: false, underpaid: true, gift: g };
    }
    const r = (await c.query(`UPDATE gifts SET status = 'active', paid_at = now(), provider = $2, provider_ref = $3,
        balance_cents = CASE WHEN kind = 'card' THEN amount_cents ELSE 0 END,
        expires_at = CASE WHEN $4::int > 0 THEN now() + make_interval(days => $4::int) END, updated_at = now()
      WHERE id = $1 RETURNING *`, [g.id, provider, providerRef || null, validityDays])).rows[0];
    return { activated: true, gift: r };
  });
}

const romeToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isoDay = (d) => (d instanceof Date ? new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : String(d || '').slice(0, 10));
export const deliverDateIt = (d) => (d ? isoDay(d).split('-').reverse().join('/') : '');

async function withCourse(db, g) {
  if (g.kind !== 'course' || g.course_title) return g;
  const c = (await db.query('SELECT title, slug FROM courses WHERE id = $1', [g.course_id])).rows[0];
  return { ...g, course_title: c?.title || '', course_slug: c?.slug || '' };
}

// Email alla destinataria (segna l'invio prima di spedire: ogni regalo parte una sola volta)
export async function deliverGift(db, config, settings, gift, { force = false } = {}) {
  const g = await withCourse(db, gift);
  if (!force) {
    const r = await db.query(`UPDATE gifts SET sent_at = now() WHERE id = $1 AND sent_at IS NULL AND status IN ('active','used') RETURNING id`, [g.id]);
    if (!r.rowCount) return { sent: false };
  } else await db.query('UPDATE gifts SET sent_at = now() WHERE id = $1', [g.id]);
  const site = g.site_base || config.publicBaseUrl || '';
  return sendTemplate(db, config, settings, g.recipient_email, 'giftReceived', {
    name: g.recipient_first_name, from: g.buyer_first_name || fullName(g.buyer_first_name, g.buyer_last_name), kind: g.kind, course: g.course_title,
    value: euro(g.amount_cents), code: g.code, message: g.message, until: g.expires_at ? dateIt(g.expires_at) : '',
    redeemUrl: site ? `${site}/riscatta?codice=${encodeURIComponent(g.code)}` : '', site,
  });
}

// Dopo l'attivazione: email a chi regala, consegna (subito o programmata) e avviso a Mariangela
export async function afterGiftPaid(db, config, settings, gift, { siteBase = '' } = {}) {
  const g = await withCourse(db, gift);
  const site = siteBase || g.site_base || config.publicBaseUrl || '';
  const later = g.deliver_on && isoDay(g.deliver_on) > romeToday();
  if (!later) await deliverGift(db, config, settings, g);
  await sendTemplate(db, config, settings, g.buyer_email, 'giftPurchased', {
    name: g.buyer_first_name, to: fullName(g.recipient_first_name, g.recipient_last_name) || g.recipient_email, kind: g.kind, course: g.course_title,
    value: euro(g.amount_cents), amount: euro(g.amount_cents), deliverOn: later ? deliverDateIt(g.deliver_on) : '', simulated: g.simulated, site, token: g.checkout_token,
  });
  await notifyAdmin(db, config, settings, { kind: 'sale', what: g.simulated ? 'regalo acquistato (SIMULAZIONE)' : 'regalo acquistato', who: fullName(g.buyer_first_name, g.buyer_last_name),
    course: g.kind === 'course' ? g.course_title : `gift card ${euro(g.amount_cents)}`, link: `${site}/admin/regali/${g.id}` });
}

// Consegne programmate: chiamata periodicamente dal processo del server
export async function sendDueGifts(db, config, settings) {
  const due = (await db.query(`SELECT g.*, c.title AS course_title FROM gifts g LEFT JOIN courses c ON c.id = g.course_id
    WHERE g.status IN ('active','used') AND g.sent_at IS NULL AND g.deliver_on IS NOT NULL AND g.deliver_on <= $1::date`, [romeToday()])).rows;
  let n = 0;
  for (const g of due) if ((await deliverGift(db, config, settings, g)).sent !== undefined) n++;
  return n;
}

// Riscatto di un corso in regalo sull'account dell'allieva
export async function redeemCourseGift(db, { code, userId }) {
  return db.tx(async (c) => {
    const norm = normalizeCode(code);
    const g = norm ? (await c.query(`SELECT g.*, co.title AS course_title, co.access_days FROM gifts g JOIN courses co ON co.id = g.course_id WHERE g.code = $1 FOR UPDATE OF g`, [norm])).rows[0] : null;
    if (g && g.kind !== 'course') throw new GiftError('Questo codice è una gift card: usalo al momento dell’acquisto di un corso.');
    const problem = giftProblem(g);
    if (problem) throw new GiftError(problem);
    await grantAccess(c, { userId, courseId: g.course_id, source: 'gift', accessDays: g.access_days, note: `Regalo ${g.code} da ${fullName(g.buyer_first_name, g.buyer_last_name)}` });
    await c.query(`UPDATE gifts SET status = 'used', redeemed_at = now(), redeemed_user_id = $2, updated_at = now() WHERE id = $1`, [g.id, userId]);
    await c.query(`UPDATE contacts SET user_id = COALESCE(user_id, $1) WHERE lower(email) = lower($2)`, [userId, g.recipient_email]);
    return g;
  });
}

// Usa la gift card su un ordine: scala il credito (anche parzialmente) e, se l'ordine è saldato, attiva il corso.
// Restituisce { applied, status, granted, gift }
export async function applyGiftCard(db, { code, orderId, userId }) {
  return db.tx(async (c) => {
    const norm = normalizeCode(code);
    const g = norm ? (await c.query('SELECT * FROM gifts WHERE code = $1 FOR UPDATE', [norm])).rows[0] : null;
    if (g && g.kind !== 'card') throw new GiftError('Questo codice è un corso in regalo: riscattalo dalla pagina “Riscatta un regalo”.');
    const problem = giftProblem(g);
    if (problem) throw new GiftError(problem);
    const o = (await c.query(`SELECT o.id, o.user_id, o.agreed_price_cents, o.status,
        COALESCE((SELECT sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END) FROM payments p WHERE p.order_id = o.id),0)::int AS received
      FROM orders o WHERE o.id = $1 FOR UPDATE`, [orderId])).rows[0];
    if (!o || (o.user_id && Number(o.user_id) !== Number(userId))) throw new GiftError('Ordine non valido.');
    if (!['pending', 'partial'].includes(o.status)) throw new GiftError('Questo ordine non ha importi da pagare.');
    const due = o.agreed_price_cents - o.received;
    const applied = Math.min(due, g.balance_cents);
    if (applied <= 0) throw new GiftError('Nessun importo da scalare.');
    const r = await recordPaymentTx(c, { orderId, provider: 'giftcard', providerRef: `gift-${g.id}-order-${orderId}-${g.balance_cents}`, amountCents: applied, method: 'gift card', note: `Gift card ${g.code}` });
    if (r.duplicate) return { applied: 0, status: r.status, granted: false, gift: g };
    const left = g.balance_cents - applied;
    await c.query(`UPDATE gifts SET balance_cents = $2, status = CASE WHEN $2 = 0 THEN 'used' ELSE status END,
      redeemed_at = COALESCE(redeemed_at, now()), redeemed_user_id = COALESCE(redeemed_user_id, $3), updated_at = now() WHERE id = $1`, [g.id, left, userId]);
    await c.query('INSERT INTO gift_redemptions(gift_id, user_id, order_id, amount_cents) VALUES ($1,$2,$3,$4)', [g.id, userId, orderId, applied]);
    await c.query(`UPDATE orders SET discount_note = trim(both ' ·' from discount_note || ' · ' || $2), updated_at = now() WHERE id = $1`, [orderId, `Gift card ${g.code}: -${euro(applied)}`]);
    return { applied, status: r.status, granted: r.granted, gift: { ...g, balance_cents: left }, firstUse: !g.redeemed_at };
  });
}
