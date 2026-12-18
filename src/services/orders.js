// Ordini: stato calcolato dai movimenti, registrazione dei pagamenti online e attivazione automatica dell'accesso.
import { grantAccess } from './access.js';
import { courseAccessStartDate } from './course-availability.js';
import { HttpError } from '../http/core.js';

// Il residuo è ricalcolato sotto lock: doppio clic e conferme concorrenti non duplicano incassi/accessi.
export async function confirmSalonPayment(db, orderId, adminId) {
  return db.tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
    if (!o) throw new HttpError(404, 'Ordine non trovato.');
    if (o.provider !== 'salone' && o.method !== 'salone') throw new HttpError(400, 'Questo ordine non prevede il pagamento in salone.');
    if (['cancelled', 'refunded'].includes(o.status) || !o.user_id || o.simulated) throw new HttpError(400, 'Ordine non confermabile: verifica stato e account allieva.');
    if (o.status === 'paid') return { status: 'paid', duplicate: true };
    const received = (await c.query("SELECT COALESCE(sum(CASE WHEN kind = 'payment' THEN amount_cents ELSE -amount_cents END),0)::int AS net FROM payments WHERE order_id = $1", [orderId])).rows[0].net;
    const amountCents = o.agreed_price_cents - received;
    if (amountCents <= 0) throw new HttpError(400, 'Saldo già registrato: aggiorna la pagina e verifica i movimenti.');
    return recordPaymentTx(c, { orderId, provider: 'salone', providerRef: `salone-saldo-${orderId}`, amountCents,
      method: 'salone', note: `Saldo ricevuto in salone, confermato dall’amministrazione (account ${adminId}).` });
  });
}

export async function recomputeOrder(db, orderId) {
  const o = (await db.query(`SELECT o.agreed_price_cents, o.status,
      COALESCE(sum(p.amount_cents) FILTER (WHERE p.kind = 'payment'),0)::int AS paid, COALESCE(sum(p.amount_cents) FILTER (WHERE p.kind = 'refund'),0)::int AS refunded
    FROM orders o LEFT JOIN payments p ON p.order_id = o.id WHERE o.id = $1 GROUP BY o.id`, [orderId])).rows[0];
  if (!o || o.status === 'cancelled') return o?.status;
  const net = o.paid - o.refunded;
  let status = 'pending';
  if (o.refunded > 0 && net <= 0) status = 'refunded';
  else if (net >= o.agreed_price_cents) status = 'paid';
  else if (net > 0) status = 'partial';
  await db.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [orderId, status]);
  return status;
}

// Registra un pagamento dentro una transazione già aperta (idempotente per provider + riferimento)
// e, se l'ordine risulta pagato, attiva l'accesso al corso. Restituisce { status, granted, duplicate }.
export async function recordPaymentTx(c, { orderId, provider, providerRef, amountCents, method = provider, note = '' }) {
  const o = (await c.query('SELECT o.*, co.slug, co.access_days FROM orders o JOIN courses co ON co.id = o.course_id WHERE o.id = $1 FOR UPDATE OF o', [orderId])).rows[0];
  if (!o) throw new Error('Ordine inesistente');
  if (o.status === 'cancelled') return { status: 'cancelled', granted: false };
  const ins = await c.query(`INSERT INTO payments(order_id, kind, amount_cents, method, note, provider, provider_ref)
    VALUES ($1,'payment',$2,$3,$4,$5,$6) ON CONFLICT (provider, provider_ref) WHERE provider_ref IS NOT NULL DO NOTHING`,
  [orderId, amountCents, method, note || (provider === 'simulazione' ? 'PAGAMENTO SIMULATO (nessun incasso reale)' : 'Pagamento online confermato'), provider, providerRef]);
  const status = await recomputeOrder({ query: (s, p) => c.query(s, p) }, orderId);
  let granted = false;
  if (status === 'paid' && o.user_id && !o.access_granted_at) {
    const startsAt = courseAccessStartDate({ slug: o.slug });
    await grantAccess(c, { userId: o.user_id, courseId: o.course_id, source: 'purchase', orderId, accessDays: o.access_days, startsAt });
    await c.query('UPDATE orders SET access_granted_at = now() WHERE id = $1', [orderId]);
    granted = true;
  }
  return { status, granted, duplicate: ins.rowCount === 0 };
}

// Registra un pagamento confermato dal fornitore (transazione propria).
export async function recordOnlinePayment(db, args) {
  return db.tx((c) => recordPaymentTx(c, args));
}
