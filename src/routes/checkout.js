import { uiIcon } from '../views/icons.js';
// Acquisto online: /acquista/:slug (dopo lo sblocco del prezzo) e /paga/:token (pagamento di un ordine).
import { HttpError, randomToken } from '../http/core.js';
import { html, raw, euro } from '../views/html.js';
import { layout, csrfField } from '../views/layout.js';
import { studentLayout } from '../views/student-layout.js';
import { renderStudentCart } from '../views/student-dashboard.js';
import { requireStudent } from '../services/auth.js';
import { isPriceUnlocked, priceInfo, normalizePhone } from '../services/contacts.js';
import { redeemCode, discountedPrice, describeCode, DiscountError } from '../services/discounts.js';
import { availableProviders, PROVIDER_LABEL, PaymentError, stripeCreateSession, stripeGetSession, stripeExpireSession, stripeVerifySignature, paypalCreateOrder, paypalCapture } from '../services/payments.js';
import { recordOnlinePayment } from '../services/orders.js';
import { settleStripeCart, stripeCartOrderIds } from '../services/stripe-cart.js';
import { sendTemplate, notifyAdmin, baseUrl } from '../services/email.js';
import { applyGiftCard, GiftError } from '../services/gifts.js';
import { confirmGiftStripe } from './gifts.js';
import { saveOrderDocument, confirmationText } from '../services/course-contracts.js';
import { BUSINESS } from '../services/legal-documents.js';

const TOKEN_RE = /^[\w-]{30,60}$/;

