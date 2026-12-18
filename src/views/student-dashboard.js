import { html, raw, euro, dateIt } from './html.js';
import { uiIcon } from './icons.js';
import { courseCover } from './course-cover.js';
import { csrfField } from './layout.js';

const icon = (name, size = 20) => uiIcon(name, { size });
const list = (value) => Array.isArray(value) ? value : [];
const segment = (value) => encodeURIComponent(String(value ?? ''));
const courseHref = (course) => `/area/corsi/${segment(course.id)}`;
const catalogHref = (course) => `/corsi/${segment(course.slug)}`;

function courseArt(course) {
  const src = courseCover(course);
  return src
    ? html`<div class="sa-course-photo"><img src="${src}" alt="" loading="lazy" width="640" height="400"></div>`
    : html`<div class="sa-course-art" aria-hidden="true"><span>${course.is_bundle ? 'Percorso completo' : 'Il tuo percorso'}</span></div>`;
}

function courseState(course) {
  const progress = course.progress || {};
  const state = progress.state;
  if (state === 'completato') return ['Completato', true];
  if (state === 'in corso') return ['In corso', false];
  if (state === 'da iniziare') return ['Da iniziare', false];
  return ['Il tuo corso', false];
}

function courseCard(course) {
  const progress = course.progress || {};
  const hasPercent = progress.percent !== null && progress.percent !== undefined && Number.isFinite(Number(progress.percent));
  const percent = hasPercent
    ? Math.max(0, Math.min(100, Number(progress.percent)))
    : null;
  const hasLessonCounts = progress.done !== null && progress.done !== undefined
    && progress.total !== null && progress.total !== undefined
    && Number.isFinite(Number(progress.done)) && Number.isFinite(Number(progress.total));
  const [stateLabel, completed] = courseState(course);
  return html`<article class="sa-course-card">
    ${courseArt(course)}
    <div class="sa-course-body">
      <span class="sa-status ${completed ? 'sa-status--done' : ''}">${stateLabel}</span>
      <h3>${course.title}</h3>
      ${course.subtitle ? html`<p>${course.subtitle}</p>` : ''}
      <div class="sa-course-meta">
        ${course.via ? html`<span>${course.via}</span>` : ''}
        ${course.expires_at ? html`<span>Accesso fino al ${dateIt(course.expires_at)}</span>` : ''}
      </div>
      ${percent !== null ? html`<div class="sa-progress-line" role="progressbar" aria-label="Avanzamento: ${percent}%" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
        <p class="sa-progress-copy">${hasLessonCounts ? html`<span>${progress.done} di ${progress.total} lezioni</span>` : html`<span>Avanzamento</span>`}<span>${percent}%</span></p>` : ''}
      <div class="sa-card-actions"><a class="sa-btn sa-btn--quiet" href="${courseHref(course)}">${completed ? 'Rivedi il corso' : progress.state === 'in corso' ? 'Riprendi il corso' : 'Inizia il corso'}${icon('arrow-right', 18)}</a></div>
    </div>
  </article>`;
}

function emptyState({ iconName = 'book-open', title, text, href, label }) {
  return html`<section class="sa-empty">
    <span class="sa-empty-mark">${icon(iconName, 20)}</span>
    <h3>${title}</h3><p>${text}</p>
    ${href && label ? html`<a class="sa-btn sa-btn--quiet" href="${href}">${label}${icon('arrow-right', 18)}</a>` : ''}
  </section>`;
}

function pageHeading(eyebrow, title, text) {
  return html`<header class="sa-page-heading"><p class="sa-eyebrow">${eyebrow}</p><h1>${title}</h1><p class="sa-intro">${text}</p></header>`;
}

