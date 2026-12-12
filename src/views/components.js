import { brandIcon } from './icons.js';
import { html, raw, euro, dateIt } from './html.js';
import { csrfField } from './layout.js';
import { availableProviders } from '../services/payments.js';

const FIELD_LABELS = { city: 'Città', experience: 'Esperienza nel settore estetico', business: 'Attività o centro estetico (se presente)', message: 'La tua domanda' };

function field(name, label, { type = 'text', value = '', error, required = false, autocomplete = '', textarea = false, readonly = false } = {}) {
  const id = 'f-' + name;
  return html`<div class="field ${error ? 'has-error' : ''}">
    <label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true"> *</span>` : ''}</label>
    ${textarea
    ? html`<textarea id="${id}" name="${name}" rows="4" ${required ? raw('required') : ''} ${error ? raw(`aria-invalid="true" aria-describedby="${id}-err"`) : ''}>${value}</textarea>`
    : html`<input id="${id}" name="${name}" type="${type}" value="${value}" ${autocomplete ? raw(`autocomplete="${autocomplete}"`) : ''} ${required ? raw('required') : ''} ${readonly ? raw('readonly aria-readonly="true"') : ''} ${error ? raw(`aria-invalid="true" aria-describedby="${id}-err"`) : ''}>`}
    ${error ? html`<p class="error" id="${id}-err">${error}</p>` : ''}
  </div>`;
}
export { field };

// Modulo contatto riutilizzato da "Scopri il prezzo", prenotazione call e richiesta informazioni.
// compact: solo i dati essenziali (modulo del prezzo); i campi facoltativi si chiedono dopo lo sblocco
export function contactFields(ctx, { values = {}, errors = {}, courses = null, includeMessage = true, compact = false }) {
  const fs = ctx.settings.price_form || {};
  const user = ctx.user?.role === 'student' ? ctx.user : null;
  const opt = (k) => (fs[k] === 'off' || (k === 'message' && !includeMessage) || (compact && fs[k] !== 'required') ? '' : field(k, FIELD_LABELS[k], { value: values[k], error: errors[k], required: fs[k] === 'required', textarea: k === 'message' }));
  return html`
    ${user ? html`<p class="small">La richiesta verrà associata al tuo account.</p>` : ''}
    <div class="grid2">
      ${field('first_name', 'Nome', { value: user?.first_name || values.first_name, error: errors.first_name, required: true, autocomplete: 'given-name', readonly: Boolean(user) })}
      ${field('last_name', 'Cognome', { value: user?.last_name || values.last_name, error: errors.last_name, required: true, autocomplete: 'family-name', readonly: Boolean(user) })}
      ${field('email', 'Email', { type: 'email', value: user?.email || values.email, error: errors.email, required: true, autocomplete: 'email', readonly: Boolean(user) })}
      ${field('phone', 'Cellulare', { type: 'tel', value: values.phone || user?.phone, error: errors.phone, required: true, autocomplete: 'tel' })}
    </div>
    ${courses ? html`<div class="field ${errors.course_id ? 'has-error' : ''}"><label for="f-course">Corso di interesse</label>
      <select id="f-course" name="course_id"><option value="">— Seleziona —</option>
      ${courses.map((c) => html`<option value="${c.id}" ${String(values.course_id) === String(c.id) ? raw('selected') : ''}>${c.title}</option>`)}</select>
      ${errors.course_id ? html`<p class="error">${errors.course_id}</p>` : ''}</div>` : ''}
    ${opt('city')}${opt('experience')}${opt('business')}${opt('message')}
    <div class="hp" aria-hidden="true"><label>Lascia vuoto<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <div class="check ${errors.privacy ? 'has-error' : ''}">
      <input type="checkbox" id="f-privacy" name="privacy" value="1" ${values.privacy ? raw('checked') : ''} required>
      <label for="f-privacy">Dichiaro di aver preso visione dell'<a href="/privacy" target="_blank">informativa sulla privacy</a>. <span class="req">*</span></label>
      ${errors.privacy ? html`<p class="error">${errors.privacy}</p>` : ''}
    </div>
    <div class="check">
      <input type="checkbox" id="f-marketing" name="marketing" value="1" ${values.marketing ? raw('checked') : ''}>
      <label for="f-marketing">Acconsento a ricevere comunicazioni promozionali (facoltativo).</label>
    </div>
    ${csrfField(ctx)}`;
}

const ERROR_FIELD_LABELS = { first_name: 'Nome', last_name: 'Cognome', email: 'Email', phone: 'Cellulare', course_id: 'Corso di interesse', privacy: 'Informativa privacy', course: 'Corso', confirm: 'Conferma della richiesta', slot: 'Orario', mode: 'Modalità', password: 'Password', current_password: 'Password attuale', new_password: 'Nuova password', ...FIELD_LABELS };
// Riepilogo errori: riceve il focus all'apertura e porta con un tocco al campo da correggere
export function errorSummary(errors) {
  const keys = Object.keys(errors || {});
  if (!keys.length) return '';
  if (errors._bot || errors._form) return html`<div class="flash flash-err error-summary" role="alert" tabindex="-1">${errors._bot || errors._form}</div>`;
  return html`<div class="flash flash-err error-summary" role="alert" tabindex="-1">
    <p><strong>${keys.length === 1 ? 'Controlla il campo indicato:' : `Controlla i ${keys.length} campi indicati:`}</strong></p>
    <ul>${keys.map((k) => html`<li><a href="#${k === 'course_id' ? 'f-course' : `f-${k}`}">${ERROR_FIELD_LABELS[k] || k}</a>: ${errors[k]}</li>`)}</ul></div>`;
}

export function priceBox(pi, { promo = null } = {}) {
  if (!pi.defined && !promo) {
    return html`<div class="price-box"><p class="price-label">Prezzo</p><p>Il prezzo di questo percorso è in definizione: verrai ricontattata con tutti i dettagli.</p></div>`;
  }
  const special = promo ?? pi.offer;
  return html`<div class="price-box">
    <p class="price-label">Prezzo riservato</p>
    ${special !== null && special !== undefined && pi.list !== null && pi.list !== undefined && special < pi.list
    ? html`<p class="price"><s>${euro(pi.list)}</s> <strong>${euro(special)}</strong></p>`
    : html`<p class="price"><strong>${euro(special ?? pi.list)}</strong></p>`}
    ${pi.offerEnds && !promo ? html`<p class="small">Offerta valida fino al ${dateIt(pi.offerEnds)}</p>` : ''}
    ${pi.note ? html`<p class="small">${pi.note}</p>` : ''}
  </div>`;
}

export function nextSteps(ctx, course) {
  const wa = String(ctx.settings.academy?.whatsapp || '').replace(/\D/g, '');
  const waLink = wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Ciao, vorrei informazioni sul ' + course.title)}` : '';
  let modeText;
  const canBuy = course.sale_mode === 'online' && course.sales_open && availableProviders(ctx.appConfig || {}, ctx.settings).length > 0;
  if (canBuy) modeText = 'Puoi acquistare subito online: il corso si attiva automaticamente nella tua area allieve appena il pagamento è confermato.';
  else if (course.sale_mode === 'online') modeText = 'L\'acquisto online non è ancora attivo: invia la richiesta di iscrizione e verrai ricontattata per completare il pagamento.';
  else if (course.sale_mode === 'offer_link') modeText = 'Riceverai un\'offerta personale con le indicazioni per il pagamento.';
  else modeText = 'Mariangela ti contatterà personalmente per definire iscrizione e pagamento.';
  return html`<div class="next-steps">
    <p>${modeText}</p>
    <div class="btn-row">
      ${canBuy ? html`<a class="btn" href="/acquista/${course.slug}">Acquista ora</a>` : ''}
      ${canBuy ? '' : course.sales_open ? html`<form method="post" action="/corsi/${course.slug}/iscrizione">${csrfField(ctx)}<button class="btn">Richiedi l'iscrizione</button></form>` : html`<p class="small">Le iscrizioni a questo corso sono momentaneamente chiuse.</p>`}
      <a class="btn btn-outline" href="/call?corso=${course.id}">Prenota una consulenza gratuita</a>
      ${waLink ? html`<a class="btn btn-outline" href="${waLink}" target="_blank" rel="noopener">${brandIcon('whatsapp')}Scrivi su WhatsApp</a>` : ''}
    </div>
  </div>`;
}

export function faqBlock(faq, title = 'Domande frequenti') {
  const items = (Array.isArray(faq) ? faq : []).filter((f) => f && f.q && f.a);
  if (!items.length) return '';
  return html`<section class="block"><h2>${title}</h2>${items.map((f) => html`<details class="faq"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section>`;
}

export function imageGrid(ids, alt = '') {
  const list = (Array.isArray(ids) ? ids : []).filter((x) => /^\d+$/.test(String(x?.id ?? x)));
  if (!list.length) return '';
  return html`<div class="gallery">${list.map((x) => html`<img src="/file/${x.id ?? x}" alt="${x.caption || alt}" loading="lazy">`)}</div>`;
}

export function beforeAfter(items) {
  const list = (Array.isArray(items) ? items : []).filter((x) => x && x.before && x.after);
  if (!list.length) return '';
  return html`<section class="block"><h2>Prima e dopo</h2><div class="ba-list">${list.map((x) => html`<figure class="ba"><div class="ba-pair">
    <img src="/file/${x.before}" alt="Prima" loading="lazy"><img src="/file/${x.after}" alt="Dopo" loading="lazy"></div>${x.caption ? html`<figcaption>${x.caption}</figcaption>` : ''}</figure>`)}</div></section>`;
}

export function reviewsBlock(reviews) {
  if (!reviews || !reviews.length) return '';
  return html`<section class="block"><h2>Recensioni</h2><div class="reviews">${reviews.map((r) => html`<blockquote class="review"><p>${r.body}</p><cite>${r.author}</cite></blockquote>`)}</div></section>`;
}

// Foto della docente: quella caricata dal gestionale, altrimenti la foto predefinita del sito
export function teacherPhoto(a = {}, size = 'large') {
  if (a.teacher_photo_file_id) return `/file/${a.teacher_photo_file_id}`;
  return size === 'small' ? '/static/img/mariangela-nevola-360.webp?v=2' : '/static/img/mariangela-nevola.webp?v=2';
}
