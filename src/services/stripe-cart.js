import { HttpError } from '../http/core.js';
import { PaymentError } from './payments.js';
import { recordPaymentTx } from './orders.js';

export function stripeCartOrderIds(session) {
  if (session?.metadata?.cart_checkout !== 'student_cart') throw new PaymentError('Sessione non associata al carrello allieve.');
  let ids;
  try { ids = JSON.parse(session.metadata.cart_order_ids || '[]'); } catch { throw new PaymentError('Elenco ordini Stripe non valido.'); }
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20
    || ids.some((id) => !/^\d{1,15}$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1)
    || new Set(ids.map(String)).size !== ids.length) {
    throw new PaymentError('Elenco ordini Stripe non valido.');
  }
  return ids.map(String);
}

export async function settleStripeCart(db, session, { userId = null } = {}) {
  const ids = stripeCartOrderIds(session);
  const ownerId = String(session.metadata.cart_user_id || '');
  if (!/^\d{1,15}$/.test(ownerId) || !Number.isSafeInteger(Number(ownerId)) || Number(ownerId) < 1) {
    throw new PaymentError('Proprietaria del carrello Stripe non valida.');
  }
  if (userId !== null && String(userId) !== ownerId) throw new HttpError(403, 'Questo pagamento è associato a un altro account.');
  if (session.status !== 'complete' || session.payment_status !== 'paid' || session.currency !== 'eur') {
    throw new PaymentError('Stripe non ha confermato il pagamento completo in euro.');
  }
  if (!/^cs_[\w]+$/.test(String(session.id || '')) || String(session.client_reference_id || '') !== ids[0]) {
    throw new PaymentError('Sessione Stripe non corrispondente agli ordini.');
  }

  return db.tx(async (c) => {
    const orders = (await c.query(`SELECT o.*, co.title, co.access_days,
        COALESCE((SELECT sum(CASE WHEN p.kind = 'payment' THEN p.amount_cents ELSE -p.amount_cents END)
          FROM payments p WHERE p.order_id = o.id),0)::int AS received
      FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS selected(id, position)
      JOIN orders o ON o.id = selected.id::bigint
      JOIN courses co ON co.id = o.course_id
      WHERE o.user_id = $2
      ORDER BY selected.position FOR UPDATE OF o`, [JSON.stringify(ids), ownerId])).rows;
    if (orders.length !== ids.length || orders.some((order, index) => String(order.id) !== ids[index])) {
      throw new PaymentError('Non tutti gli ordini appartengono all’account che ha pagato.');
    }
    if (orders.some((order) => order.source !== 'online' || order.provider !== 'stripe'
      || order.method !== 'stripe' || order.provider_session !== session.id)) {
      throw new PaymentError('Gli ordini non corrispondono alla sessione Stripe.');
    }
    if (orders.some((order) => ['cancelled', 'refunded'].includes(order.status))) {
      throw new PaymentError('La sessione contiene un ordine non più pagabile.');
    }
    if (orders.every((order) => order.status === 'paid')) {
      return { orders, results: orders.map(() => ({ status: 'paid', duplicate: true, amountCents: 0 })) };
    }

    const due = orders.map((order) => Number(order.agreed_price_cents) - Number(order.received));
    if (due.some((amount) => !Number.isSafeInteger(amount) || amount <= 0)
      || due.reduce((sum, amount) => sum + amount, 0) !== Number(session.amount_total)) {
      throw new PaymentError('Il totale Stripe non coincide con il saldo residuo degli ordini.');
    }
    const reference = String(session.payment_intent || session.id);
    const results = [];
    for (let index = 0; index < orders.length; index++) {
      results.push(await recordPaymentTx(c, {
        orderId: orders[index].id,
        provider: 'stripe',
        providerRef: `${reference}:${orders[index].id}`,
        amountCents: due[index],
      }));
    }
    return { orders, results, due };
  });
}