export function renderDashboard({ user, courses, certificates, orders, catalog, resume } = {}) {
  const owned = list(courses);
  const available = list(catalog);
  const name = String(user?.first_name || '').trim();
  const greeting = name ? `Ciao, ${name}.` : 'Il tuo percorso comincia qui.';
  const resumable = resume && resume.courseId && resume.lessonId;
  const discovery = available.filter((course) => !course.has_access);
  return html`<div class="sa-dashboard">
    <section class="sa-hero">
      <p class="sa-eyebrow">Area personale</p>
      <h1>${greeting}</h1>
      <p>Questo è il tuo spazio per imparare, fare pratica e ritrovare i tuoi corsi quando vuoi.</p>
      <div class="sa-card-actions"><a class="sa-btn" href="/area/esplora">Esplora i corsi ${icon('arrow-right', 18)}</a><a class="sa-btn sa-btn--quiet" href="/area/carrello">Vai al carrello ${icon('credit-card', 18)}</a></div>
    </section>

    <section class="sa-summary" aria-label="Il tuo riepilogo">
      <a href="/area/corsi"><strong>${owned.length}</strong><span>I miei corsi</span></a>
      <a href="/area/corsi"><strong>${owned.reduce((total, course) => total + Number(course.progress?.done || 0), 0)}</strong><span>Lezioni completate</span></a>
      <a href="/area/attestati"><strong>${list(certificates).filter((certificate) => certificate.status === 'issued').length}</strong><span>Attestati disponibili</span></a>
      <a href="/area/acquisti"><strong>${list(orders).filter((order) => ['pending', 'partial'].includes(order.status)).length}</strong><span>Ordini da completare</span></a>
    </section>

    ${resumable ? html`<section class="sa-resume" aria-label="Riprendi la lezione">
      <div class="sa-resume-copy"><p>Riprendi da dove eri rimasta</p><strong>${resume.courseTitle}</strong><span>${resume.lessonTitle}</span></div>
      <a class="sa-btn sa-btn--dark" href="/area/lezioni/${segment(resume.lessonId)}">Continua ${icon('arrow-right', 18)}</a>
    </section>` : ''}

    <section class="sa-section">
      <div class="sa-section-head"><div><p class="sa-eyebrow">La tua formazione</p><h2>I miei corsi</h2></div><a href="/area/corsi">Vedi tutti</a></div>
      ${owned.length ? html`<div class="sa-course-list">${owned.map(courseCard)}</div>` : emptyState({
        title: 'Qui troverai le tue lezioni',
        text: 'Non serve aver già acquistato un corso per usare la tua area. Quando avrai accesso a un percorso, lo troverai qui con il suo avanzamento.',
        href: '/area/esplora',
        label: 'Scopri i corsi disponibili',
      })}
    </section>

    <section class="sa-section sa-discovery">
      <div><p class="sa-eyebrow">Un passo alla volta</p><h2>Trova il percorso giusto per te</h2>
        <p>${discovery.length ? 'Esplora i percorsi formativi e consulta le informazioni di ciascun corso.' : 'Consulta il catalogo per conoscere i percorsi formativi dell’Academy.'}</p>
      </div>
      <a class="sa-btn" href="/area/esplora">Vai al catalogo ${icon('arrow-right', 18)}</a>
    </section>

    <section class="sa-section sa-support-grid">
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('credit-card', 20)}</span><h2>Acquisti</h2><p>Ritrova i dettagli degli ordini associati al tuo account.</p><a class="sa-btn sa-btn--quiet" href="/area/acquisti">I miei acquisti ${icon('arrow-right', 18)}</a></article>
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('award', 20)}</span><h2>Attestati</h2><p>Consulta gli attestati disponibili nel tuo spazio personale.</p><a class="sa-btn sa-btn--quiet" href="/area/attestati">I miei attestati ${icon('arrow-right', 18)}</a></article>
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('mail', 20)}</span><h2>Hai una domanda?</h2><p>Trova i riferimenti per chiedere supporto all’Academy.</p><a class="sa-btn sa-btn--quiet" href="/area/assistenza">Vai all’assistenza ${icon('arrow-right', 18)}</a></article>
    </section>
  </div>`;
}

export function renderStudentCourses({ courses, upcoming = [] } = {}) {
  const owned = list(courses);
  const scheduled = list(upcoming);
  return html`<div class="sa-page">
    ${pageHeading('Il tuo spazio studio', 'I miei corsi', 'I percorsi a cui hai accesso, con il punto da cui riprendere e il tuo avanzamento.')}
    ${scheduled.length ? html`<section class="sa-section"><div class="sa-section-head"><div><p class="sa-eyebrow">Iscrizione confermata</p><h2>Corsi in partenza</h2></div></div>
      <div class="sa-course-list">${scheduled.map((course) => html`<article class="sa-course-card">${courseArt(course)}<div class="sa-course-body"><span class="sa-status">Lezioni disponibili dal ${dateIt(course.starts_at)}</span><h3>${course.title}</h3>${course.subtitle ? html`<p>${course.subtitle}</p>` : ''}<p class="small">La tua iscrizione è già attiva: le lezioni e i materiali PDF si apriranno automaticamente alla data di partenza.</p></div></article>`)}</div></section>` : ''}
    ${owned.length ? html`<div class="sa-course-list">${owned.map(courseCard)}</div>` : scheduled.length ? '' : emptyState({
      title: 'Il tuo primo corso ti aspetta',
      text: 'Questa sezione raccoglie le lezioni che puoi seguire. Puoi esplorare il catalogo anche se non hai ancora acquistato un corso.',
      href: '/area/esplora',
      label: 'Esplora i corsi',
    })}
  </div>`;
}

