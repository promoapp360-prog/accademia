// Regali: /regala (scelta e dati), /regalo/:token (riepilogo, pagamento, esito), /riscatta (codice della destinataria).
import { HttpError, randomToken } from '../http/core.js';
import { html, raw, euro, dateIt, parseEuroToCents } from '../views/html.js';
import { layout, csrfField } from '../views/layout.js';
import { field, errorSummary } from '../views/components.js';
import { uiIcon } from '../views/icons.js';
import { isEmail, normalizeEmail } from '../services/auth.js';
import { upsertContact, normalizePhone } from '../services/contacts.js';
import { availableProviders, PROVIDER_LABEL, PaymentError, stripeCreateSession, stripeGetSession, paypalCreateOrder, paypalCapture } from '../services/payments.js';
import { sendTemplate, notifyAdmin, baseUrl, templates } from '../services/email.js';
import {
  GiftError, generateCode, giftSettings, giftableCourses, giftByToken, giftByCode, giftProblem, activateGift, afterGiftPaid,
  redeemCourseGift, fullName, deliverDateIt, normalizeCode,
} from '../services/gifts.js';
import { courseCover } from './public.js';

const CSS = ['/static/css/gifts.css?v=3'];
const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const romeIso = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// Anteprima grafica del biglietto (sito): stessa estetica dell'email
export function giftCardVisual({ label = 'Gift card', title = '', value = '', code = 'MB-••••-••••', to = '', small = false } = {}) {
  return html`<div class="gift-visual ${small ? 'is-small' : ''}" aria-hidden="true"><div class="gift-visual-inner">
    <span class="gift-visual-label">${label}</span>
    <span class="gift-visual-brand">Mary Beauty Expert Academy</span>
    ${value ? html`<span class="gift-visual-value">${value}</span>` : ''}
    ${title ? html`<span class="gift-visual-title">${title}</span>` : ''}
    ${to ? html`<span class="gift-visual-to">per ${to}</span>` : ''}
    <span class="gift-visual-code"><small>Codice regalo</small>${code}</span>
  </div></div>`;
}

export async function confirmGiftStripe({ db, config, settings, siteBase = '' }, s) {
  const g = (await db.query('SELECT * FROM gifts WHERE id = $1 AND provider_session = $2', [Number(s.metadata?.gift_id) || 0, String(s.id || '')])).rows[0];
  if (!g || s.payment_status !== 'paid' || s.currency !== 'eur') return null;
  const r = await activateGift(db, { giftId: g.id, provider: 'stripe', providerRef: s.payment_intent || s.id, amountCents: s.amount_total, validityDays: giftSettings(settings).validityDays });
  if (r.activated) await afterGiftPaid(db, config, settings, r.gift, { siteBase });
  return r;
}