export function registerCheckoutRoutes(router, { db, config, rateLimit, log }) {
  const providers = (ctx) => availableProviders(config, ctx.settings);
  const page = (ctx, title, body, status = 200) => ctx.html(layout(ctx, { title, noindex: true, body: html`<section class="wrap narrow block">${body}</section>` }), status);
  const loginFirst = (ctx) => { ctx.redirect('/accedi?next=' + encodeURIComponent(ctx.url.pathname)); return false; };
  const studentPage = (ctx, title, body) => ctx.html(studentLayout(ctx, { title, body }));
  const cartPaymentMethods = (ctx) => providers(ctx).filter((provider) => ['salone', 'stripe'].includes(provider));

  function studentCartIds(ctx) {
    try {
      const saved = JSON.parse(ctx.cookies.mb_cart || '{}');
      if (String(saved.userId) !== String(ctx.user.id) || !Array.isArray(saved.ids)) return [];
      return [...new Set(saved.ids.map((id) => String(id)).filter((id) => /^\d{1,15}$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0))].slice(0, 20);
    } catch { return []; }
  }

  function saveStudentCart(ctx, ids) {
    ctx.setCookie('mb_cart', JSON.stringify({ userId: String(ctx.user.id), ids: ids.slice(0, 20) }), { maxAge: 60 * 60 * 24 * 30 });
  }

  async function loadStudentCart(ctx, ids = studentCartIds(ctx)) {
    if (!ids.length) return [];
    const rows = (await db.query(`SELECT c.id, c.slug, c.title, c.subtitle, c.duration, c.cover_file_id, c.is_bundle,
        c.list_price_cents, c.offer_price_cents, c.offer_ends_at, c.price_note,
        pending.id AS pending_order_id, pending.pending_price,
        pending.provider AS pending_provider, pending.provider_session AS pending_session
      FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS selected(id, position)
      JOIN courses c ON c.id = selected.id::bigint
      LEFT JOIN LATERAL (
        SELECT o.id, o.provider, o.provider_session,
          GREATEST(o.agreed_price_cents - COALESCE((SELECT sum(CASE WHEN p.kind='payment' THEN p.amount_cents ELSE -p.amount_cents END)
            FROM payments p WHERE p.order_id=o.id),0),0)::int AS pending_price
        FROM orders o WHERE o.user_id = $2 AND o.course_id = c.id
          AND o.source = 'online' AND o.provider IN ('salone','stripe')
          AND o.status IN ('pending','partial')
        ORDER BY o.id DESC LIMIT 1
      ) pending ON true
      WHERE ((c.status = 'published' AND c.sales_open) OR pending.id IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM enrollments e
          WHERE e.user_id = $2 AND e.revoked_at IS NULL AND e.starts_at <= now()
            AND (e.expires_at IS NULL OR e.expires_at > now())
            AND (e.course_id = c.id OR e.course_id IN
              (SELECT bundle_id FROM bundle_items WHERE course_id = c.id))
        )
      ORDER BY selected.position`, [JSON.stringify(ids), ctx.user.id])).rows;
    return rows.map((course) => ({ ...course,
      salon_price_cents: course.pending_price ?? priceOf(course),
      price_note: course.pending_order_id ? '' : course.price_note,
    }))
      .filter((course) => Number(course.salon_price_cents) > 0);
  }

  async function pendingCartOrders(ctx, ids) {
    if (!ids.length) return [];
    return (await db.query(`SELECT o.id, o.course_id, o.user_id, o.source, o.status, o.provider, o.method,
        o.provider_session, o.agreed_price_cents,
        COALESCE((SELECT sum(CASE WHEN p.kind='payment' THEN p.amount_cents ELSE -p.amount_cents END)
          FROM payments p WHERE p.order_id=o.id),0)::int AS received
      FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS selected(id, position)
      JOIN orders o ON o.course_id = selected.id::bigint
      WHERE o.user_id = $2 AND o.status IN ('pending','partial')
      ORDER BY selected.position, o.id DESC`, [JSON.stringify(ids), ctx.user.id])).rows;
  }

  async function processPaidCartSession(ctx, session) {
    const payment = await settleStripeCart(db, session, { userId: ctx.user.id });
    for (let index = 0; index < payment.orders.length; index++) {
      await afterPaid(ctx, payment.orders[index], payment.due?.[index] || 0, payment.results[index]);
    }
    return payment;
  }

  async function prepareCartPayment(ctx, ids, provider) {
    const pending = await pendingCartOrders(ctx, ids);
    if (pending.some((order) => order.source !== 'online' || !['salone', 'stripe'].includes(order.provider))) {
      throw new HttpError(409, 'Esiste già un ordine gestito dall’Academy per uno dei corsi. Verifica I miei acquisti prima di procedere.');
    }
    const sessionIds = [...new Set(pending.filter((order) => order.provider === 'stripe' && order.provider_session)
      .map((order) => order.provider_session))];
    let reusable = null;
    for (const sessionId of sessionIds) {
      if (!config.payments.stripe) throw new HttpError(409, 'È presente un pagamento Stripe in corso. Completa la sessione esistente o contatta l’Academy.');
      const session = await stripeGetSession(config.payments.stripe, sessionId);
      if (session.status === 'complete') {
        if (session.payment_status === 'paid') {
          await processPaidCartSession(ctx, session);
          return { paid: true };
        }
        throw new HttpError(409, 'Il pagamento Stripe è in verifica. Attendi l’aggiornamento dell’ordine prima di riprovare.');
      }
      if (session.status !== 'open') continue;
      let matchesBasket = false;
      try {
        const sessionOrderIds = stripeCartOrderIds(session);
        const pendingIds = pending.filter((order) => order.provider_session === sessionId).map((order) => String(order.id)).sort();
        matchesBasket = sessionOrderIds.slice().sort().join(',') === pendingIds.join(',')
          && pending.length === ids.length && pendingIds.length === ids.length;
      } catch { /* Sessioni Stripe anteriori al carrello non vengono riutilizzate. */ }
      if (provider === 'stripe' && matchesBasket && !reusable) {
        if (pending.some((order) => order.provider_session === sessionId && Number(order.received) > 0)) {
          await stripeExpireSession(config.payments.stripe, sessionId);
          continue;
        }
        reusable = session;
      } else {
        await stripeExpireSession(config.payments.stripe, sessionId);
      }
    }
    return { pending, reusable };
  }

  router.get('/area/carrello', async (ctx) => {
    if (!requireStudent(ctx)) return false;
    const ids = studentCartIds(ctx);
    const courses = await loadStudentCart(ctx, ids);
    const validIds = courses.map((course) => String(course.id));
    if (ids.join(',') !== validIds.join(',')) saveStudentCart(ctx, validIds);
    const paymentMethods = cartPaymentMethods(ctx);
    return studentPage(ctx, 'Il tuo carrello', renderStudentCart({
      courses, ctx, paymentAvailable: paymentMethods.length > 0, paymentMethods,
      paymentCancelled: ctx.query.pagamento === 'annullato',
    }));
  });

  router.post('/area/carrello/aggiungi/:slug', async (ctx) => {
    if (!requireStudent(ctx)) return false;
    if (!cartPaymentMethods(ctx).length) { ctx.flashNext('Non sono disponibili metodi di pagamento online.', 'err'); return ctx.redirect('/area/esplora'); }
    const course = (await db.query(`SELECT c.id, c.slug, c.title, c.sales_open, c.status,
        c.list_price_cents, c.offer_price_cents, c.offer_ends_at
      FROM courses c WHERE c.slug = $1 AND c.status = 'published'`, [ctx.params.slug])).rows[0];
    if (!course || !course.sales_open || Number(priceOf(course)) <= 0) {
      ctx.flashNext('Questo corso non è attualmente acquistabile dal carrello. Contatta l’Academy per informazioni.', 'err');
      return ctx.redirect('/area/esplora');
    }
    const alreadyOwned = (await db.query(`SELECT 1 FROM enrollments e
      WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at <= now()
        AND (e.expires_at IS NULL OR e.expires_at > now())
        AND (e.course_id = $2 OR e.course_id IN (SELECT bundle_id FROM bundle_items WHERE course_id = $2)) LIMIT 1`,
    [ctx.user.id, course.id])).rows.length > 0;
    if (alreadyOwned) { ctx.flashNext('Hai già accesso a questo corso.', 'err'); return ctx.redirect('/area/corsi'); }
    const pending = (await db.query(`SELECT id FROM orders WHERE user_id = $1 AND course_id = $2
      AND status IN ('pending','partial') ORDER BY id DESC LIMIT 1`, [ctx.user.id, course.id])).rows[0];
    if (pending) { ctx.flashNext('Hai già un ordine in attesa per questo corso. Controlla I miei acquisti.', 'err'); return ctx.redirect('/area/acquisti'); }
    const ids = studentCartIds(ctx);
    if (ids.includes(String(course.id))) {
      ctx.flashNext('Il corso è già nel tuo carrello.');
      return ctx.redirect('/area/carrello');
    }
    if (ids.length >= 20) { ctx.flashNext('Puoi aggiungere al massimo 20 corsi per ordine.', 'err'); return ctx.redirect('/area/carrello'); }
    saveStudentCart(ctx, [...ids, String(course.id)]);
    ctx.flashNext('Corso aggiunto al carrello.');
    return ctx.redirect('/area/carrello');
  });

  router.post('/area/carrello/rimuovi/:id', async (ctx) => {
    if (!requireStudent(ctx)) return false;
    const ids = studentCartIds(ctx).filter((id) => id !== String(ctx.params.id));
    saveStudentCart(ctx, ids);
    return ctx.redirect('/area/carrello');
  });

  router.post('/area/carrello/checkout', async (ctx) => {
    if (!requireStudent(ctx)) return false;
    if (ctx.body.terms !== '1') { ctx.flashNext('Per procedere devi accettare le condizioni di vendita.', 'err'); return ctx.redirect('/area/carrello'); }
    const paymentMethods = cartPaymentMethods(ctx);
    const provider = String(ctx.body.provider || '');
    if (!paymentMethods.includes(provider)) {
      ctx.flashNext('Seleziona un metodo di pagamento disponibile.', 'err');
      return ctx.redirect('/area/carrello');
    }
    if (!rateLimit(`student-cart:${ctx.user.id}`, 8, 10 * 60_000)) throw new HttpError(429, 'Hai inviato troppi ordini. Riprova tra qualche minuto.');
    const ids = studentCartIds(ctx);
    if (!ids.length) { ctx.flashNext('Il tuo carrello è vuoto.', 'err'); return ctx.redirect('/area/carrello'); }

    let prepared;
    try {
      prepared = await prepareCartPayment(ctx, ids, provider);
      if (prepared.paid) {
        ctx.clearCookie('mb_cart');
        return ctx.redirect('/area/acquisti?ordine=pagato');
      }
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        ctx.flashNext(error.message, 'err');
        return ctx.redirect('/area/carrello');
      }
      if (error instanceof PaymentError) {
        ctx.flashNext('Non è stato possibile verificare la sessione Stripe. Il carrello è ancora disponibile; riprova o contatta l’Academy.', 'err');
        return ctx.redirect('/area/carrello');
      }
      throw error;
    }

    let orderIds;
    try {
      orderIds = await db.tx(async (t) => {
        const created = [];
        await t.query('SELECT pg_advisory_xact_lock($1::bigint)', [ctx.user.id]);
        let contact = (await t.query('SELECT id FROM contacts WHERE user_id = $1 OR lower(email) = lower($2) ORDER BY (user_id = $1) DESC NULLS LAST, id LIMIT 1 FOR UPDATE', [ctx.user.id, ctx.user.email])).rows[0];
        if (!contact) {
          contact = (await t.query(`INSERT INTO contacts(first_name, last_name, email, phone, phone_norm, user_id, origin, first_source, status_id)
            VALUES ($1,$2,$3,$4,$5,$6,'web','carrello area allieve',(SELECT id FROM crm_statuses ORDER BY is_default DESC, position LIMIT 1)) RETURNING id`,
          [ctx.user.first_name, ctx.user.last_name, ctx.user.email, ctx.user.phone || '', normalizePhone(ctx.user.phone), ctx.user.id])).rows[0];
        } else await t.query('UPDATE contacts SET user_id = COALESCE(user_id, $2) WHERE id = $1', [contact.id, ctx.user.id]);

        for (const id of ids) {
          const course = (await t.query(`SELECT id, slug, title, sales_open, status, list_price_cents, offer_price_cents, offer_ends_at
            FROM courses WHERE id = $1 FOR UPDATE`, [id])).rows[0];
          if (!course) throw new HttpError(409, 'Un corso nel carrello non è più disponibile. Controlla il carrello e riprova.');
          const alreadyOwned = (await t.query(`SELECT 1 FROM enrollments e
            WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at <= now()
              AND (e.expires_at IS NULL OR e.expires_at > now())
              AND (e.course_id = $2 OR e.course_id IN (SELECT bundle_id FROM bundle_items WHERE course_id = $2)) LIMIT 1`,
          [ctx.user.id, course.id])).rows.length > 0;
          if (alreadyOwned) throw new HttpError(409, `Hai già accesso al corso “${course.title}”. Rimuovilo dal carrello e riprova.`);

          const existing = (await t.query(`SELECT id, agreed_price_cents, provider, method, source, provider_session, status FROM orders
            WHERE user_id = $1 AND course_id = $2 AND status IN ('pending','partial')
            ORDER BY id DESC LIMIT 1 FOR UPDATE`, [ctx.user.id, course.id])).rows[0];
          if (existing) {
            if (existing.source === 'online' && ['salone', 'stripe'].includes(existing.provider)
              && ['pending', 'partial'].includes(existing.status)) {
              const keepSession = prepared.reusable && existing.provider_session === prepared.reusable.id;
              if (!keepSession) {
                await t.query(`UPDATE orders SET provider = $2, method = $2, provider_session = '', updated_at = now()
                  WHERE id = $1`, [existing.id, provider]);
              }
              created.push(Number(existing.id));
              continue;
            }
            throw new HttpError(409, `Esiste già un ordine in attesa per “${course.title}”. Verifica la sezione I miei acquisti.`);
          }
          if (course.status !== 'published' || !course.sales_open || Number(priceOf(course)) <= 0) {
            throw new HttpError(409, 'Un corso nel carrello non è più disponibile o non ha un prezzo definito. Controlla il carrello e riprova.');
          }

          const price = Number(priceOf(course));
          const order = (await t.query(`INSERT INTO orders(contact_id, user_id, course_id, list_price_cents, agreed_price_cents,
              method, provider, simulated, source)
            VALUES ($1,$2,$3,$4,$5,$6,$6,false,'online') RETURNING id`,
          [contact.id, ctx.user.id, course.id, course.list_price_cents, price, provider])).rows[0];
          await t.query(`INSERT INTO contact_events(contact_id, kind, course_id, message)
            VALUES ($1,'order',$2,$3)`, [contact.id, course.id,
            provider === 'stripe' ? `Ordine in attesa di pagamento Stripe #${order.id}` : `Ordine in attesa di pagamento presso il centro #${order.id}`]);
          created.push(Number(order.id));
        }
        return created;
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        ctx.flashNext(error.message, 'err');
        return ctx.redirect('/area/carrello');
      }
      throw error;
    }

    for (const id of orderIds) await saveOrderDocument(db, id, ctx.user, ctx.settings, provider);
    if (provider === 'salone') {
      ctx.clearCookie('mb_cart');
      return ctx.redirect('/area/acquisti?ordine=ricevuto');
    }

    try {
      let session = prepared.reusable;
      if (!session) {
        const lineItems = (await db.query(`SELECT o.id, o.agreed_price_cents, co.title,
            COALESCE((SELECT sum(CASE WHEN p.kind='payment' THEN p.amount_cents ELSE -p.amount_cents END)
              FROM payments p WHERE p.order_id=o.id),0)::int AS received
          FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS selected(id, position)
          JOIN orders o ON o.id = selected.id::bigint
          JOIN courses co ON co.id = o.course_id
          WHERE o.user_id = $2 AND o.provider = 'stripe' AND o.status IN ('pending','partial')
          ORDER BY selected.position`, [JSON.stringify(orderIds), ctx.user.id])).rows
          .map((order) => ({
            title: order.title,
            amountCents: Number(order.agreed_price_cents) - Number(order.received),
          }));
        if (lineItems.length !== orderIds.length || lineItems.some((item) => !Number.isSafeInteger(item.amountCents) || item.amountCents <= 0)) {
          throw new PaymentError('Saldo del carrello non valido.');
        }
        const amountCents = lineItems.reduce((sum, item) => sum + item.amountCents, 0);
        const site = baseUrl(ctx, config);
        session = await stripeCreateSession(config.payments.stripe, {
          orderId: orderIds[0], amountCents, lineItems, email: ctx.user.email,
          title: `Acquisto corsi Academy (${lineItems.length})`,
          metadata: {
            cart_checkout: 'student_cart',
            cart_order_ids: JSON.stringify(orderIds),
            cart_user_id: String(ctx.user.id),
          },
          successUrl: `${site}/area/carrello/esito?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${site}/area/carrello?pagamento=annullato`,
        });
        const updated = await db.query(`UPDATE orders SET provider_session = $2, provider = 'stripe', method = 'stripe', updated_at = now()
          WHERE user_id = $3 AND id IN (SELECT value::bigint FROM jsonb_array_elements_text($1::jsonb))
            AND status IN ('pending','partial') AND source = 'online'`, [JSON.stringify(orderIds), session.id, ctx.user.id]);
        if (updated.rowCount !== orderIds.length) throw new PaymentError('Non tutti gli ordini sono stati collegati alla sessione Stripe.');
      }
      return ctx.redirect(session.url);
    } catch (error) {
      if (error instanceof PaymentError) {
        ctx.flashNext('Non è stato possibile aprire il pagamento Stripe. Il carrello è ancora disponibile; riprova.', 'err');
        return ctx.redirect('/area/carrello');
      }
      throw error;
    }
  });

  router.get('/area/carrello/esito', async (ctx) => {
    if (!requireStudent(ctx)) return false;
    if (!config.payments.stripe) throw new HttpError(503, 'Il pagamento Stripe non è al momento disponibile.');
    try {
      const session = await stripeGetSession(config.payments.stripe, String(ctx.query.session_id || ''));
      await processPaidCartSession(ctx, session);
      ctx.clearCookie('mb_cart');
      return ctx.redirect('/area/acquisti?ordine=pagato');
    } catch (error) {
      if (error instanceof PaymentError) {
        ctx.flashNext('Il pagamento non risulta ancora confermato. Controlla lo stato in I miei acquisti o riprova dal carrello.', 'err');
        return ctx.redirect('/area/carrello');
      }
      throw error;
    }
  });

  async function onlineCourse(ctx) {
    const c = (await db.query(`SELECT id, slug, title, sales_open, sale_mode, status, list_price_cents, offer_price_cents, offer_ends_at, price_note FROM courses WHERE slug = $1 AND status = 'published'`, [ctx.params.slug])).rows[0];
    if (!c) throw new HttpError(404, 'Corso non disponibile.');
    if (c.sale_mode !== 'online' || !c.sales_open || !providers(ctx).length) throw new HttpError(404, 'L\'acquisto online non è disponibile per questo corso.');
    return c;
  }

  function priceOf(c) { const p = priceInfo(c); return p.offer ?? p.list; }

  const giftField = () => html`<div class="field"><label for="f-gift">Gift card (facoltativo)</label><input id="f-gift" name="gift_code" placeholder="MB-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
    <p class="help small">Hai ricevuto una gift card? Inserisci il codice: l’importo viene scalato dal totale.</p></div>`;

  // Applica la gift card all'ordine. Restituisce una risposta se il percorso si chiude qui (errore o ordine saldato), altrimenti null.
  async function useGiftCard(ctx, token, backUrl) {
    const code = String(ctx.body.gift_code || '').trim();
    if (!code) return null;
    if (!rateLimit('giftcard:' + ctx.user.id, 10, 10 * 60_000)) throw new HttpError(429, 'Troppi tentativi. Riprova tra qualche minuto.');
    const o0 = (await db.query('SELECT id FROM orders WHERE checkout_token = $1', [token])).rows[0];
    let r;
    try { r = await applyGiftCard(db, { code, orderId: o0.id, userId: ctx.user.id }); } catch (e) {
      if (e instanceof GiftError) { ctx.flashNext(e.message, 'err'); return ctx.redirect(backUrl); }
      throw e;
    }
    if (r.applied && r.firstUse && r.gift.buyer_email) {
      await sendTemplate(db, config, ctx.settings, r.gift.buyer_email, 'giftRedeemed', { name: r.gift.buyer_first_name, to: r.gift.recipient_first_name || ctx.user.first_name, kind: 'card' });
    }
    if (r.status !== 'paid') { ctx.flashNext(`Gift card applicata: ${euro(r.applied)} scalati dal totale. Completa il pagamento del residuo.`); return null; }
    await db.query(`UPDATE orders SET provider = 'giftcard', method = 'gift card', simulated = false WHERE id = $1`, [o0.id]);
    ctx.params.token = token;
    const o = await orderByToken(ctx);
    await afterPaid(ctx, o, r.applied, { status: 'paid', duplicate: false });
    return resultPage(ctx, true, o, `Pagato con la gift card${r.gift.balance_cents > 0 ? ` (credito residuo ${euro(r.gift.balance_cents)})` : ''}. Il corso è attivo nella tua area allieve.`);
  }

  // ---- Pagina di acquisto ----
  router.get('/acquista/:slug', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    if (ctx.user.role !== 'student') throw new HttpError(403, 'Per acquistare, accedi all’area allieve.');
    const c = await onlineCourse(ctx);
    if (!(await isPriceUnlocked(db, ctx, c.id))) return ctx.redirect(`/corsi/${c.slug}/prezzo`);
    const price = priceOf(c);
    if (price === null || price === undefined) throw new HttpError(404, 'Il prezzo di questo corso non è ancora definito.');
    const sim = providers(ctx).includes('simulazione');
    page(ctx, `Completa l’acquisto – ${c.title}`, html`<p><a href="/corsi/${c.slug}/prezzo">${uiIcon('arrow-left')} Torna al prezzo</a></p><h1>Completa l’acquisto</h1><p class="lead">${c.title}</p>
      ${sim ? html`<div class="flash flash-err">Modalità di prova attiva: puoi usare la simulazione, nessun addebito reale.</div>` : ''}
      <div class="price-box"><p class="price-label">Totale</p><p class="price"><strong>${euro(price)}</strong></p>${c.price_note ? html`<p class="small">${c.price_note}</p>` : ''}</div>
      <form method="post" action="/acquista/${c.slug}" class="form">${csrfField(ctx)}
        <div class="field"><label for="f-code">Codice sconto (facoltativo)</label><input id="f-code" name="discount_code" autocomplete="off"></div>
        ${giftField()}
        <fieldset><legend>Metodo di pagamento</legend>${providers(ctx).map((p, i) => html`<div class="check"><input type="radio" id="p-${p}" name="provider" value="${p}" ${i === 0 ? raw('checked') : ''}><label for="p-${p}">${PROVIDER_LABEL[p]}</label></div>`)}</fieldset>
        <div class="check"><input type="checkbox" id="f-terms" name="terms" value="1" required><label for="f-terms">Ho letto e accetto i <a href="/termini" target="_blank">termini e condizioni di vendita</a>. <span class="req">*</span></label></div>
        <p class="help">Con il pagamento in salone l’ordine resta in attesa: nessuna lezione si sblocca finché l’Academy non conferma il saldo ricevuto.</p>
        <button class="btn">Conferma ordine con obbligo di pagamento</button></form>
      <p class="small">Il corso viene attivato nella tua area allieve solo dopo la conferma del pagamento.</p>`);
  });

  router.post('/acquista/:slug', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    if (ctx.user.role !== 'student') throw new HttpError(403, 'Per acquistare, accedi all’area allieve.');
    if (!rateLimit('checkout:' + ctx.user.id, 15, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const c = await onlineCourse(ctx);
    if (!(await isPriceUnlocked(db, ctx, c.id))) return ctx.redirect(`/corsi/${c.slug}/prezzo`);
    const provider = providers(ctx).includes(ctx.body.provider) ? ctx.body.provider : null;
    if (!provider) { ctx.flashNext('Scegli un metodo di pagamento.', 'err'); return ctx.redirect(`/acquista/${c.slug}`); }
    if (ctx.body.terms !== '1') { ctx.flashNext('Per procedere è necessario accettare i termini di vendita.', 'err'); return ctx.redirect(`/acquista/${c.slug}`); }
    if ((await db.query(`SELECT 1 FROM enrollments e WHERE e.user_id = $1 AND e.course_id = $2 AND e.revoked_at IS NULL AND (e.expires_at IS NULL OR e.expires_at > now())`, [ctx.user.id, c.id])).rows.length) {
      ctx.flashNext('Hai già accesso a questo corso.'); return ctx.redirect('/area');
    }
    const base = priceOf(c);
    if (base === null || base === undefined) throw new HttpError(404, 'Il prezzo di questo corso non è ancora definito.');
    let token;
    try {
      token = await db.tx(async (t) => {
        // riusa un ordine online in attesa per lo stesso corso (evita doppioni e doppio uso dei codici)
        const existing = (await t.query(`SELECT id, checkout_token, discount_code_id FROM orders WHERE user_id = $1 AND course_id = $2 AND source = 'online' AND status = 'pending' ORDER BY id DESC LIMIT 1 FOR UPDATE`, [ctx.user.id, c.id])).rows[0];
        let price = base; let codeId = existing?.discount_code_id || null; let note = '';
        const codeText = String(ctx.body.discount_code || '').trim();
        if (codeText && !codeId) {
          const code = await redeemCode(t, codeText, c.id);
          codeId = code.id; price = discountedPrice(code, base); note = `Codice ${code.code.toUpperCase()} (${describeCode(code)})`;
        } else if (codeId) {
          const code = (await t.query('SELECT * FROM discount_codes WHERE id = $1', [codeId])).rows[0];
          if (code) { price = discountedPrice(code, base); note = `Codice ${code.code.toUpperCase()} (${describeCode(code)})`; }
        }
        if (price <= 0) throw new DiscountError('Lo sconto azzera il prezzo: contatta l\'Academy per l\'attivazione.');
        let contact = (await t.query('SELECT id FROM contacts WHERE user_id = $1 OR lower(email) = lower($2) ORDER BY (user_id = $1) DESC NULLS LAST, id LIMIT 1', [ctx.user.id, ctx.user.email])).rows[0];
        if (!contact) {
          contact = (await t.query(`INSERT INTO contacts(first_name, last_name, email, phone, phone_norm, user_id, origin, first_source, status_id)
            VALUES ($1,$2,$3,$4,$5,$6,'web','acquisto online',(SELECT id FROM crm_statuses ORDER BY is_default DESC, position LIMIT 1)) RETURNING id`,
          [ctx.user.first_name, ctx.user.last_name, ctx.user.email, ctx.user.phone || '', normalizePhone(ctx.user.phone), ctx.user.id])).rows[0];
        } else await t.query('UPDATE contacts SET user_id = COALESCE(user_id, $2) WHERE id = $1', [contact.id, ctx.user.id]);
        if (existing) {
          await t.query('UPDATE orders SET agreed_price_cents = $2, discount_note = $3, discount_code_id = $4, method = $5, provider = $5, simulated = $6, updated_at = now() WHERE id = $1',
            [existing.id, price, note, codeId, provider, provider === 'simulazione']);
          return existing.checkout_token;
        }
        const tok = randomToken(32);
        const r = await t.query(`INSERT INTO orders(contact_id, user_id, course_id, list_price_cents, agreed_price_cents, discount_note, discount_code_id, method, provider, simulated, source, checkout_token)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,'online',$10) RETURNING id`, [contact.id, ctx.user.id, c.id, c.list_price_cents, price, note, codeId, provider, provider === 'simulazione', tok]);
        await t.query(`INSERT INTO contact_events(contact_id, kind, course_id, message) VALUES ($1,'order',$2,$3)`, [contact.id, c.id, `Ordine online #${r.rows[0].id} avviato${provider === 'simulazione' ? ' (simulazione)' : ''}`]);
        return tok;
      });
    } catch (e) {
      if (e instanceof DiscountError) { ctx.flashNext(e.message, 'err'); return ctx.redirect(`/acquista/${c.slug}`); }
      throw e;
    }
    const order = (await db.query('SELECT id FROM orders WHERE checkout_token = $1', [token])).rows[0];
    await saveOrderDocument(db, order.id, ctx.user, ctx.settings, provider);
    const done = await useGiftCard(ctx, token, `/acquista/${c.slug}`);
    if (done !== null) return done;
    return startPayment(ctx, token, provider);
  });

  // ---- Pagamento di un ordine (anche link inviato da Mariangela) ----
  async function orderByToken(ctx) {
    if (!TOKEN_RE.test(ctx.params.token)) throw new HttpError(404, 'Link di pagamento non valido.');
    const o = (await db.query(`SELECT o.*, c.title, c.slug, COALESCE((SELECT sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END) FROM payments p WHERE p.order_id = o.id),0)::int AS received
      FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.checkout_token = $1`, [ctx.params.token])).rows[0];
    if (!o) throw new HttpError(404, 'Link di pagamento non valido o scaduto.');
    if (o.user_id && o.user_id !== ctx.user.id) throw new HttpError(403, 'Questo link di pagamento è associato a un altro account.');
    return o;
  }

  async function startPayment(ctx, token, provider) {
    ctx.params.token = token;
    const o = await orderByToken(ctx);
    if (o.status === 'paid') return ctx.redirect(`/paga/${token}`);
    if (o.status === 'cancelled') throw new HttpError(400, 'Questo ordine è stato annullato.');
    if (!o.user_id) { await db.query('UPDATE orders SET user_id = $2 WHERE id = $1 AND user_id IS NULL', [o.id, ctx.user.id]); o.user_id = ctx.user.id; }
    const amount = o.agreed_price_cents - o.received;
    if (amount <= 0) return ctx.redirect(`/paga/${token}`);
    const site = baseUrl(ctx, config);
    try {
      if (provider === 'salone') {
        await db.query(`UPDATE orders SET provider = 'salone', method = 'salone', simulated = false WHERE id = $1`, [o.id]);
        return ctx.redirect(`/paga/${token}/salone`);
      }
      if (provider === 'stripe') {
        const s = await stripeCreateSession(config.payments.stripe, { orderId: o.id, amountCents: amount, title: o.title, email: ctx.user.email,
          successUrl: `${site}/paga/${token}/esito?p=stripe&session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${site}/paga/${token}?annullato=1` });
        await db.query(`UPDATE orders SET provider = 'stripe', method = 'stripe', provider_session = $2, simulated = false WHERE id = $1`, [o.id, s.id]);
        return ctx.redirect(s.url);
      }
      if (provider === 'paypal') {
        const p = await paypalCreateOrder(config.payments.paypal, { orderId: o.id, amountCents: amount, title: o.title,
          returnUrl: `${site}/paga/${token}/esito?p=paypal`, cancelUrl: `${site}/paga/${token}?annullato=1` });
        await db.query(`UPDATE orders SET provider = 'paypal', method = 'paypal', provider_session = $2, simulated = false WHERE id = $1`, [o.id, p.id]);
        return ctx.redirect(p.url);
      }
      if (provider === 'bonifico') {
        await db.query(`UPDATE orders SET provider = 'bonifico', method = 'bonifico', simulated = false WHERE id = $1`, [o.id]);
        if (!o.provider || o.provider !== 'bonifico') {
          const bk = ctx.settings.bank || {};
          await sendTemplate(db, config, ctx.settings, ctx.user.email, 'bankPending', { name: ctx.user.first_name, what: `il corso “${o.title}”`, amount: euro(amount),
            holder: bk.holder || '', iban: String(bk.iban || '').replace(/\s/g, '').toUpperCase(), bankName: bk.bank_name || '', reason: `Ordine ${o.id} - ${o.title}`.slice(0, 120), instructions: bk.instructions || '' });
          await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: 'ordine con bonifico in attesa', who: `${ctx.user.first_name} ${ctx.user.last_name}`, course: o.title, link: `${site}/admin/vendite/${o.id}` });
        }
        return ctx.redirect(`/paga/${token}/bonifico`);
      }
      if (provider === 'simulazione') {
        await db.query(`UPDATE orders SET provider = 'simulazione', method = 'simulazione', simulated = true WHERE id = $1`, [o.id]);
        return ctx.redirect(`/paga/${token}/simulazione`);
      }
    } catch (e) {
      log.error('Avvio pagamento non riuscito', provider, e.message);
      ctx.flashNext('Non è stato possibile avviare il pagamento. Riprova tra poco o scegli un altro metodo.', 'err');
      return ctx.redirect(`/paga/${token}`);
    }
    throw new HttpError(400, 'Metodo di pagamento non disponibile.');
  }

  router.get('/paga/:token', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    if (ctx.user.role !== 'student') throw new HttpError(403, 'Per pagare, accedi all’area allieve.');
    const o = await orderByToken(ctx);
    const due = Math.max(0, o.agreed_price_cents - o.received);
    if (o.status === 'paid' || due === 0) {
      return page(ctx, 'Pagamento completato', html`<h1>Pagamento completato</h1><p>L'ordine per <strong>${o.title}</strong> risulta pagato.${o.simulated ? ' (simulazione)' : ''}</p><p><a class="btn" href="/area">Vai ai tuoi corsi</a></p>`);
    }
    if (o.status === 'cancelled') throw new HttpError(400, 'Questo ordine è stato annullato.');
    const list = providers(ctx);
    page(ctx, 'Pagamento', html`<h1>Pagamento</h1><p class="lead">${o.title}</p>
      ${o.provider === 'salone' ? html`<p class="flash">Pagamento in salone in attesa. Il corso rimane bloccato fino alla conferma dell’Academy. <a href="/paga/${ctx.params.token}/salone">Istruzioni</a></p>` : ''}
      ${ctx.query.annullato ? html`<div class="flash flash-err">Pagamento annullato: nessun addebito. Puoi riprovare quando vuoi.</div>` : ''}
      <div class="price-box"><p class="price-label">Importo da pagare</p><p class="price"><strong>${euro(due)}</strong></p>${o.discount_note ? html`<p class="small">${o.discount_note}</p>` : ''}</div>
      ${list.length ? html`<form method="post" action="/paga/${ctx.params.token}/avvia" class="form">${csrfField(ctx)}
        ${giftField()}
        <fieldset><legend>Metodo di pagamento</legend>${list.map((p, i) => html`<div class="check"><input type="radio" id="p-${p}" name="provider" value="${p}" ${i === 0 ? raw('checked') : ''}><label for="p-${p}">${PROVIDER_LABEL[p]}</label></div>`)}</fieldset>
        <div class="check"><input type="checkbox" id="f-terms" name="terms" value="1" required><label for="f-terms">Ho letto e accetto i <a href="/termini" target="_blank">termini e condizioni di vendita</a>. <span class="req">*</span></label></div>
        <button class="btn">Conferma il metodo e procedi</button></form>` : html`<p>Il pagamento online non è al momento disponibile. Contatta l'Academy.</p>`}`);
  });
  router.post('/paga/:token/avvia', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    if (ctx.user.role !== 'student') throw new HttpError(403, 'Per pagare accedi con un account allieva.');
    if (!rateLimit('checkout:' + ctx.user.id, 15, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    if (ctx.body.terms !== '1') { ctx.flashNext('Per procedere è necessario accettare i termini di vendita.', 'err'); return ctx.redirect(`/paga/${ctx.params.token}`); }
    const provider = providers(ctx).includes(ctx.body.provider) ? ctx.body.provider : null;
    if (!provider) throw new HttpError(400, 'Metodo di pagamento non disponibile.');
    const token = ctx.params.token;
    const o = await orderByToken(ctx);
    if (!o.user_id) {
      await db.query('UPDATE orders SET user_id = $2 WHERE id = $1 AND user_id IS NULL', [o.id, ctx.user.id]);
      await orderByToken(ctx); // Se il link è stato associato nel frattempo, ricontrolla il proprietario.
    }
    await saveOrderDocument(db, o.id, ctx.user, ctx.settings, provider);
    const done = await useGiftCard(ctx, token, `/paga/${token}`);
    if (done !== null) return done;
    return startPayment(ctx, token, provider);
  });

  router.get('/paga/:token/conferma.txt', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    const o = await orderByToken(ctx);
    const doc = (await db.query('SELECT snapshot FROM order_documents WHERE order_id = $1 AND user_id = $2', [o.id, ctx.user.id])).rows[0];
    if (!doc) throw new HttpError(404, 'Conferma non disponibile per questo ordine.');
    ctx.send(confirmationText(doc.snapshot), { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="ordine-${o.id}.txt"` });
  });

  router.get('/paga/:token/salone', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    if (ctx.user.role !== 'student') throw new HttpError(403, 'Accedi con il tuo account allieva.');
    const o = await orderByToken(ctx);
    if (o.status === 'paid') return ctx.redirect('/area/corsi');
    if (['cancelled', 'refunded'].includes(o.status) || o.provider !== 'salone') throw new HttpError(400, 'Ordine non disponibile per il pagamento in salone.');
    page(ctx, 'Pagamento in salone', html`<h1>Ordine ricevuto</h1><p class="lead">${o.title}</p>
      <p class="badge">In attesa del pagamento in salone</p>
      <dl class="dl"><dt>Ordine</dt><dd>${o.id}</dd><dt>Saldo da pagare</dt><dd>${euro(Math.max(0, o.agreed_price_cents - o.received))}</dd>
        <dt>Dove</dt><dd>${BUSINESS.address}</dd></dl>
      <p>Concorda con l’Academy il pagamento in salone. Le lezioni restano bloccate fino a quando l’amministrazione conferma di aver ricevuto il saldo. Non devi comunicare i dati della carta su questa pagina.</p>
      <div class="btn-row"><a class="btn" href="/area/acquisti">I miei acquisti</a><a class="btn btn-outline" href="/contatti">Contatta l’Academy</a></div>
      <p><a href="/paga/${ctx.params.token}/conferma.txt">Scarica e conserva la conferma dell’ordine e le condizioni</a></p>`);
  });

  async function afterPaid(ctx, o, amount, result) {
    if (result.duplicate) return;
    const u = (await db.query('SELECT email, first_name, last_name FROM users WHERE id = $1', [o.user_id])).rows[0];
    if (u && result.status === 'paid') await sendTemplate(db, config, ctx.settings, u.email, 'purchase', { name: u.first_name, course: o.title, amount: euro(o.agreed_price_cents), simulated: o.simulated, method: PROVIDER_LABEL[o.provider] || '', site: baseUrl(ctx, config) });
    await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: o.simulated ? 'vendita online (SIMULAZIONE)' : 'vendita online', who: u ? `${u.first_name} ${u.last_name}` : `ordine #${o.id}`, course: o.title, link: `${baseUrl(ctx, config)}/admin/vendite/${o.id}` });
  }

  function resultPage(ctx, ok, o, msg, cents = 0) {
    if (ok && !o.simulated && cents > 0) (ctx.trackEvents ||= []).push({ type: 'purchase', cents, id: o.id });
    page(ctx, ok ? 'Pagamento completato' : 'Pagamento non completato', ok
      ? html`<h1>Grazie!</h1><p>Il pagamento per <strong>${o.title}</strong> è stato confermato${o.simulated ? ' (SIMULAZIONE: nessun addebito reale)' : ''}.</p><p>${msg}</p><p><a class="btn" href="/area">Vai ai tuoi corsi</a></p>`
      : html`<h1>Pagamento non completato</h1><p>${msg}</p><p><a class="btn" href="/paga/${ctx.params.token}">Riprova</a></p>`, ok ? 200 : 402);
  }

  router.get('/paga/:token/esito', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    const o = await orderByToken(ctx);
    try {
      if (ctx.query.p === 'stripe' && config.payments.stripe) {
        const sid = String(ctx.query.session_id || '');
        if (sid !== o.provider_session) throw new PaymentError('Sessione non corrispondente all\'ordine');
        const s = await stripeGetSession(config.payments.stripe, sid);
        const due = Math.max(0, Number(o.agreed_price_cents) - Number(o.received));
        if (s.status === 'complete' && s.payment_status === 'paid' && String(s.metadata?.order_id) === String(o.id)
          && s.currency === 'eur' && Number(s.amount_total) === due) {
          const r = await recordOnlinePayment(db, { orderId: o.id, provider: 'stripe', providerRef: s.payment_intent || s.id, amountCents: s.amount_total });
          await afterPaid(ctx, o, s.amount_total, r);
          return resultPage(ctx, r.status === 'paid', o, r.status === 'paid' ? 'Il corso è attivo nella tua area allieve.' : 'Il pagamento è registrato; l\'Academy verificherà l\'importo.', r.duplicate ? 0 : s.amount_total);
        }
        return resultPage(ctx, false, o, 'Il pagamento non risulta ancora confermato. Se hai completato il pagamento, attendi qualche minuto e ricarica la pagina.');
      }
      if (ctx.query.p === 'paypal' && config.payments.paypal) {
        const ppId = String(ctx.query.token || '');
        if (ppId !== o.provider_session) throw new PaymentError('Ordine PayPal non corrispondente');
        const cap = await paypalCapture(config.payments.paypal, ppId);
        if (cap.paid && String(cap.customId) === String(o.id)) {
          const r = await recordOnlinePayment(db, { orderId: o.id, provider: 'paypal', providerRef: cap.captureId, amountCents: cap.amountCents });
          await afterPaid(ctx, o, cap.amountCents, r);
          return resultPage(ctx, r.status === 'paid', o, r.status === 'paid' ? 'Il corso è attivo nella tua area allieve.' : 'Il pagamento è registrato; l\'Academy verificherà l\'importo.', r.duplicate ? 0 : cap.amountCents);
        }
        return resultPage(ctx, false, o, 'PayPal non ha confermato il pagamento. Nessun addebito è stato registrato.');
      }
    } catch (e) {
      log.error('Verifica pagamento non riuscita', e.message);
      return resultPage(ctx, false, o, 'Non è stato possibile verificare il pagamento. Se l\'addebito risulta effettuato, contatta l\'Academy: lo verificheremo manualmente.');
    }
    throw new HttpError(400, 'Esito di pagamento non valido.');
  });

  // ---- Bonifico: istruzioni; l'ordine resta in attesa finché l'Academy registra l'incasso ----
  router.get('/paga/:token/bonifico', async (ctx) => {
    if (!ctx.user) return loginFirst(ctx);
    const o = await orderByToken(ctx);
    const bk = ctx.settings.bank || {};
    const due = Math.max(0, o.agreed_price_cents - o.received);
    if (o.status === 'paid' || due === 0) return ctx.redirect(`/paga/${ctx.params.token}`);
    page(ctx, 'Pagamento con bonifico', html`<h1>Pagamento con bonifico</h1><p class="lead">${o.title}</p>
      <dl class="dl"><dt>Importo</dt><dd><strong>${euro(due)}</strong></dd>${bk.holder ? html`<dt>Intestatario</dt><dd>${bk.holder}</dd>` : ''}
        <dt>IBAN</dt><dd><input class="copy" readonly value="${String(bk.iban || '').replace(/\s/g, '').toUpperCase()}" aria-label="IBAN"></dd>${bk.bank_name ? html`<dt>Banca</dt><dd>${bk.bank_name}</dd>` : ''}
        <dt>Causale</dt><dd><input class="copy" readonly value="${`Ordine ${o.id} - ${o.title}`.slice(0, 120)}" aria-label="Causale"></dd></dl>
      ${bk.instructions ? html`<p>${bk.instructions}</p>` : ''}
      <p>Il corso verrà attivato nella tua area allieve appena l'Academy riceverà il bonifico. Puoi chiudere questa pagina: ritrovi queste indicazioni nel link del tuo ordine.</p>
      <p><a class="btn btn-outline" href="/area">Vai alla tua area</a></p>`);
  });

  // ---- Simulatore (solo prove, mai in produzione) ----
  router.get('/paga/:token/simulazione', async (ctx) => {
    if (!config.payments.simulation) throw new HttpError(404, 'Pagina non disponibile.');
    if (!ctx.user) return loginFirst(ctx);
    const o = await orderByToken(ctx);
    page(ctx, 'Simulazione di pagamento', html`<div class="sim-banner">SIMULAZIONE – nessun addebito, nessun dato di pagamento richiesto</div>
      <h1>Simulatore di pagamento</h1><p>Ordine: <strong>${o.title}</strong> – importo ${euro(Math.max(0, o.agreed_price_cents - o.received))}</p>
      <p>Scegli l'esito da simulare per provare il percorso completo (attivazione del corso, email, gestionale).</p>
      <div class="btn-row"><form method="post" action="/paga/${ctx.params.token}/simulazione">${csrfField(ctx)}<button class="btn" name="esito" value="ok">Simula pagamento riuscito</button></form>
      <form method="post" action="/paga/${ctx.params.token}/simulazione">${csrfField(ctx)}<button class="btn btn-outline" name="esito" value="ko">Simula pagamento rifiutato</button></form></div>`);
  });
  router.post('/paga/:token/simulazione', async (ctx) => {
    if (!config.payments.simulation) throw new HttpError(404, 'Pagina non disponibile.');
    if (!ctx.user) return loginFirst(ctx);
    const o = await orderByToken(ctx);
    if (!o.simulated) throw new HttpError(400, 'Questo ordine non è in modalità simulazione.');
    if (ctx.body.esito !== 'ok') return resultPage(ctx, false, o, 'Pagamento rifiutato (simulazione). Nessun addebito.');
    const amount = Math.max(0, o.agreed_price_cents - o.received);
    const r = await recordOnlinePayment(db, { orderId: o.id, provider: 'simulazione', providerRef: `sim-${o.id}-${Date.now()}`, amountCents: amount });
    await afterPaid(ctx, o, amount, r);
    return resultPage(ctx, true, o, 'Il corso è attivo nella tua area allieve (accesso di prova da simulazione).');
  });

  // ---- Webhook Stripe (conferma anche se l'allieva chiude il browser prima del ritorno) ----
  router.post('/pagamenti/webhook/stripe', async (ctx) => {
    const cfg = config.payments.stripe;
    if (!cfg || !cfg.webhookSecret) return ctx.send('disattivato', { 'Content-Type': 'text/plain' }, 404);
    if (!stripeVerifySignature(cfg.webhookSecret, ctx.rawBody || '', ctx.req.headers['stripe-signature'])) return ctx.send('firma non valida', { 'Content-Type': 'text/plain' }, 400);
    let ev; try { ev = JSON.parse(ctx.rawBody); } catch { return ctx.send('json non valido', { 'Content-Type': 'text/plain' }, 400); }
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type) && ev.data?.object?.metadata?.gift_id) {
      await confirmGiftStripe({ db, config, settings: ctx.settings, siteBase: baseUrl(ctx, config) }, ev.data.object);
      return ctx.json({ received: true });
    }
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type)) {
      const s = ev.data?.object || {};
      if (s.metadata?.cart_checkout === 'student_cart') {
        const verified = await stripeGetSession(cfg, String(s.id || ''));
        if (verified.payment_status === 'paid') {
          const payment = await settleStripeCart(db, verified);
          for (let index = 0; index < payment.orders.length; index++) {
            await afterPaid(ctx, payment.orders[index], payment.due?.[index] || 0, payment.results[index]);
          }
        }
        return ctx.json({ received: true });
      }
      const o = (await db.query(`SELECT o.*, c.title FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.id = $1 AND o.provider_session = $2`, [Number(s.metadata?.order_id) || 0, String(s.id || '')])).rows[0];
      const received = o ? Number((await db.query(`SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0)::int AS received
        FROM payments WHERE order_id = $1`, [o.id])).rows[0]?.received || 0) : 0;
      if (o && s.status === 'complete' && s.payment_status === 'paid' && s.currency === 'eur'
        && Number(s.amount_total) === Math.max(0, Number(o.agreed_price_cents) - received)) {
        const r = await recordOnlinePayment(db, { orderId: o.id, provider: 'stripe', providerRef: s.payment_intent || s.id, amountCents: s.amount_total });
        await afterPaid(ctx, o, s.amount_total, r);
      }
    }
    ctx.json({ received: true });
  });
}