export function renderStudentCatalog({ courses, ctx } = {}) {
  const items = list(courses);
  return html`<div class="sa-page">
    ${pageHeading('Formazione Mary Beauty', 'Esplora i corsi', 'Scopri i percorsi dell’Academy e scegli quello più vicino ai tuoi obiettivi professionali.')}
    ${items.length ? html`<div class="sa-catalog-list">${items.map((course) => {
      const owns = Boolean(course.has_access);
      const buyable = Boolean(course.can_buy);
      const preenrollment = Boolean(course.preenrollment);
      return html`<article class="sa-catalog-card">
        ${courseArt(course)}
        <div class="sa-course-body">
          ${owns ? html`<span class="sa-status">Già nel tuo spazio</span>` : course.availability?.statusLabel ? html`<span class="sa-status">${course.availability.statusLabel}</span>` : ''}
          <h3>${course.title}</h3>
          ${course.subtitle ? html`<p>${course.subtitle}</p>` : ''}
          ${course.availability?.koreanNote ? html`<p class="small">${course.availability.koreanNote}</p>` : ''}
          <div class="sa-catalog-meta">
            ${course.duration ? html`<span class="sa-status">${course.duration}</span>` : ''}
            ${course.is_bundle ? html`<span class="sa-status">Percorso completo</span>` : ''}
          </div>
          <div class="sa-card-actions">
            ${owns ? html`<a class="sa-btn sa-btn--quiet" href="${course.is_bundle ? '/area/corsi' : courseHref(course)}">Vai ai miei corsi ${icon('arrow-right', 18)}</a>`
              : html`<a class="sa-btn sa-btn--quiet" href="${catalogHref(course)}">Dettagli del corso ${icon('arrow-right', 18)}</a>`}
            ${buyable && ctx ? html`<div class="sa-cart-buy"><p class="sa-order-total">${euro(course.salon_price_cents)}</p><form method="post" action="/area/carrello/aggiungi/${segment(course.slug)}">${csrfField(ctx)}<button class="sa-btn">Aggiungi al carrello</button></form></div>` : ''}
            ${!owns && preenrollment && ctx ? html`<div class="sa-cart-buy">${Number(course.salon_price_cents) > 0 ? html`<p class="sa-order-total">${euro(course.salon_price_cents)}</p>` : ''}<form method="post" action="/area/preiscrizione/${segment(course.slug)}">${csrfField(ctx)}<button class="sa-btn">Effettua la preiscrizione</button></form></div>` : ''}
            ${!owns && !buyable && !preenrollment ? html`<a class="sa-btn sa-btn--quiet" href="/call">Parlane con noi</a>` : ''}
          </div>
        </div>
      </article>`;
    })}</div>` : emptyState({
      title: 'Il catalogo si sta preparando',
      text: 'Al momento non ci sono corsi da mostrare qui. Puoi comunque chiedere informazioni sui percorsi formativi.',
      href: '/call',
      label: 'Parla con l’Academy',
    })}
  </div>`;
}