export function registerGiftRoutes(router, { db, config, rateLimit, log }) {
  const providers = (ctx) => availableProviders(config, ctx.settings, { salon: false });
  const page = (ctx, title, body, status = 200) => ctx.html(layout(ctx, { title, noindex: true, stylesheets: CSS, body: html`<div class="gift-page">${body}</div>` }), status);

  // ---------------- Pagina "Regala" ----------------
  async function giftForm(ctx, { values = {}, errors = {} } = {}) {
    const gs = giftSettings(ctx.settings);
    if (!gs.enabled) throw new HttpError(404, 'La sezione regali non è al momento disponibile.');
    const courses = await giftableCourses(db);
    const canPay = providers(ctx).length > 0;
    const pre = ctx.query.corso ? courses.find((c) => c.slug === ctx.query.corso) : null;
    const kind = values.kind || (pre ? 'course' : courses.length ? '' : 'card');
    const courseId = String(values.course_id || pre?.id || '');
    const amount = String(values.amount || '');
    const today = romeIso(); const maxDay = romeIso(new Date(Date.now() + 365 * 86400000));
    const err = (k) => (errors[k] ? html`<p class="error" id="f-${k}-err">${errors[k]}</p>` : '');
    const body = html`
      <section class="gift-hero"><div class="wrap gift-hero-inner">
        <div class="gift-hero-text">
          <p class="gift-eyebrow">Idee regalo</p>
          <h1>Regala la bellezza di imparare</h1>
          <p class="lead">Un corso di Mary Beauty Expert Academy o una gift card a tua scelta: il regalo perfetto per chi ama l’estetica e vuole crescere nella professione.</p>
          <ul class="gift-perks">
            <li>${uiIcon('mail', { size: 20 })}<span>Consegna via email, subito o nel giorno che scegli tu</span></li>
            <li>${uiIcon('check', { size: 20 })}<span>Codice personale${gs.validityDays ? ` valido ${gs.validityDays >= 365 && gs.validityDays % 365 === 0 ? `${gs.validityDays / 365 === 1 ? '12 mesi' : `${gs.validityDays / 365} anni`}` : `${gs.validityDays} giorni`}` : ' senza scadenza'}</span></li>
            <li>${uiIcon('lock', { size: 20 })}<span>Pagamento sicuro${canPay ? html` con ${providers(ctx).filter((p) => p !== 'simulazione').map((p) => ({ stripe: 'carta', paypal: 'PayPal', bonifico: 'bonifico' })[p]).join(', ') || 'i metodi attivi'}` : ''}</span></li>
          </ul>
        </div>
        ${giftCardVisual({ label: 'Un regalo per te', title: 'Un corso tutto per te', code: 'MB-••••-••••' })}
      </div></section>
      <section class="wrap gift-main">
        ${!canPay ? html`<div class="flash flash-err">Il pagamento online non è ancora attivo: puoi preparare il regalo e ti contatteremo noi, oppure <a href="/contatti">scrivici</a>.</div>` : ''}
        ${errorSummary(errors)}
        <form method="post" action="/regala" class="form gift-form" novalidate>${csrfField(ctx)}
          ${values.token ? html`<input type="hidden" name="token" value="${values.token}">` : ''}
          <div class="gift-step"><h2><span class="gift-num"></span>Cosa vuoi regalare?</h2>
            <div class="gift-options ${errors.kind ? 'has-error' : ''}" role="radiogroup" aria-label="Cosa vuoi regalare">
              ${courses.map((c) => html`<label class="gift-option">
                <input type="radio" name="choice" value="course:${c.id}" ${kind === 'course' && courseId === String(c.id) ? raw('checked') : ''}>
                <span class="gift-option-card">
                  ${courseCover(c) ? html`<img src="${courseCover(c)}" alt="" loading="lazy" width="320" height="200">` : html`<span class="gift-option-ph">${uiIcon('gift', { size: 32 })}</span>`}
                  <span class="gift-option-body"><span class="gift-option-kicker">${c.is_bundle ? 'Percorso completo' : 'Corso online'}${c.price ? '' : ' · su richiesta'}</span><strong>${c.title}</strong>${c.subtitle ? html`<span class="gift-option-sub">${c.subtitle}</span>` : ''}</span>
                </span></label>`)}
              <label class="gift-option gift-option-card-choice">
                <input type="radio" name="choice" value="card" ${kind === 'card' ? raw('checked') : ''}>
                <span class="gift-option-card is-card">
                  <span class="gift-option-giftcard" aria-hidden="true"><span class="gift-mini"><span class="gift-mini-label">Gift card</span><span class="gift-mini-brand">Mary Beauty</span><span class="gift-mini-value">€</span></span></span>
                  <span class="gift-option-body"><span class="gift-option-kicker">Libera scelta</span><strong>Gift card</strong><span class="gift-option-sub">Scegli tu l’importo: sarà lei a decidere il corso.</span></span>
                </span></label>
            </div>${err('kind')}
            ${courses.length ? html`<p class="small">Il prezzo del corso scelto compare nel riepilogo, dopo l’inserimento dei tuoi dati. Per i corsi “su richiesta” ti contatteremo noi con il prezzo e il link per pagare.</p>` : ''}
          </div>

          <div class="gift-step gift-step-amount"><h2><span class="gift-num"></span>Importo della gift card</h2>
            <p class="small gift-only-card">Compila solo se hai scelto la gift card.</p>
            <div class="gift-amounts ${errors.amount ? 'has-error' : ''}" role="radiogroup" aria-label="Importo">
              ${gs.amounts.map((a) => html`<label class="gift-chip"><input type="radio" name="amount" value="${a}" ${amount === String(a) ? raw('checked') : ''}><span>${euro(a * 100).replace(',00', '')}</span></label>`)}
              <label class="gift-chip gift-chip-other"><input type="radio" name="amount" value="altro" ${amount === 'altro' ? raw('checked') : ''}><span>Altro importo</span></label>
            </div>
            <div class="field gift-custom ${errors.amount ? 'has-error' : ''}"><label for="f-amount_custom">Importo libero (da ${euro(gs.min * 100)} a ${euro(gs.max * 100)})</label>
              <input id="f-amount_custom" name="amount_custom" inputmode="decimal" placeholder="es. 120" value="${values.amount_custom || ''}"></div>${err('amount')}
          </div>

          <div class="gift-step"><h2><span class="gift-num"></span>I tuoi dati</h2>
            <div class="grid2">
              ${field('buyer_first_name', 'Nome', { value: values.buyer_first_name, error: errors.buyer_first_name, required: true, autocomplete: 'given-name' })}
              ${field('buyer_last_name', 'Cognome', { value: values.buyer_last_name, error: errors.buyer_last_name, required: true, autocomplete: 'family-name' })}
              ${field('buyer_email', 'Email', { type: 'email', value: values.buyer_email, error: errors.buyer_email, required: true, autocomplete: 'email' })}
              ${field('buyer_phone', 'Cellulare', { type: 'tel', value: values.buyer_phone, error: errors.buyer_phone, required: true, autocomplete: 'tel' })}
            </div>
            <p class="small">Ti invieremo la conferma del pagamento e ti avviseremo quando il regalo sarà consegnato.</p>
          </div>

          <div class="gift-step"><h2><span class="gift-num"></span>A chi è destinato</h2>
            <div class="grid2">
              ${field('recipient_first_name', 'Nome', { value: values.recipient_first_name, error: errors.recipient_first_name, required: true, autocomplete: 'off' })}
              ${field('recipient_last_name', 'Cognome', { value: values.recipient_last_name, error: errors.recipient_last_name, autocomplete: 'off' })}
              ${field('recipient_email', 'Email della destinataria', { type: 'email', value: values.recipient_email, error: errors.recipient_email, required: true, autocomplete: 'off' })}
              ${field('recipient_email2', 'Ripeti l’email', { type: 'email', value: values.recipient_email2, error: errors.recipient_email2, required: true, autocomplete: 'off' })}
            </div>
            <div class="field ${errors.message ? 'has-error' : ''}"><label for="f-message">Il tuo messaggio (facoltativo)</label>
              <textarea id="f-message" name="message" rows="4" maxlength="400" placeholder="Es. Buon compleanno! Questo è per il tuo nuovo inizio.">${values.message || ''}</textarea>
              <p class="help small">Comparirà nell’email del regalo. Massimo 400 caratteri.</p>${err('message')}</div>
            <div class="field ${errors.deliver_on ? 'has-error' : ''}"><label for="f-deliver_on">Quando vuoi che lo riceva?</label>
              <input id="f-deliver_on" name="deliver_on" type="date" min="${today}" max="${maxDay}" value="${values.deliver_on || ''}">
              <p class="help small">Lascia vuoto per inviarlo subito dopo il pagamento, oppure scegli una data (es. il giorno del compleanno).</p>${err('deliver_on')}</div>
          </div>

          <div class="gift-step gift-step-last">
            <div class="hp" aria-hidden="true"><label>Lascia vuoto<input name="website" tabindex="-1" autocomplete="off"></label></div>
            <div class="check ${errors.privacy ? 'has-error' : ''}"><input type="checkbox" id="f-privacy" name="privacy" value="1" ${values.privacy ? raw('checked') : ''} required>
              <label for="f-privacy">Dichiaro di aver preso visione dell'<a href="/privacy" target="_blank">informativa sulla privacy</a> e di avere il consenso della destinataria a comunicare il suo indirizzo email per la consegna del regalo. <span class="req">*</span></label>${err('privacy')}</div>
            <div class="check"><input type="checkbox" id="f-marketing" name="marketing" value="1" ${values.marketing ? raw('checked') : ''}><label for="f-marketing">Acconsento a ricevere comunicazioni promozionali (facoltativo).</label></div>
            <button class="btn btn-block">Continua al riepilogo ${uiIcon('arrow-right', { size: 18 })}</button>
          </div>
        </form>
        <aside class="gift-faq">
          <h2>Domande frequenti</h2>
          <details><summary>Come riceve il regalo?</summary><p>Riceve un’email elegante con il tuo messaggio, il codice personale e il pulsante per riscattarlo. Puoi scegliere la data di consegna.</p></details>
          <details><summary>Come si usa la gift card?</summary><p>Al momento dell’acquisto di un corso si inserisce il codice: l’importo viene scalato dal totale e l’eventuale credito residuo resta disponibile per un altro acquisto.</p></details>
          <details><summary>E se ha già un account?</summary><p>Nessun problema: accede con le sue credenziali e riscatta il codice. Se non è ancora registrata crea l’account in un minuto.</p></details>
          <details><summary>Ho un codice regalo</summary><p><a href="/riscatta">Vai alla pagina “Riscatta un regalo”</a>.</p></details>
        </aside>
      </section>`;
    ctx.html(layout(ctx, { title: 'Regala un corso o una gift card', description: 'Regala un corso di laminazione ciglia e sopracciglia o una gift card di Mary Beauty Expert Academy, con consegna via email nel giorno che preferisci.', stylesheets: CSS, body }), Object.keys(errors).length ? 422 : 200);
  }

  router.get('/regala', async (ctx) => {
    // "Modifica i dati" dal riepilogo: precompila con il regalo non ancora pagato
    const g = ctx.query.modifica ? await giftByToken(db, ctx.query.modifica) : null;
    if (g && g.status === 'pending') {
      return giftForm(ctx, { values: { token: g.checkout_token, kind: g.kind, course_id: g.course_id, amount: g.kind === 'card' ? (giftSettings(ctx.settings).amounts.includes(g.amount_cents / 100) ? String(g.amount_cents / 100) : 'altro') : '',
        amount_custom: g.kind === 'card' && !giftSettings(ctx.settings).amounts.includes(g.amount_cents / 100) ? String(g.amount_cents / 100).replace('.', ',') : '',
        buyer_first_name: g.buyer_first_name, buyer_last_name: g.buyer_last_name, buyer_email: g.buyer_email, buyer_phone: g.buyer_phone,
        recipient_first_name: g.recipient_first_name, recipient_last_name: g.recipient_last_name, recipient_email: g.recipient_email, recipient_email2: g.recipient_email,
        message: g.message, deliver_on: g.deliver_on ? deliverDateIt(g.deliver_on).split('/').reverse().join('-') : '', privacy: true } });
    }
    return giftForm(ctx);
  });

  router.post('/regala', async (ctx) => {
    if (!rateLimit('gift:' + ctx.ip, 10, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const gs = giftSettings(ctx.settings);
    if (!gs.enabled) throw new HttpError(404, 'La sezione regali non è al momento disponibile.');
    const b = ctx.body; const errors = {};
    const choice = String(b.choice || '');
    const kind = choice === 'card' ? 'card' : choice.startsWith('course:') ? 'course' : '';
    const v = {
      kind, course_id: kind === 'course' ? choice.slice(7) : '', amount: clip(b.amount, 10), amount_custom: clip(b.amount_custom, 12),
      buyer_first_name: clip(b.buyer_first_name, 80), buyer_last_name: clip(b.buyer_last_name, 80), buyer_email: normalizeEmail(b.buyer_email), buyer_phone: clip(b.buyer_phone, 40),
      recipient_first_name: clip(b.recipient_first_name, 80), recipient_last_name: clip(b.recipient_last_name, 80),
      recipient_email: normalizeEmail(b.recipient_email), recipient_email2: normalizeEmail(b.recipient_email2),
      message: String(b.message || '').replace(/\r/g, '').trim().slice(0, 400), deliver_on: clip(b.deliver_on, 10),
      privacy: b.privacy === '1', marketing: b.marketing === '1', token: /^[\w-]{30,60}$/.test(b.token || '') ? b.token : '',
    };
    let course = null; let amountCents = 0;
    if (!kind) errors.kind = 'Scegli un corso oppure la gift card.';
    if (kind === 'course') {
      course = (await giftableCourses(db)).find((c) => String(c.id) === v.course_id);
      if (!course) errors.kind = 'Il corso scelto non è disponibile come regalo.';
      else amountCents = course.price; // null = prezzo su richiesta
    }
    if (kind === 'card') {
      if (v.amount && v.amount !== 'altro' && gs.amounts.includes(Number(v.amount))) amountCents = Number(v.amount) * 100;
      else {
        const c = parseEuroToCents(v.amount_custom);
        if (c === null) errors.amount = 'Scegli un importo o scrivi l’importo libero.';
        else if (Number.isNaN(c) || c < gs.min * 100 || c > gs.max * 100) errors.amount = `L’importo deve essere compreso tra ${euro(gs.min * 100)} e ${euro(gs.max * 100)}.`;
        else { amountCents = c; v.amount = 'altro'; }
      }
    }
    if (!v.buyer_first_name) errors.buyer_first_name = 'Inserisci il tuo nome.';
    if (!v.buyer_last_name) errors.buyer_last_name = 'Inserisci il tuo cognome.';
    if (!isEmail(v.buyer_email)) errors.buyer_email = 'Inserisci un indirizzo email valido.';
    if (normalizePhone(v.buyer_phone).length < 6) errors.buyer_phone = 'Inserisci un numero di telefono valido.';
    if (!v.recipient_first_name) errors.recipient_first_name = 'Inserisci il nome della destinataria.';
    if (!isEmail(v.recipient_email)) errors.recipient_email = 'L’email della destinataria è indispensabile per consegnare il regalo.';
    else if (v.recipient_email !== v.recipient_email2) errors.recipient_email2 = 'Le due email non coincidono.';
    if (v.deliver_on) {
      const today = romeIso(); const max = romeIso(new Date(Date.now() + 366 * 86400000));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.deliver_on) || Number.isNaN(Date.parse(v.deliver_on))) errors.deliver_on = 'Data non valida.';
      else if (v.deliver_on < today) errors.deliver_on = 'Scegli oggi o una data futura.';
      else if (v.deliver_on > max) errors.deliver_on = 'Puoi programmare la consegna al massimo entro un anno.';
      if (v.deliver_on === today) v.deliver_on = '';
    }
    if (!v.privacy) errors.privacy = 'Per proseguire è necessario prendere visione dell’informativa privacy.';
    if (b.website) errors._bot = 'Richiesta non valida.';
    if (Object.keys(errors).length) return giftForm(ctx, { values: { ...v, course_id: v.course_id }, errors });

    const site = baseUrl(ctx, config);
    const token = await db.tx(async (c) => {
      const { id: contactId } = await upsertContact(c, { first_name: v.buyer_first_name, last_name: v.buyer_last_name, email: v.buyer_email, phone: v.buyer_phone, privacy: true, marketing: v.marketing },
        { dedupe: ctx.settings.price_unlock?.dedupe, source: '/regala', campaign: clip(ctx.query.utm_campaign, 120) });
      const data = [kind, kind === 'course' ? course.id : null, amountCents, contactId, v.buyer_first_name, v.buyer_last_name, v.buyer_email, v.buyer_phone,
        v.recipient_first_name, v.recipient_last_name, v.recipient_email, v.message, v.deliver_on || null];
      if (v.token) {
        const r = await c.query(`UPDATE gifts SET kind=$1, course_id=$2, amount_cents=$3, buyer_contact_id=$4, buyer_first_name=$5, buyer_last_name=$6, buyer_email=$7, buyer_phone=$8,
            recipient_first_name=$9, recipient_last_name=$10, recipient_email=$11, message=$12, deliver_on=$13, provider = '', provider_session = '', updated_at = now()
          WHERE checkout_token = $14 AND status = 'pending' RETURNING checkout_token`, [...data, v.token]);
        if (r.rowCount) return v.token;
      }
      const tok = randomToken(32);
      for (let i = 0; ; i++) {
        try {
          await c.query('SAVEPOINT gift_code');
          await c.query(`INSERT INTO gifts(kind, course_id, amount_cents, buyer_contact_id, buyer_first_name, buyer_last_name, buyer_email, buyer_phone,
              recipient_first_name, recipient_last_name, recipient_email, message, deliver_on, code, checkout_token, site_base)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [...data, generateCode(), tok, site]);
          break;
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT gift_code');
          if (i >= 4 || !/gifts_code_key/.test(String(e.message) + String(e.constraint || ''))) throw e;
        }
      }
      await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, message) VALUES ($1,'gift',$2,'/regala',$3)`,
        [contactId, kind === 'course' ? course.id : null, `Regalo per ${fullName(v.recipient_first_name, v.recipient_last_name)} (${v.recipient_email}): ${kind === 'course' ? course.title : `gift card ${euro(amountCents)}`}`]);
      return tok;
    });
    if (kind === 'course' && !amountCents) {
      // richiesta di regalo per un corso senza prezzo pubblico: avviso a Mariangela e conferma a chi regala
      const g = await giftByToken(db, token);
      if (!v.token) {
        await sendTemplate(db, config, ctx.settings, v.buyer_email, 'giftRequested', { name: v.buyer_first_name, course: course.title, to: fullName(v.recipient_first_name, v.recipient_last_name) });
        await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: 'richiesta di regalo (prezzo da definire)', who: fullName(v.buyer_first_name, v.buyer_last_name), course: course.title, link: `${site}/admin/regali/${g.id}` });
      }
    }
    ctx.redirect(`/regalo/${token}`);
  });

  // ---------------- Riepilogo e pagamento ----------------
  async function giftOr404(ctx) {
    const g = await giftByToken(db, ctx.params.token);
    if (!g) throw new HttpError(404, 'Regalo non trovato o link non valido.');
    return g;
  }
  const what = (g) => (g.kind === 'course' ? g.course_title : `Gift card da ${euro(g.amount_cents)}`);
  const visualFor = (g, code) => giftCardVisual({ label: g.kind === 'course' ? 'Corso in regalo' : 'Gift card', title: g.kind === 'course' ? g.course_title : '', value: g.kind === 'card' ? euro(g.amount_cents) : '', code, to: g.recipient_first_name });

  function summary(g) {
    return html`<dl class="gift-dl">
      <dt>Regalo</dt><dd>${what(g)}</dd>
      <dt>Per</dt><dd>${fullName(g.recipient_first_name, g.recipient_last_name)}<br><span class="small">${g.recipient_email}</span></dd>
      <dt>Consegna</dt><dd>${g.deliver_on ? `Il ${deliverDateIt(g.deliver_on)}` : 'Subito dopo il pagamento'}</dd>
      <dt>Da</dt><dd>${fullName(g.buyer_first_name, g.buyer_last_name)}<br><span class="small">${g.buyer_email}</span></dd>
      ${g.message ? html`<dt>Messaggio</dt><dd class="gift-msg">“${g.message}”</dd>` : ''}
    </dl>`;
  }

  router.get('/regalo/:token', async (ctx) => {
    const g = await giftOr404(ctx);
    if (g.status !== 'pending') {
      const sent = Boolean(g.sent_at);
      return page(ctx, 'Il tuo regalo', html`<section class="wrap gift-done">
        ${visualFor(g, 'MB-••••-••••')}
        <div><p class="gift-eyebrow">${g.status === 'cancelled' ? 'Regalo annullato' : 'Grazie!'}</p>
        <h1>${g.status === 'cancelled' ? 'Questo regalo è stato annullato' : sent ? 'Il regalo è stato consegnato' : 'Il regalo è pronto'}</h1>
        ${g.status !== 'cancelled' ? html`<p class="lead">${sent ? html`Abbiamo inviato il regalo a <strong>${g.recipient_email}</strong>.` : html`Lo consegneremo a <strong>${g.recipient_email}</strong> il ${deliverDateIt(g.deliver_on)}.`}${g.simulated ? ' (SIMULAZIONE: nessun addebito reale)' : ''}</p>` : ''}
        ${summary(g)}
        <div class="btn-row"><a class="btn" href="/corsi">Scopri i corsi</a><a class="btn btn-outline" href="/regala">Fai un altro regalo</a></div></div></section>`);
    }
    const list = providers(ctx);
    const sim = list.includes('simulazione');
    page(ctx, 'Riepilogo del regalo', html`<section class="wrap gift-checkout">
      <div class="gift-checkout-preview">
        <p><a href="/regala?modifica=${g.checkout_token}">${uiIcon('arrow-left')} Modifica i dati</a></p>
        <p class="gift-eyebrow">Riepilogo</p><h1>Il tuo regalo</h1>
        ${visualFor(g, 'MB-••••-••••')}
        ${summary(g)}
        <p><a href="/regalo/${g.checkout_token}/anteprima" target="_blank" rel="noopener">${uiIcon('mail')} Guarda l’anteprima dell’email che riceverà</a></p>
      </div>
      <div class="gift-checkout-pay">
        ${ctx.query.annullato ? html`<div class="flash flash-err">Pagamento annullato: nessun addebito. Puoi riprovare quando vuoi.</div>` : ''}
        ${sim && g.amount_cents ? html`<div class="flash flash-err">Modalità di prova attiva: puoi usare la simulazione, nessun addebito reale.</div>` : ''}
        ${!g.amount_cents ? html`<div class="price-box"><p class="price-label">Prezzo su richiesta</p><p class="price gift-req"><strong>Richiesta inviata</strong></p>
          <p class="small">Abbiamo ricevuto la tua richiesta. Mariangela ti scriverà a ${g.buyer_email} con il prezzo del corso e il link per completare il regalo.</p></div>
          <p class="small">Il regalo verrà consegnato a ${g.recipient_email} dopo il pagamento${g.deliver_on ? `, il ${deliverDateIt(g.deliver_on)} o appena possibile se successivo` : ''}.</p>` : html`
        <div class="price-box"><p class="price-label">Totale</p><p class="price"><strong>${euro(g.amount_cents)}</strong></p><p class="small">${g.kind === 'course' ? 'Prezzo del corso, accesso incluso.' : 'Il valore della gift card corrisponde all’importo pagato.'}</p></div>
        ${list.length ? html`<form method="post" action="/regalo/${g.checkout_token}/paga" class="form">${csrfField(ctx)}
          <fieldset><legend>Metodo di pagamento</legend>${list.map((p, i) => html`<div class="check"><input type="radio" id="p-${p}" name="provider" value="${p}" ${i === 0 ? raw('checked') : ''}><label for="p-${p}">${PROVIDER_LABEL[p]}</label></div>`)}</fieldset>
          <div class="check"><input type="checkbox" id="f-terms" name="terms" value="1" required><label for="f-terms">Ho letto e accetto i <a href="/termini" target="_blank">termini e condizioni di vendita</a>. <span class="req">*</span></label></div>
          <button class="btn btn-block">Paga e prepara il regalo</button></form>`
    : html`<p>Il pagamento online non è al momento disponibile. Abbiamo ricevuto i tuoi dati: <a href="/contatti">contattaci</a> per completare il regalo.</p>`}
        <p class="small">${g.deliver_on ? `Il regalo verrà inviato il ${deliverDateIt(g.deliver_on)}.` : 'Il regalo viene inviato appena il pagamento è confermato.'} Riceverai una conferma all’indirizzo ${g.buyer_email}.</p>`}
      </div></section>`);
  });

  // Anteprima dell'email che riceverà la destinataria (codice nascosto)
  router.get('/regalo/:token/anteprima', async (ctx) => {
    const g = await giftOr404(ctx);
    const t = templates.giftReceived(ctx.settings, { name: g.recipient_first_name, from: g.buyer_first_name, kind: g.kind, course: g.course_title,
      value: euro(g.amount_cents), code: 'MB-••••-••••', message: g.message, until: g.expires_at ? dateIt(g.expires_at) : '', redeemUrl: '#' }, { logoSrc: '/static/img/logo-192.jpg' });
    ctx.res.setHeader('X-Robots-Tag', 'noindex');
    ctx.send(t.html, { 'Content-Type': 'text/html; charset=utf-8' });
  });

  async function startGiftPayment(ctx, g, provider) {
    const site = baseUrl(ctx, config);
    const tok = g.checkout_token;
    const title = g.kind === 'course' ? `Regalo – ${g.course_title}` : `Gift card ${euro(g.amount_cents)}`;
    try {
      if (provider === 'stripe') {
        const s = await stripeCreateSession(config.payments.stripe, { orderId: `G${g.id}`, amountCents: g.amount_cents, title, email: g.buyer_email, metadata: { gift_id: String(g.id) },
          successUrl: `${site}/regalo/${tok}/esito?p=stripe&session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${site}/regalo/${tok}?annullato=1` });
        await db.query(`UPDATE gifts SET provider = 'stripe', provider_session = $2, simulated = false WHERE id = $1`, [g.id, s.id]);
        return ctx.redirect(s.url);
      }
      if (provider === 'paypal') {
        const p = await paypalCreateOrder(config.payments.paypal, { orderId: `G${g.id}`, amountCents: g.amount_cents, title,
          returnUrl: `${site}/regalo/${tok}/esito?p=paypal`, cancelUrl: `${site}/regalo/${tok}?annullato=1` });
        await db.query(`UPDATE gifts SET provider = 'paypal', provider_session = $2, simulated = false WHERE id = $1`, [g.id, p.id]);
        return ctx.redirect(p.url);
      }
      if (provider === 'bonifico') {
        const first = g.provider !== 'bonifico';
        await db.query(`UPDATE gifts SET provider = 'bonifico', simulated = false WHERE id = $1`, [g.id]);
        if (first) {
          const bk = ctx.settings.bank || {};
          await sendTemplate(db, config, ctx.settings, g.buyer_email, 'bankPending', { name: g.buyer_first_name, what: `di regalare ${g.kind === 'course' ? `il corso “${g.course_title}”` : `una gift card da ${euro(g.amount_cents)}`}`, amount: euro(g.amount_cents),
            holder: bk.holder || '', iban: String(bk.iban || '').replace(/\s/g, '').toUpperCase(), bankName: bk.bank_name || '', reason: `Regalo ${g.id} - ${fullName(g.buyer_first_name, g.buyer_last_name)}`.slice(0, 120), instructions: bk.instructions || '' });
          await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: 'regalo con bonifico in attesa', who: fullName(g.buyer_first_name, g.buyer_last_name), course: what(g), link: `${site}/admin/regali/${g.id}` });
        }
        return ctx.redirect(`/regalo/${tok}/bonifico`);
      }
      if (provider === 'simulazione') {
        await db.query(`UPDATE gifts SET provider = 'simulazione', simulated = true WHERE id = $1`, [g.id]);
        return ctx.redirect(`/regalo/${tok}/simulazione`);
      }
    } catch (e) {
      log.error('Avvio pagamento regalo non riuscito', provider, e.message);
      ctx.flashNext('Non è stato possibile avviare il pagamento. Riprova tra poco o scegli un altro metodo.', 'err');
      return ctx.redirect(`/regalo/${tok}`);
    }
    throw new HttpError(400, 'Metodo di pagamento non disponibile.');
  }

  router.post('/regalo/:token/paga', async (ctx) => {
    if (!rateLimit('giftpay:' + ctx.ip, 15, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const g = await giftOr404(ctx);
    if (g.status !== 'pending' || !g.amount_cents) return ctx.redirect(`/regalo/${g.checkout_token}`);
    if (ctx.body.terms !== '1') { ctx.flashNext('Per procedere è necessario accettare i termini di vendita.', 'err'); return ctx.redirect(`/regalo/${g.checkout_token}`); }
    const provider = providers(ctx).includes(ctx.body.provider) ? ctx.body.provider : null;
    if (!provider) { ctx.flashNext('Scegli un metodo di pagamento.', 'err'); return ctx.redirect(`/regalo/${g.checkout_token}`); }
    return startGiftPayment(ctx, g, provider);
  });

  async function finish(ctx, g, r) {
    if (r.activated) await afterGiftPaid(db, config, ctx.settings, r.gift, { siteBase: baseUrl(ctx, config) });
    if (r.activated && !r.gift.simulated) (ctx.trackEvents ||= []).push({ type: 'purchase', cents: r.gift.amount_cents, id: `G${g.id}` });
    if (r.underpaid) return failPage(ctx, g, 'L’importo ricevuto non corrisponde al totale: l’Academy verificherà il pagamento e ti contatterà.');
    return ctx.redirect(`/regalo/${g.checkout_token}`);
  }
  function failPage(ctx, g, msg) {
    return page(ctx, 'Pagamento non completato', html`<section class="wrap narrow block"><h1>Pagamento non completato</h1><p>${msg}</p><p><a class="btn" href="/regalo/${g.checkout_token}">Riprova</a></p></section>`, 402);
  }

  router.get('/regalo/:token/esito', async (ctx) => {
    const g = await giftOr404(ctx);
    if (g.status !== 'pending') return ctx.redirect(`/regalo/${g.checkout_token}`);
    const validityDays = giftSettings(ctx.settings).validityDays;
    try {
      if (ctx.query.p === 'stripe' && config.payments.stripe) {
        const sid = String(ctx.query.session_id || '');
        if (sid !== g.provider_session) throw new PaymentError('Sessione non corrispondente al regalo');
        const s = await stripeGetSession(config.payments.stripe, sid);
        if (s.payment_status === 'paid' && String(s.metadata?.gift_id) === String(g.id) && s.currency === 'eur') {
          return finish(ctx, g, await activateGift(db, { giftId: g.id, provider: 'stripe', providerRef: s.payment_intent || s.id, amountCents: s.amount_total, validityDays }));
        }
        return failPage(ctx, g, 'Il pagamento non risulta ancora confermato. Se hai completato il pagamento, attendi qualche minuto e ricarica la pagina.');
      }
      if (ctx.query.p === 'paypal' && config.payments.paypal) {
        const ppId = String(ctx.query.token || '');
        if (ppId !== g.provider_session) throw new PaymentError('Ordine PayPal non corrispondente');
        const cap = await paypalCapture(config.payments.paypal, ppId);
        if (cap.paid && String(cap.customId) === `G${g.id}`) {
          return finish(ctx, g, await activateGift(db, { giftId: g.id, provider: 'paypal', providerRef: cap.captureId, amountCents: cap.amountCents, validityDays }));
        }
        return failPage(ctx, g, 'PayPal non ha confermato il pagamento. Nessun addebito è stato registrato.');
      }
    } catch (e) {
      log.error('Verifica pagamento regalo non riuscita', e.message);
      return failPage(ctx, g, 'Non è stato possibile verificare il pagamento. Se l’addebito risulta effettuato, contatta l’Academy: lo verificheremo manualmente.');
    }
    throw new HttpError(400, 'Esito di pagamento non valido.');
  });

  router.get('/regalo/:token/bonifico', async (ctx) => {
    const g = await giftOr404(ctx);
    if (g.status !== 'pending' || !g.amount_cents) return ctx.redirect(`/regalo/${g.checkout_token}`);
    const bk = ctx.settings.bank || {};
    page(ctx, 'Pagamento con bonifico', html`<section class="wrap narrow block"><p class="gift-eyebrow">Quasi fatto</p><h1>Pagamento con bonifico</h1><p class="lead">${what(g)} per ${g.recipient_first_name}</p>
      <dl class="dl"><dt>Importo</dt><dd><strong>${euro(g.amount_cents)}</strong></dd>${bk.holder ? html`<dt>Intestatario</dt><dd>${bk.holder}</dd>` : ''}
        <dt>IBAN</dt><dd><input class="copy" readonly value="${String(bk.iban || '').replace(/\s/g, '').toUpperCase()}" aria-label="IBAN"></dd>${bk.bank_name ? html`<dt>Banca</dt><dd>${bk.bank_name}</dd>` : ''}
        <dt>Causale</dt><dd><input class="copy" readonly value="${`Regalo ${g.id} - ${fullName(g.buyer_first_name, g.buyer_last_name)}`.slice(0, 120)}" aria-label="Causale"></dd></dl>
      ${bk.instructions ? html`<p>${bk.instructions}</p>` : ''}
      <p>Ti abbiamo inviato questi dati anche via email. Appena l’Academy riceverà il bonifico il regalo verrà ${g.deliver_on ? `consegnato il ${deliverDateIt(g.deliver_on)} (o appena registrato il pagamento, se successivo)` : 'consegnato'} a ${g.recipient_email}.</p>
      <p><a class="btn btn-outline" href="/">Torna al sito</a></p></section>`);
  });

  router.get('/regalo/:token/simulazione', async (ctx) => {
    if (!config.payments.simulation) throw new HttpError(404, 'Pagina non disponibile.');
    const g = await giftOr404(ctx);
    if (g.status !== 'pending') return ctx.redirect(`/regalo/${g.checkout_token}`);
    page(ctx, 'Simulazione di pagamento', html`<section class="wrap narrow block"><div class="sim-banner">SIMULAZIONE – nessun addebito, nessun dato di pagamento richiesto</div>
      <h1>Simulatore di pagamento</h1><p>Regalo: <strong>${what(g)}</strong> – importo ${euro(g.amount_cents)}</p>
      <div class="btn-row"><form method="post" action="/regalo/${g.checkout_token}/simulazione">${csrfField(ctx)}<button class="btn" name="esito" value="ok">Simula pagamento riuscito</button></form>
      <form method="post" action="/regalo/${g.checkout_token}/simulazione">${csrfField(ctx)}<button class="btn btn-outline" name="esito" value="ko">Simula pagamento rifiutato</button></form></div></section>`);
  });
  router.post('/regalo/:token/simulazione', async (ctx) => {
    if (!config.payments.simulation) throw new HttpError(404, 'Pagina non disponibile.');
    const g = await giftOr404(ctx);
    if (!g.simulated || g.status !== 'pending' || !g.amount_cents) throw new HttpError(400, 'Questo regalo non è in modalità simulazione.');
    if (ctx.body.esito !== 'ok') return failPage(ctx, g, 'Pagamento rifiutato (simulazione). Nessun addebito.');
    return finish(ctx, g, await activateGift(db, { giftId: g.id, provider: 'simulazione', providerRef: `sim-g${g.id}-${Date.now()}`, amountCents: g.amount_cents, validityDays: giftSettings(ctx.settings).validityDays }));
  });

  // ---------------- Riscatto (destinataria) ----------------
  async function redeemPage(ctx, { error = '', code = '' } = {}) {
    const raw0 = code || String(ctx.query.codice || '');
    let g = null; let problem = error;
    if (raw0 && !problem) {
      if (!rateLimit('redeem-look:' + ctx.ip, 30, 10 * 60_000)) throw new HttpError(429, 'Troppi tentativi. Riprova tra qualche minuto.');
      g = await giftByCode(db, raw0);
      problem = giftProblem(g);
      if (problem) g = null;
    }
    const norm = normalizeCode(raw0) || raw0;
    const next = encodeURIComponent(`/riscatta?codice=${norm}`);
    const isStudent = ctx.user?.role === 'student';
    page(ctx, 'Riscatta un regalo', html`<section class="wrap gift-redeem">
      <div class="gift-redeem-text">
        <p class="gift-eyebrow">Hai ricevuto un regalo?</p><h1>Riscatta il tuo regalo</h1>
        <p class="lead">Inserisci il codice che trovi nell’email: un corso si attiva subito nella tua area allieve, una gift card si usa al momento dell’acquisto.</p>
        ${problem ? html`<div class="flash flash-err" role="alert">${problem}</div>` : ''}
        <form method="get" action="/riscatta" class="form gift-code-form"><div class="field"><label for="f-codice">Codice regalo</label>
          <input id="f-codice" name="codice" value="${norm}" placeholder="MB-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" required></div>
          <button class="btn">Verifica il codice</button></form>
      </div>
      <div class="gift-redeem-card">
        ${g ? html`${visualFor(g, g.code)}
          <div class="gift-redeem-info">
            ${g.kind === 'course' ? html`
              <h2>${g.course_title}</h2><p>Un regalo di <strong>${g.buyer_first_name}</strong>${g.expires_at ? html`, da attivare entro il ${dateIt(g.expires_at)}` : ''}.</p>
              ${isStudent ? html`<form method="post" action="/riscatta">${csrfField(ctx)}<input type="hidden" name="codice" value="${g.code}"><button class="btn btn-block">Attiva il corso sul mio account</button></form>
                <p class="small">Il corso verrà attivato sull’account ${ctx.user.email}.</p>`
    : html`<p>Per attivare il corso accedi all’area allieve o crea il tuo account: ci vuole un minuto.</p>
                <div class="btn-row"><a class="btn" href="/registrati?next=${next}">Crea il tuo account</a><a class="btn btn-outline" href="/accedi?next=${next}">Ho già un account</a></div>`}`
    : html`
              <h2>Credito disponibile: ${euro(g.balance_cents)}</h2>
              <p>Un regalo di <strong>${g.buyer_first_name}</strong>${g.expires_at ? html`, valido fino al ${dateIt(g.expires_at)}` : ''}.</p>
              <p>Scegli il corso che preferisci e, al momento dell’acquisto, inserisci il codice <strong>${g.code}</strong> nel campo “Gift card”: l’importo verrà scalato dal totale.</p>
              <a class="btn btn-block" href="/corsi">Scegli il tuo corso</a>`}
          </div>`
    : giftCardVisual({ label: 'Il tuo regalo', title: 'Mary Beauty Expert Academy', code: 'MB-XXXX-XXXX' })}
      </div></section>`, problem && raw0 ? 404 : 200);
  }
  router.get('/riscatta', (ctx) => redeemPage(ctx));
  router.post('/riscatta', async (ctx) => {
    const code = String(ctx.body.codice || '');
    if (!ctx.user || ctx.user.role !== 'student') return ctx.redirect(`/accedi?next=${encodeURIComponent(`/riscatta?codice=${normalizeCode(code) || ''}`)}`);
    if (!rateLimit('redeem:' + ctx.user.id, 10, 10 * 60_000)) throw new HttpError(429, 'Troppi tentativi. Riprova tra qualche minuto.');
    try {
      const g = await redeemCourseGift(db, { code, userId: ctx.user.id });
      await sendTemplate(db, config, ctx.settings, g.buyer_email, 'giftRedeemed', { name: g.buyer_first_name, to: g.recipient_first_name || ctx.user.first_name, kind: 'course', course: g.course_title });
      await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: 'regalo riscattato', who: `${ctx.user.first_name} ${ctx.user.last_name}`, course: g.course_title, link: `${baseUrl(ctx, config)}/admin/regali/${g.id}` });
      ctx.flashNext(`Il corso “${g.course_title}” è attivo: buono studio!`);
      return ctx.redirect('/area');
    } catch (e) {
      if (e instanceof GiftError) return redeemPage(ctx, { error: e.message, code });
      throw e;
    }
  });
}
