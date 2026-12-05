// Connettori di pagamento senza SDK: Stripe Checkout, PayPal Orders v2 e simulatore interno di prova.
// L'importo è sempre calcolato dal server; la conferma del pagamento è sempre verificata lato server
// interrogando il fornitore (mai fidandosi dei parametri di ritorno nel browser).
import crypto from 'node:crypto';

export const PROVIDER_LABEL = { salone: 'Pagamento in salone', stripe: 'Carta di credito/debito (Stripe)', paypal: 'PayPal', bonifico: 'Bonifico bancario', simulazione: 'Simulazione di pagamento (nessun addebito)', giftcard: 'Gift card' };

// Metodi disponibili: configurati nei Secrets (Stripe/PayPal) E attivi nelle impostazioni del gestionale.
// Il bonifico non usa servizi esterni: basta attivarlo e inserire l'IBAN.
export function availableProviders(config, settings = {}, { salon = true } = {}) {
  const p = config.payments || {};
  const on = settings.payment_methods || { stripe: true, paypal: true, bank: false };
  const bankOk = on.bank && /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(String(settings.bank?.iban || '').replace(/\s/g, '').toUpperCase());
  return [salon && on.salon !== false && 'salone', p.stripe && on.stripe !== false && 'stripe', p.paypal && on.paypal !== false && 'paypal', bankOk && 'bonifico', p.simulation && 'simulazione'].filter(Boolean);
}

export class PaymentError extends Error {}

// ---------------- Stripe ----------------
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') form(v, key, out); else if (v !== undefined && v !== null) out.append(key, String(v));
  }
  return out;
}

async function stripeApi(cfg, method, path, body) {
  const res = await fetch(cfg.apiBase + path, {
    method, headers: { Authorization: `Bearer ${cfg.secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: body ? form(body) : undefined, signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new PaymentError(`Stripe ha rifiutato la richiesta (${res.status}${data.error?.code ? `: ${data.error.code}` : ''})`);
  return data;
}

export async function stripeCreateSession(cfg, { orderId, amountCents, title, email, successUrl, cancelUrl, metadata, lineItems }) {
  const items = Array.isArray(lineItems) && lineItems.length
    ? lineItems.map((item) => ({ quantity: 1, price_data: {
      currency: 'eur', unit_amount: item.amountCents,
      product_data: { name: String(item.title || 'Corso').slice(0, 120) },
    } }))
    : [{ quantity: 1, price_data: { currency: 'eur', unit_amount: amountCents, product_data: { name: title } } }];
  const s = await stripeApi(cfg, 'POST', '/v1/checkout/sessions', {
    mode: 'payment', client_reference_id: String(orderId), customer_email: email || undefined,
    success_url: successUrl, cancel_url: cancelUrl, locale: 'it', metadata: metadata || { order_id: String(orderId) },
    line_items: items,
  });
  return { id: s.id, url: s.url };
}

export async function stripeGetSession(cfg, id) {
  if (!/^cs_[\w]+$/.test(id)) throw new PaymentError('Sessione non valida');
  return stripeApi(cfg, 'GET', `/v1/checkout/sessions/${id}`);
}

export async function stripeExpireSession(cfg, id) {
  if (!/^cs_[\w]+$/.test(id)) throw new PaymentError('Sessione non valida');
  return stripeApi(cfg, 'POST', `/v1/checkout/sessions/${id}/expire`, {});
}

// Verifica della firma dei webhook Stripe (header Stripe-Signature: t=...,v1=...)
export function stripeVerifySignature(secret, rawBody, header, toleranceSec = 300, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), v]));
  const sigs = String(header).split(',').filter((p) => p.trim().startsWith('v1=')).map((p) => p.trim().slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

// ---------------- PayPal ----------------
async function paypalToken(cfg) {
  const res = await fetch(cfg.apiBase + '/v1/oauth2/token', {
    method: 'POST', body: 'grant_type=client_credentials', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new PaymentError(`Autenticazione PayPal non riuscita (${res.status})`);
  return data.access_token;
}

async function paypalApi(cfg, method, path, body, idempotencyKey) {
  const token = await paypalToken(cfg);
  const res = await fetch(cfg.apiBase + path, {
    method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'PayPal-Request-Id': idempotencyKey } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !(res.status === 422 && data.details?.[0]?.issue === 'ORDER_ALREADY_CAPTURED')) throw new PaymentError(`PayPal ha rifiutato la richiesta (${res.status}${data.name ? `: ${data.name}` : ''})`);
  return { status: res.status, data };
}

export async function paypalCreateOrder(cfg, { orderId, amountCents, title, returnUrl, cancelUrl }) {
  const { data } = await paypalApi(cfg, 'POST', '/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [{ reference_id: `order-${orderId}`, custom_id: String(orderId), description: title.slice(0, 120),
      amount: { currency_code: 'EUR', value: (amountCents / 100).toFixed(2) } }],
    payment_source: { paypal: { experience_context: { return_url: returnUrl, cancel_url: cancelUrl, locale: 'it-IT', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' } } },
  }, `academy-order-${orderId}-${Date.now()}`);
  const approve = (data.links || []).find((l) => l.rel === 'payer-action' || l.rel === 'approve');
  if (!data.id || !approve) throw new PaymentError('Risposta PayPal incompleta');
  return { id: data.id, url: approve.href };
}

// Cattura il pagamento approvato e restituisce { paid, amountCents, captureId, customId }
export async function paypalCapture(cfg, paypalOrderId) {
  if (!/^[A-Z0-9]{5,40}$/.test(paypalOrderId)) throw new PaymentError('Ordine PayPal non valido');
  let { data } = await paypalApi(cfg, 'POST', `/v2/checkout/orders/${paypalOrderId}/capture`, {}, `capture-${paypalOrderId}`);
  if (!data.purchase_units) ({ data } = await paypalApi(cfg, 'GET', `/v2/checkout/orders/${paypalOrderId}`));
  const unit = data.purchase_units?.[0] || {};
  const cap = unit.payments?.captures?.[0];
  return {
    paid: data.status === 'COMPLETED' && cap?.status === 'COMPLETED' && cap?.amount?.currency_code === 'EUR',
    amountCents: cap ? Math.round(Number(cap.amount.value) * 100) : 0,
    captureId: cap?.id || '', customId: cap?.custom_id || unit.custom_id || '',
  };
}