export function renderStudentCart({ courses = [], ctx, confirmation = false, paymentAvailable = true, paymentMethods = ['salone'], paymentCancelled = false } = {}) {
  const items = list(courses);
  const total = items.reduce((sum, course) => sum + Number(course.salon_price_cents || 0), 0);
  const methods = paymentAvailable ? list(paymentMethods).filter((method) => ['salone', 'stripe'].includes(method)) : [];
  return html`<div class="sa-page">
    ${pageHeading('Acquisto corsi', 'Il tuo carrello', 'Rivedi i corsi scelti, seleziona il pagamento e conferma le condizioni di vendita.')}
    ${confirmation ? html`<div class="sa-cart-confirmation" role="status"><h2>Ordine ricevuto</h2><p>Attendi la contabilizzazione del saldo da parte dell’Academy. Il corso sarà sbloccato nella tua area quando l’amministrazione avrà confermato il pagamento.</p><a href="/area/acquisti">Controlla lo stato dell’ordine</a></div>` : ''}
    ${paymentCancelled ? html`<div class="sa-cart-confirmation" role="status"><h2>Pagamento non completato</h2><p>Nessun corso è stato sbloccato. Puoi riprovare con uno dei metodi disponibili qui sotto.</p></div>` : ''}
    ${!paymentAvailable ? html`<div class="sa-cart-confirmation" role="status"><p>Non sono disponibili metodi di pagamento per questo carrello. Contatta l’Academy per assistenza.</p></div>` : ''}
    ${items.length ? html`<div class="sa-cart-list">${items.map((course) => html`<article class="sa-cart-item">
      ${courseArt(course)}
      <div class="sa-cart-item-copy"><h2>${course.title}</h2>${course.subtitle ? html`<p>${course.subtitle}</p>` : ''}
        ${course.price_note ? html`<p class="small">${course.price_note}</p>` : ''}<strong>${euro(course.salon_price_cents)}</strong>
      </div>
      <form method="post" action="/area/carrello/rimuovi/${segment(course.id)}">${csrfField(ctx)}<button class="sa-btn sa-btn--quiet" type="submit">Rimuovi</button></form>
    </article>`)}
      <section class="sa-cart-summary"><h2>Riepilogo ordine</h2><p><span>Totale</span><strong>${euro(total)}</strong></p>
        ${paymentAvailable && methods.length ? html`<form method="post" action="/area/carrello/checkout" class="form">${csrfField(ctx)}
          <fieldset class="sa-cart-methods"><legend>Metodo di pagamento</legend>
            ${methods.map((method, index) => html`<label><input type="radio" name="provider" value="${method}" ${index === 0 ? raw('checked') : ''} required>
              <span>${method === 'stripe' ? 'Pagamento online con Stripe' : 'Pagamento presso il centro'}</span></label>`)}
          </fieldset>
          ${methods.includes('stripe') ? html`<p class="small">Stripe mostrerà i metodi attivi nell’account dell’Academy, come carte, wallet o Klarna se disponibili.</p>` : ''}
          ${methods.includes('salone') ? html`<p class="small">Con il pagamento in sede, le lezioni restano bloccate fino alla conferma del saldo da parte dell’Academy.</p>` : ''}
          <div class="check"><input type="checkbox" id="f-terms" name="terms" value="1" required><label for="f-terms">Ho letto e accetto le <a href="/termini" target="_blank" rel="noopener">condizioni di vendita</a>. <span class="req">*</span></label></div>
          <button class="sa-btn" type="submit">Conferma ordine con obbligo di pagamento</button></form>` : ''}
      </section></div>` : html`<section class="sa-empty"><span class="sa-empty-mark">${icon('credit-card', 20)}</span><h2>Il carrello è vuoto</h2><p>Esplora il catalogo e aggiungi i corsi che vuoi acquistare.</p><a class="sa-btn" href="/area/esplora">Esplora i corsi ${icon('arrow-right', 18)}</a></section>`}
  </div>`;
}

const orderStatus = {
  pending: ['In attesa di pagamento', 'warn'],
  partial: ['Pagamento parziale', 'warn'],
  paid: ['Pagamento ricevuto', ''],
  refunded: ['Rimborsato', ''],
  cancelled: ['Annullato', ''],
};

export function renderStudentOrders({ orders, orderReceived = false } = {}) {
  const items = list(orders);
  return html`<div class="sa-page">
    ${pageHeading('Riepilogo personale', 'I miei acquisti', 'Consulta i dettagli e lo stato degli ordini collegati al tuo account. L’accesso ai corsi è indicato nella sezione I miei corsi.')}
    ${orderReceived ? html`<div class="sa-cart-confirmation" role="status"><h2>Ordine ricevuto</h2><p>Attendi la contabilizzazione del saldo. L’Academy sbloccherà il corso dopo aver confermato il pagamento presso il centro.</p></div>` : ''}
    ${items.length ? html`<div class="sa-order-list">${items.map((order) => {
      const [label, tone] = orderStatus[order.status] || [String(order.status || 'Ordine'), ''];
      const canPay = ['pending', 'partial'].includes(order.status) && order.payment_token && order.method !== 'salone';
      return html`<article class="sa-order">
        <div class="sa-order-top"><div><p class="sa-eyebrow">Ordine #${order.id}</p><h2>${order.title}</h2></div><span class="sa-status ${tone === 'warn' ? 'sa-status--warn' : ''}">${label}</span></div>
        <p class="sa-order-total">${euro(order.agreed_price_cents)}</p>
        ${order.created_at ? html`<p>Data ordine: ${dateIt(order.created_at)}</p>` : ''}
        ${order.method === 'salone' ? html`<p>Pagamento in salone${['pending', 'partial'].includes(order.status) ? ': in attesa della conferma del saldo da parte dell’Academy.' : '.'}</p>` : ''}
        ${canPay ? html`<div class="sa-card-actions"><a class="sa-btn" href="/paga/${segment(order.payment_token)}">Completa il pagamento ${icon('arrow-right', 18)}</a></div>` : ''}
        ${order.has_document ? html`<p><a href="/area/acquisti/${segment(order.id)}/conferma.txt">Scarica la conferma e le condizioni</a></p>` : ''}
      </article>`;
    })}</div>` : emptyState({
      iconName: 'credit-card',
      title: 'Nessun acquisto da mostrare',
      text: 'Quando effettuerai un ordine con questo account, troverai qui il relativo riepilogo. Intanto puoi esplorare i corsi.',
      href: '/area/esplora',
      label: 'Esplora il catalogo',
    })}
  </div>`;
}

const certificateStatus = {
  issued: 'Rilasciato',
  pending: 'In preparazione',
  revoked: 'Non più valido',
};

export function renderStudentCertificates({ certificates } = {}) {
  const items = list(certificates);
  return html`<div class="sa-page">
    ${pageHeading('I tuoi traguardi', 'Attestati', 'Gli attestati associati ai tuoi percorsi formativi sono raccolti qui.')}
    ${items.length ? html`<div class="sa-certificate-list">${items.map((certificate) => {
      const issued = certificate.status === 'issued';
      return html`<article class="sa-certificate">
        <div class="sa-order-top"><div><p class="sa-eyebrow">Attestato</p><h2>${certificate.title}</h2></div><span class="sa-status ${issued ? 'sa-status--done' : ''}">${certificateStatus[certificate.status] || certificate.status}</span></div>
        ${certificate.issued_at ? html`<p>Rilasciato il ${dateIt(certificate.issued_at)}</p>` : ''}
        ${issued ? html`<div class="sa-card-actions"><a class="sa-btn sa-btn--quiet" href="/area/attestati/${segment(certificate.id)}">Apri attestato ${icon('arrow-right', 18)}</a></div>` : ''}
      </article>`;
    })}</div>` : emptyState({
      iconName: 'award',
      title: 'I tuoi attestati appariranno qui',
      text: 'Quando un attestato sarà disponibile per il tuo account, potrai consultarlo da questa sezione.',
      href: '/area/corsi',
      label: 'Vai ai miei corsi',
    })}
  </div>`;
}

export function renderStudentSupport() {
  return html`<div class="sa-page">
    ${pageHeading('Siamo qui per aiutarti', 'Assistenza', 'Per dubbi sul tuo percorso o per orientarti tra i corsi, scegli il canale più adatto.')}
    <div class="sa-support-grid">
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('mail', 20)}</span><h2>Scrivi all’Academy</h2><p>Per informazioni e richieste puoi raggiungere l’Academy dalla pagina contatti.</p><a class="sa-btn sa-btn--quiet" href="/contatti">Vai ai contatti ${icon('arrow-right', 18)}</a></article>
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('calendar-days', 20)}</span><h2>Parliamone</h2><p>Se vuoi capire quale formazione è adatta a te, puoi richiedere una consulenza.</p><a class="sa-btn" href="/call">Consulenza gratuita ${icon('arrow-right', 18)}</a></article>
      <article class="sa-support-card"><span class="sa-empty-mark">${icon('book-open', 20)}</span><h2>Ritrova le tue lezioni</h2><p>I corsi a cui hai accesso restano raccolti nella tua area personale.</p><a class="sa-btn sa-btn--quiet" href="/area/corsi">Vai ai miei corsi ${icon('arrow-right', 18)}</a></article>
    </div>
  </div>`;
}
