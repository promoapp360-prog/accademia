import { HttpError } from '../http/core.js';
import { uiIcon, brandIcon } from '../views/icons.js';
import { courseCover } from '../views/course-cover.js';
export { courseCover } from '../views/course-cover.js';
import { html, raw, paragraphs, bulletList, videoBlock, dateIt, esc } from '../views/html.js';
import { layout, csrfField } from '../views/layout.js';
import { field, contactFields, errorSummary, priceBox, nextSteps, faqBlock, imageGrid, beforeAfter, reviewsBlock, teacherPhoto } from '../views/components.js';
import { landingState, OFFLINE_MODES } from '../services/landings.js';
import { validateContactForm, recordPriceRequest, isPriceUnlocked, priceInfo, upsertContact } from '../services/contacts.js';
import { availableSlots, bookSlot, SlotTakenError, romeToUtc, romeParts } from '../services/booking.js';
import { renderLanding } from '../views/landing.js';
import { renderLamiAdvance } from '../views/lami-advance.js';
import { renderCourseHero } from '../views/course-hero.js';
import { renderCourseDetails } from '../views/course-details.js';
import { reviewCarousel } from '../views/review-carousel.js';
import { potentialEarningSection } from '../views/potential-earning.js';
import { giftableCourses } from '../services/gifts.js';
import { sendTemplate, notifyAdmin, baseUrl } from '../services/email.js';
import crypto from 'node:crypto';
import { LEGAL_NOTICE } from '../services/legal-documents.js';
import { confirmationText } from '../services/course-contracts.js';
import { hasExternalTrackingConsent, hasGoogleConsent, hasInternalStatsConsent, hasMetaConsent } from '../services/tracking-consent.js';
import { courseAvailability, isPreenrollmentCourse } from '../services/course-availability.js';

// Colonne pubbliche dei corsi: i campi prezzo NON vengono mai letti per le pagine pubbliche
export const PUBLIC_COURSE_COLS = `id, slug, title, subtitle, is_bundle, status, sales_open, featured, position, cover_file_id, description,
  program, duration, objectives, audience, requirements, materials, certificate_info, faq, gallery, before_after, sale_mode, badge`;

async function publishedCourses(db) {
  return (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE status = 'published' ORDER BY position, id`)).rows;
}

async function courseBySlug(db, slug) {
  const c = (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE slug = $1 AND status = 'published'`, [slug])).rows[0];
  if (!c) throw new HttpError(404, 'Il corso richiesto non è disponibile.');
  return c;
}

// Dimensioni delle copertine predefinite: evitano che la pagina "salti" mentre l'immagine si carica
const COVER_DIMS = { 'corso-base-laminazione-ciglia.webp': [813, 722], 'corso-laminazione-avanzato.webp': [1200, 900], 'corso-lami-advance.webp': [720, 720],
  'corso-laminazione-sopracciglia.webp': [900, 1200], 'corso-completo-ciglia-sopracciglia.webp': [720, 720] };
function coverDims(src) {
  const d = COVER_DIMS[String(src || '').split('/').pop()];
  return d ? raw(`width="${d[0]}" height="${d[1]}"`) : '';
}

function courseCard(c) {
  const cover = courseCover(c);
  const availability = courseAvailability(c);
  const preenrollment = isPreenrollmentCourse(c);
  const badgeText = c.badge || availability?.statusLabel || '';
  return html`<article class="card${c.badge ? ' card-featured' : ''}">
    ${badgeText ? html`<span class="card-badge">${badgeText}</span>` : ''}
    ${cover ? html`<img class="card-img" src="${cover}" alt="${c.title}" loading="lazy" ${coverDims(cover)}>` : html`<div class="card-img card-img-placeholder" aria-hidden="true"><img src="/static/img/logo-192.jpg" alt=""></div>`}
    <div class="card-body"><h3><a class="card-title-link" href="/corsi/${c.slug}">${c.title}</a></h3>${c.subtitle ? html`<p>${c.subtitle}</p>` : ''}
    <div class="card-actions">${preenrollment
      ? html`<a class="btn btn-small" href="/corsi/${c.slug}/preiscrizione">Preiscrizione</a>`
      : html`<a class="btn btn-small" href="/corsi/${c.slug}/prezzo">Vedi il prezzo</a>`}<a class="card-more" href="/corsi/${c.slug}">Programma e dettagli</a></div></div>
  </article>`;
}

function sourceInfo(ctx) {
  const ref = String(ctx.body.source_page || ctx.query.from || ctx.url.pathname).slice(0, 300);
  const campaign = String(ctx.body.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120);
  return { ref, campaign };
}

export function registerPublicRoutes(router, { db, config, rateLimit }) {
  const recordLeadEvent = (ctx) => {
    if (hasExternalTrackingConsent(ctx)) ctx.setCookie('mb_ev', 'lead', { maxAge: 120 });
    else ctx.clearCookie('mb_ev');
  };
  function validateRequestContact(ctx) {
    const body = ctx.user?.role === 'student'
      ? { ...ctx.body, first_name: ctx.user.first_name || '', last_name: ctx.user.last_name || '', email: ctx.user.email || '' }
      : ctx.body;
    return validateContactForm(body, ctx.settings.price_form);
  }
  const requestUserId = (ctx) => ctx.user?.role === 'student' ? ctx.user.id : null;
  const upsertRequestContact = (c, ctx, data, options) => upsertContact(c, data, { ...options, userId: requestUserId(ctx) });
  router.get('/', async (ctx) => {
    const a = ctx.settings.academy;
    const courses = (await publishedCourses(db)).filter((c) => c.featured);
    const reviews = (await db.query(`SELECT author, body FROM reviews WHERE course_id IS NULL AND published AND authorized ORDER BY created_at DESC, id DESC LIMIT 30`)).rows;
    // risultati: foto prima/dopo (autorizzate) dei corsi in evidenza
    const results = courses.flatMap((c) => (Array.isArray(c.before_after) ? c.before_after : [])).slice(0, 6);
    ctx.html(layout(ctx, { overlayHeader: false, stylesheets: ['/static/css/review-carousel.css?v=2', '/static/css/potential-earning.css?v=1'], moduleScripts: ['/static/js/potential-earning.js?v=2'], description: a.tagline && !a.tagline.startsWith('[') ? a.tagline : 'Corsi di laminazione ciglia, sopracciglia e tinta grafica, dalle basi alle tecniche avanzate.',
      body: html`
      <section class="home-hero" aria-labelledby="home-title">
        <h1 id="home-title" class="visually-hidden">Mary Beauty Expert Academy: formazione in laminazione ciglia e sopracciglia</h1>
        <div class="wrap home-hero-grid${a.teacher_bio ? '' : ' is-single'}">
        <div class="home-poster-art"><div class="home-poster-frame">
          ${ctx.settings.home?.poster_file_id
    ? html`<img src="/file/${ctx.settings.home.poster_file_id}" alt="${ctx.settings.home.poster_alt || 'Mary Beauty Expert Academy'}" fetchpriority="high">`
    : html`<picture>
            <source media="(max-width: 699px)" srcset="/static/img/home-academy-mobile-verticale-it-561.webp?v=3 561w, /static/img/home-academy-mobile-verticale-it.webp?v=3 1122w" sizes="(max-width: 699px) 100vw" width="1122" height="1402">
            <img src="/static/img/home-academy-online-it.webp?v=3" alt="Mary Beauty Expert Academy: corsi di laminazione ciglia e sopracciglia con lezioni teoriche e pratiche." width="1448" height="1086" fetchpriority="high">
          </picture>`}
          ${ctx.settings.home?.poster_file_id ? '' : html`<a class="home-poster-link home-poster-courses" href="/corsi" aria-label="Scopri i corsi"></a>
          <a class="home-poster-link home-poster-call" href="/call" aria-label="Prenota una consulenza gratuita con Mariangela"></a>`}
        </div></div>
          ${a.teacher_bio ? html`<div class="home-intro">
            <h2>La docente${a.teacher_name ? html`<span>${a.teacher_name}</span>` : ''}</h2>
            <div class="teacher-article">
              <img class="home-intro-photo" src="${teacherPhoto(a)}" alt="${a.teacher_name || 'La docente'}" width="720" height="720">
              ${paragraphs(String(a.teacher_bio).split(/\n{2,}/)[0])}
            </div>
            <div class="btn-row"><a class="btn" href="/corsi">Confronta i corsi</a><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></div>
            <p class="home-intro-more"><a href="/academy">Conosci la docente</a></p>
          </div>` : html`<div class="btn-row center home-poster-ctas"><a class="btn" href="/corsi">Confronta i corsi</a><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></div>`}
        </div>
      </section>
      ${a.banner ? html`<div class="banner"><div class="wrap">${a.banner}</div></div>` : ''}
      ${a.about || a.intro_video_url ? html`<section class="wrap block"><h2>L'Academy</h2>${a.intro_video_url ? videoBlock(a.intro_video_url, 'Presentazione dell\'Academy') : ''}${paragraphs(a.about)}<p><a href="/academy">Conosci l’Academy e la docente</a></p></section>` : ''}
      ${imageGrid(a.home_gallery) ? html`<section class="wrap block"><h2>Dall'Academy</h2>${imageGrid(a.home_gallery)}</section>` : ''}
      <section class="wrap block home-courses"><h2>Corsi in evidenza</h2>
        ${courses.length ? html`<div class="cards">${courses.map(courseCard)}</div>` : html`<p class="empty">Al momento non ci sono corsi pubblicati.</p>`}
        <p class="center"><a class="btn btn-outline" href="/corsi">Tutti i corsi</a></p></section>
      ${potentialEarningSection()}
      ${reviewCarousel(reviews)}
      ${results.length ? html`<div class="wrap">${beforeAfter(results)}</div>` : ''}
      <section class="cta-band cta-beauty"><div class="wrap"><div class="cta-beauty-copy"><h2>Da quale corso iniziare?</h2><p>Parla con Mariangela della tua esperienza e del corso che vuoi seguire. La consulenza è gratuita e non richiede un acquisto.</p><a class="btn btn-light" href="/call">${uiIcon('phone')}Prenota una consulenza</a></div></div></section>` }));
  });

  router.get('/academy', async (ctx) => {
    const a = ctx.settings.academy;
    ctx.html(layout(ctx, { title: 'L\'Academy', description: 'Scopri Mary Beauty Expert Academy, la docente Mariangela Nevola e i percorsi online di laminazione per ciglia e sopracciglia.', body: html`<section class="wrap block academy-page">
      <h1>L'Academy</h1>
      ${a.intro_video_url ? videoBlock(a.intro_video_url, 'Presentazione dell\'Academy') : ''}
      ${a.about ? paragraphs(a.about) : a.teacher_bio ? '' : html`<p class="empty">La presentazione dell’Academy non è ancora disponibile.</p>`}
      ${a.teacher_bio ? html`<div class="academy-teacher">
        <h2>La docente${a.teacher_name ? html`<span>${a.teacher_name}</span>` : ''}</h2>
        <div class="teacher-article">
          <img class="teacher-photo" src="${teacherPhoto(a)}" alt="${a.teacher_name || 'La docente'}" width="720" height="720">
          ${paragraphs(a.teacher_bio)}
        </div>
      </div>` : ''}
      ${imageGrid(a.home_gallery) ? html`<h2>Galleria</h2>${imageGrid(a.home_gallery)}` : ''}
      <div class="btn-row"><a class="btn" href="/corsi">Confronta i corsi</a><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></div>
    </section>` }));
  });

  async function catalogGroups() {
    const courses = (await db.query(`SELECT ${PUBLIC_COURSE_COLS.split(',').map((x) => 'c.' + x.trim()).join(', ')}, cat.name AS category, cat.position AS cat_pos
      FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id WHERE c.status = 'published' ORDER BY cat.position NULLS LAST, cat.id NULLS LAST, c.position, c.id`)).rows;
    const groups = [];
    for (const c of courses) {
      const key = c.category || (c.is_bundle ? 'Percorso completo' : '');
      let g = groups.find((x) => x.name === key);
      if (!g) { g = { name: key, courses: [] }; groups.push(g); }
      g.courses.push(c);
    }
    return { courses, groups };
  }

  router.get('/corsi', async (ctx) => {
    const { courses, groups } = await catalogGroups();
    const named = groups.some((g) => g.name);
    ctx.html(layout(ctx, { title: 'Corsi di laminazione', description: 'Confronta i corsi di laminazione ciglia e sopracciglia di Mary Beauty Expert Academy: programmi, requisiti e materiali inclusi.', body: html`<section class="wrap block">
      <h1>Corsi di laminazione</h1>${!courses.length ? html`<p class="empty">Al momento non ci sono corsi disponibili.</p>`
    : named ? groups.map((g) => html`<h2>${g.name || 'Altri corsi'}</h2><div class="cards">${g.courses.map(courseCard)}</div>`)
      : html`<div class="cards">${courses.map(courseCard)}</div>`}
    </section>` }));
  });

  router.get('/formazione', async (ctx) => {
    const a = ctx.settings.academy;
    const { courses } = await catalogGroups();
    const paths = courses.filter((c) => c.is_bundle);
    const single = courses.filter((c) => !c.is_bundle);
    const certAny = (await db.query(`SELECT 1 FROM courses WHERE status = 'published' AND certificate_mode <> 'disabled' LIMIT 1`)).rows.length;
    ctx.html(layout(ctx, { title: 'Come seguire i corsi', description: 'Come accedere ai corsi di Mary Beauty Expert Academy, seguire le lezioni e consultare i materiali didattici.', body: html`<section class="wrap narrow block">
      <h1>Come seguire i corsi</h1>
      ${a.training_text ? paragraphs(a.training_text) : ''}
      <h2>Come si svolge</h2>
      <ul class="list">
        <li>Area allieve personale, accessibile da smartphone, tablet e computer.</li>
        <li>Corsi organizzati in moduli e lezioni con video, testi, immagini e materiali scaricabili.</li>
        <li>Avanzamento salvato: riprendi dal punto in cui ti eri fermata.</li>
        ${certAny ? html`<li>Attestato di completamento in PDF al termine del percorso.</li>` : ''}
        <li>Consulenza gratuita per confrontare i corsi in base alla tua esperienza.</li>
      </ul>
      ${paths.length ? html`<h2>Percorsi formativi</h2><div class="cards">${paths.map(courseCard)}</div>` : ''}
      ${single.length ? html`<h2>Corsi singoli</h2><div class="cards">${single.map(courseCard)}</div>` : ''}
      <div class="btn-row"><a class="btn" href="/corsi">Confronta i corsi</a><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></div>
    </section>` }));
  });

  router.get('/corsi/:slug', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    const isLamiAdvance = c.slug === 'corso-laminazione-avanzato';
    const reviews = (await db.query('SELECT author, body FROM reviews WHERE course_id = $1 AND published AND authorized ORDER BY created_at DESC', [c.id])).rows;
    const included = c.is_bundle ? (await db.query(`SELECT c.slug, c.title FROM bundle_items b JOIN courses c ON c.id = b.course_id WHERE b.bundle_id = $1 ORDER BY c.position`, [c.id])).rows : [];
    const courseDescription = String(c.subtitle || `Corso online ${c.title}: programma, lezioni e competenze di laminazione ciglia o sopracciglia.`).replace(/\s+/g, ' ').trim().slice(0, 300);
    const courseSchema = ctx.siteBase ? raw(`<script type="application/ld+json" nonce="${ctx.nonce}">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Course', name: c.title, description: courseDescription,
      url: `${ctx.siteBase}/corsi/${c.slug}`, inLanguage: 'it', provider: { '@type': 'EducationalOrganization', name: ctx.settings.academy.name, url: ctx.siteBase + '/' } }).replace(/</g, '\\u003c')}</script>`) : '';
    if (isLamiAdvance) {
      ctx.html(layout(ctx, {
        title: c.title, description: courseDescription, ogImage: courseCover(c),
        stylesheets: ['/static/css/lami-advance.css?v=3', '/static/css/course-hero.css?v=4'],
        body: html`${courseSchema}${renderLamiAdvance(c, {
          cover: courseCover(c), coverDimensions: coverDims(courseCover(c)), settings: ctx.settings, reviews,
        })}`,
      }));
      return;
    }
    ctx.html(layout(ctx, { title: c.title, description: courseDescription, ogImage: courseCover(c), stylesheets: ['/static/css/course-hero.css?v=4', '/static/css/course-details.css?v=2'], body: html`
      ${courseSchema}
      ${renderCourseHero(c, { cover: courseCover(c), coverDimensions: coverDims(courseCover(c)), giftable: ctx.settings.gifts?.enabled !== false && (await giftableCourses(db)).some((x) => x.id === c.id) })}
      ${renderCourseDetails(c, { included, reviews, academy: ctx.settings.academy })}
      <div class="course-sticky"><a class="btn" href="/call?corso=${c.id}">${uiIcon('phone')}Prenota una consulenza gratuita</a></div>` }));
  });

  // ---- Prezzi riservati ----
  async function pricePage(ctx, c, { errors = {}, values = {}, landing = null } = {}) {
    const unlocked = await isPriceUnlocked(db, ctx, c.id);
    const back = landing ? `/l/${landing.slug}` : `/corsi/${c.slug}`;
    const action = landing ? `/l/${landing.slug}/prezzo` : `/corsi/${c.slug}/prezzo`;
    let body;
    if (unlocked) {
      // Solo qui, dopo la verifica lato server, si leggono i campi riservati
      const p = (await db.query('SELECT list_price_cents, offer_price_cents, offer_ends_at, price_note FROM courses WHERE id = $1', [c.id])).rows[0];
      let promo = null;
      if (landing) {
        const lp = (await db.query('SELECT promo_price_cents, promo_ends_at FROM landings WHERE id = $1', [landing.id])).rows[0];
        if (lp.promo_price_cents !== null && (!lp.promo_ends_at || new Date(lp.promo_ends_at) > new Date())) promo = lp.promo_price_cents;
      }
      if (ctx.cookies.mb_ev === 'lead') { (ctx.trackEvents ||= []).push({ type: 'lead' }); ctx.clearCookie('mb_ev'); }
      body = html`<section class="wrap narrow block"><p><a href="${back}">${uiIcon('arrow-left')} Torna alla presentazione</a></p>
        <h1>${c.title}</h1>${priceBox(priceInfo(p), { promo })}${nextSteps(ctx, c)}${await profileForm(ctx, c, landing)}</section>`;
    } else {
      body = html`<section class="wrap narrow block"><p><a href="${back}">${uiIcon('arrow-left')} Torna alla presentazione</a></p>
        <h1>Accedi al prezzo riservato</h1><p class="lead">${c.title}</p>
        <p>Compila il modulo con nome e recapiti per visualizzare il prezzo in questa pagina. Non è necessario prenotare una consulenza e l’invio non comporta alcun obbligo di acquisto.</p>
        ${errorSummary(errors)}
        <form method="post" action="${action}" class="form" novalidate>
          ${contactFields(ctx, { values, errors, compact: true })}
          <input type="hidden" name="source_page" value="${values.source_page || ctx.query.from || (landing ? `/l/${landing.slug}` : `/corsi/${c.slug}`)}">
          <input type="hidden" name="utm_campaign" value="${values.utm_campaign || ctx.query.utm_campaign || ''}">
          <button class="btn">Mostra il prezzo</button>
        </form></section>`;
    }
    ctx.html(layout(ctx, { title: `Prezzo – ${c.title}`, noindex: true, body }), Object.keys(errors).length ? 422 : 200);
  }

  // Dopo lo sblocco: domande facoltative per consigliare meglio (solo i campi attivi e non ancora compilati)
  async function unlockContact(ctx) {
    const { sha256 } = await import('../http/core.js');
    const u = (await db.query(`SELECT contact_id FROM price_unlocks WHERE token_hash = $1 ORDER BY id DESC LIMIT 1`, [sha256(ctx.cookies.mb_unlock || '')])).rows[0];
    return u ? (await db.query('SELECT id, city, experience, business FROM contacts WHERE id = $1', [u.contact_id])).rows[0] : null;
  }
  const PROFILE_KEYS = ['city', 'experience', 'business', 'message'];
  async function profileForm(ctx, c, landing) {
    const fs = ctx.settings.price_form || {};
    const ct = await unlockContact(ctx);
    if (!ct || ctx.query.profilo === 'ok') return ctx.query.profilo === 'ok' ? html`<p class="flash">Grazie: Mariangela userà queste informazioni per consigliarti il percorso giusto.</p>` : '';
    const keys = PROFILE_KEYS.filter((k) => fs[k] !== 'off' && fs[k] !== 'required' && !(k !== 'message' && ct[k]));
    if (!keys.length) return '';
    const labels = { city: 'Città', experience: 'Esperienza nel settore estetico', business: 'Attività o centro estetico (se presente)', message: 'Cosa vorresti imparare?' };
    return html`<details class="profile-form"><summary><span>Aiutaci a consigliarti meglio <span class="profile-opt">· facoltativo</span></span></summary>
      <form method="post" action="/corsi/${c.slug}/profilo" class="form">${csrfField(ctx)}${landing ? html`<input type="hidden" name="landing" value="${landing.slug}">` : ''}
        ${keys.map((k) => html`<div class="field"><label for="p-${k}">${labels[k]}</label>${k === 'message' ? html`<textarea id="p-${k}" name="${k}" rows="3" maxlength="2000"></textarea>` : html`<input id="p-${k}" name="${k}" maxlength="200">`}</div>`)}
         <button class="btn btn-outline">Invia le informazioni</button></form></details>`;
  }
  router.post('/corsi/:slug/profilo', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    const back = ctx.body.landing ? `/l/${String(ctx.body.landing).replace(/[^a-z0-9-]/gi, '')}/prezzo` : `/corsi/${c.slug}/prezzo`;
    if (!(await isPriceUnlocked(db, ctx, c.id))) return ctx.redirect(back);
    const ct = await unlockContact(ctx);
    if (ct) {
      const v = (k) => String(ctx.body[k] || '').trim().slice(0, k === 'message' ? 2000 : 200);
      await db.query(`UPDATE contacts SET city = CASE WHEN city = '' THEN $2 ELSE city END, experience = CASE WHEN experience = '' THEN $3 ELSE experience END,
        business = CASE WHEN business = '' THEN $4 ELSE business END, updated_at = now() WHERE id = $1`, [ct.id, v('city'), v('experience'), v('business')]);
      if (v('message')) await db.query(`INSERT INTO contact_events(contact_id, kind, course_id, message) VALUES ($1,'manual',$2,$3)`, [ct.id, c.id, `Dopo lo sblocco del prezzo: ${v('message')}`]);
    }
    ctx.redirect(`${back}?profilo=ok`);
  });

  async function handlePriceForm(ctx, c, landing = null) {
    if (!rateLimit('price:' + ctx.ip, 10, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateRequestContact(ctx);
    if (Object.keys(errors).length) return pricePage(ctx, c, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing }, landing });
    const { ref, campaign } = sourceInfo(ctx);
    let result;
    try {
      result = await recordPriceRequest(db, { data, courseId: c.id, landingId: landing?.id || null, sourcePage: ref, campaign,
        existingToken: ctx.cookies.mb_unlock, unlockSettings: ctx.settings.price_unlock, userId: requestUserId(ctx) });
    } catch (e) {
      // Salvataggio fallito: nessuno sblocco, il prezzo resta nascosto
      ctx.log?.error?.(e);
      return pricePage(ctx, c, { errors: { _form: 'Non è stato possibile registrare la richiesta. Riprova tra poco.' }, values: ctx.body, landing });
    }
    ctx.setCookie('mb_unlock', result.token, { maxAge: result.maxAge });
    recordLeadEvent(ctx);
    await sendTemplate(db, config, ctx.settings, data.email, 'infoReceived', { name: data.first_name, course: c.title });
    await notifyAdmin(db, config, ctx.settings, { kind: 'price_request', what: 'richiesta prezzo', who: `${data.first_name} ${data.last_name}`, course: c.title, link: `${baseUrl(ctx, config)}/admin/crm/${result.contactId}` });
    ctx.redirect(landing ? `/l/${landing.slug}/prezzo` : `/corsi/${c.slug}/prezzo`);
  }

  router.get('/corsi/:slug/prezzo', async (ctx) => pricePage(ctx, await courseBySlug(db, ctx.params.slug)));
  router.post('/corsi/:slug/prezzo', async (ctx) => handlePriceForm(ctx, await courseBySlug(db, ctx.params.slug)));

  // ---- Preiscrizione ai corsi in attivazione (es. gennaio 2027) ----
  function preenrollmentPage(ctx, c, { errors = {}, values = {} } = {}) {
    const availability = courseAvailability(c);
    const when = availability?.activationLabel || 'prossima apertura';
    ctx.html(layout(ctx, { title: `Preiscrizione – ${c.title}`, noindex: true, body: html`<section class="wrap narrow block">
      <p><a href="/corsi/${c.slug}">${uiIcon('arrow-left')} Torna alla scheda del corso</a></p>
      <h1>Preiscrizione: ${c.title}</h1>
      <p>${availability?.availabilityNote || `Il corso verrà attivato a ${when}. Lascia i tuoi recapiti per effettuare la preiscrizione senza obbligo di pagamento immediato.`}</p>
      ${availability?.koreanNote ? html`<p class="flash">${availability.koreanNote}</p>` : ''}
      ${errorSummary(errors)}
      <form method="post" action="/corsi/${c.slug}/preiscrizione" class="form" novalidate>
        ${contactFields(ctx, { values, errors, compact: true })}
        <input type="hidden" name="source_page" value="${values.source_page || `/corsi/${c.slug}/preiscrizione`}">
        <input type="hidden" name="utm_campaign" value="${values.utm_campaign || ctx.query.utm_campaign || ''}">
        <button class="btn">Conferma la preiscrizione</button>
      </form></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/corsi/:slug/preiscrizione', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    return preenrollmentPage(ctx, c);
  });
  router.post('/corsi/:slug/preiscrizione', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    if (!rateLimit('preenrollment:' + ctx.ip, 8, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateRequestContact(ctx);
    if (Object.keys(errors).length) return preenrollmentPage(ctx, c, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } });
    const { ref, campaign } = sourceInfo(ctx);
    const cid = await db.tx(async (tx) => {
      const { id } = await upsertRequestContact(tx, ctx, data, { dedupe: ctx.settings.price_unlock.dedupe, source: ref, campaign });
      await tx.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, campaign, message) VALUES ($1,'info_request',$2,$3,$4,$5)`,
        [id, c.id, ref, campaign, `Preiscrizione al corso ${c.title} (attivazione gennaio 2027)`]);
      return id;
    });
    recordLeadEvent(ctx);
    await sendTemplate(db, config, ctx.settings, data.email, 'infoReceived', { name: data.first_name, course: `Preiscrizione: ${c.title}` });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'preiscrizione al corso', who: `${data.first_name} ${data.last_name}`, course: c.title, link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.flashNext(`Preiscrizione registrata per ${c.title}. Ti avviseremo appena il corso sarà attivo.`);
    ctx.redirect(`/corsi/${c.slug}`);
  });

  // Richiesta di iscrizione dopo lo sblocco (crea un evento CRM, nessun accesso viene attivato)
  router.post('/corsi/:slug/iscrizione', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    if (!(await isPriceUnlocked(db, ctx, c.id))) return ctx.redirect(`/corsi/${c.slug}/prezzo`);
    const { sha256 } = await import('../http/core.js');
    const u = (await db.query(`SELECT contact_id FROM price_unlocks WHERE token_hash = $1 ORDER BY id DESC LIMIT 1`, [sha256(ctx.cookies.mb_unlock || '')])).rows[0];
    if (u) await db.query(`INSERT INTO contact_events(contact_id, kind, course_id, message) VALUES ($1,'info_request',$2,'Richiesta di iscrizione dopo visualizzazione prezzo')`, [u.contact_id, c.id]);
    ctx.flashNext('Richiesta di iscrizione inviata: verrai ricontattata al più presto.');
    ctx.redirect(`/corsi/${c.slug}/prezzo`);
  });

  // ---- Landing page ----
  async function findLanding(slug) {
    return (await db.query(`SELECT id, slug, template, status, course_id, title, content, cover_file_id, promo_ends_at, online_from, online_until FROM landings WHERE slug = $1`, [slug])).rows[0];
  }
  async function publishedLanding(slug) {
    const l = await findLanding(slug);
    if (!l || !landingState(l).online) throw new HttpError(404, 'Questa pagina non è disponibile.');
    return l;
  }
  // Landing offline (spenta, scaduta o non ancora iniziata): messaggio o reindirizzamento scelto da Mariangela
  async function offlineLanding(ctx, l) {
    const k = l.content || {};
    const mode = OFFLINE_MODES[k.offline_mode] ? k.offline_mode : 'messaggio';
    if (mode === 'corso' && l.course_id) {
      const c = (await db.query(`SELECT slug FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0];
      if (c) return ctx.redirect(`/corsi/${c.slug}`, 302);
    }
    if (mode === 'catalogo') return ctx.redirect('/corsi', 302);
    if (mode === 'call') return ctx.redirect('/call', 302);
    if (mode === 'home') return ctx.redirect('/', 302);
    const text = String(k.offline_text || '').trim() || 'Questa pagina non è al momento disponibile. Scopri i corsi dell\'Academy oppure prenota una consulenza gratuita: ti aiuteremo a scegliere il percorso più adatto a te.';
    ctx.html(layout(ctx, { title: 'Pagina non disponibile', noindex: true, body: html`<section class="wrap narrow block lp-offline">
      <h1>${k.offline_title || 'Questa offerta non è più attiva'}</h1>${paragraphs(text)}
      <div class="btn-row"><a class="btn" href="/corsi">Consulta i corsi</a><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></div></section>` }), 410);
  }
  router.get('/l/:slug', async (ctx) => {
    const l = await findLanding(ctx.params.slug);
    if (!l || l.status === 'draft') throw new HttpError(404, 'Questa pagina non è disponibile.');
    if (!landingState(l).online) return offlineLanding(ctx, l);
    // Le statistiche interne si registrano soltanto dopo il consenso facoltativo.
    if (hasInternalStatsConsent(ctx)) {
      const seen = String(ctx.cookies.mb_lv || '').split('.').filter((x) => /^\d+$/.test(x));
      const isNew = !seen.includes(String(l.id));
      await db.query(`UPDATE landings SET views = views + 1, unique_views = unique_views + $2 WHERE id = $1`, [l.id, isNew ? 1 : 0]);
      if (isNew) ctx.setCookie('mb_lv', [...seen.slice(-29), l.id].join('.'), { maxAge: 86400 });
    } else if (ctx.cookies.mb_lv) ctx.clearCookie('mb_lv');
    const course = l.course_id ? (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0] : null;
    if (ctx.cookies.mb_ev === 'lead') { (ctx.trackEvents ||= []).push({ type: 'lead' }); ctx.clearCookie('mb_ev'); }
    ctx.html(await renderLanding(ctx, db, l, course));
  });
  // Modulo "Richiedi informazioni" delle landing senza corso collegato (es. trattamenti del centro benessere)
  router.post('/l/:slug/info', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    if (!rateLimit('info:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateRequestContact(ctx);
    if (Object.keys(errors).length) {
      const course = null;
      return ctx.html(await renderLanding(ctx, db, l, course, { formErrors: errors, formValues: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } }), 422);
    }
    const campaign = String(ctx.body.utm_campaign || '').slice(0, 120);
    const cid = await db.tx(async (c) => {
      const { id } = await upsertRequestContact(c, ctx, data, { dedupe: ctx.settings.price_unlock.dedupe, source: `/l/${l.slug}`, campaign });
      await c.query(`INSERT INTO contact_events(contact_id, kind, landing_id, source_page, campaign, message) VALUES ($1,'info_request',$2,$3,$4,$5)`, [id, l.id, `/l/${l.slug}`, campaign, data.message]);
      return id;
    });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'richiesta di informazioni', who: `${data.first_name} ${data.last_name} (landing ${l.title})`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    recordLeadEvent(ctx);
    ctx.flashNext('Grazie! Abbiamo ricevuto la tua richiesta: ti ricontatteremo al più presto.');
    ctx.redirect(`/l/${l.slug}#modulo`);
  });
  // Clic sui pulsanti della landing: conteggio e reindirizzamento (solo destinazioni fisse)
  router.get('/l/:slug/clic/:dest', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    const raw = ctx.params.dest;
    const k = l.content || {};
    const utm = ctx.query.utm_campaign ? `utm_campaign=${encodeURIComponent(String(ctx.query.utm_campaign).slice(0, 120))}` : '';
    const from = `from=${encodeURIComponent('/l/' + l.slug)}`;
    const qs = (base, extra = []) => { const p = [...extra, utm].filter(Boolean).join('&'); return p ? `${base}${base.includes('?') ? '&' : '?'}${p}` : base; };
    const coursePath = async (id, price) => {
      const c = (await db.query(`SELECT slug FROM courses WHERE id = $1 AND status = 'published'`, [id])).rows[0];
      return c ? qs(`/corsi/${c.slug}${price ? '/prezzo' : ''}`, price ? [from] : []) : `/l/${l.slug}`;
    };
    const wa = String(ctx.settings.academy?.whatsapp || '').replace(/\D/g, '');
    // destinazioni consentite: solo quelle previste, risolte lato server (nessun reindirizzamento libero)
    const resolve = async (target, block = {}) => {
      if (target === 'prezzo' || target === 'prezzo_collegato') return l.course_id ? qs(`/l/${l.slug}/prezzo`) : `/l/${l.slug}`;
      if (target === 'corso') return l.course_id ? coursePath(l.course_id, false) : `/l/${l.slug}`;
      if (target === 'call') return qs('/call', [l.course_id ? `corso=${l.course_id}` : '', from].filter(Boolean));
      if (target === 'catalogo') return '/corsi';
      if (target === 'whatsapp') return wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Ciao, vorrei informazioni: ' + l.title)}` : `/l/${l.slug}`;
      let m = /^corso:(\d+)$/.exec(target || ''); if (m) return coursePath(+m[1], false);
      m = /^prezzo:(\d+)$/.exec(target || ''); if (m) return coursePath(+m[1], true);
      if (target === 'url' && /^https:\/\//.test(block.btn_url || '')) return block.btn_url;
      return null;
    };
    let key; let to;
    if (['prezzo', 'call', 'whatsapp', 'corso'].includes(raw)) { key = raw; to = await resolve(raw); }
    else if (/^b\d{1,2}$/.test(raw)) { const b = (k.blocks || [])[+raw.slice(1)]; if (b) { key = `sezione-${+raw.slice(1) + 1}`; to = await resolve(b.btn_target, b); } }
    else if (/^[cp]\d+$/.test(raw) && (k.courses || []).map(Number).includes(+raw.slice(1))) { key = `${raw[0] === 'c' ? 'corso' : 'prezzo'}-${raw.slice(1)}`; to = await coursePath(+raw.slice(1), raw[0] === 'p'); }
    if (!to) throw new HttpError(404, 'Pagina non trovata.');
    if (hasInternalStatsConsent(ctx)) {
      await db.query(`UPDATE landings SET clicks = jsonb_set(clicks, ARRAY[$2::text], to_jsonb(COALESCE((clicks->>$2)::int, 0) + 1)) WHERE id = $1`, [l.id, key]);
    }
    ctx.redirect(to, 302);
  });
  router.get('/l/:slug/prezzo', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    if (!l.course_id) throw new HttpError(404, 'Nessun corso collegato a questa pagina.');
    const c = (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0];
    if (!c) throw new HttpError(404, 'Il corso collegato non è disponibile.');
    return pricePage(ctx, c, { landing: l });
  });
  router.post('/l/:slug/prezzo', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    const c = l.course_id && (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0];
    if (!c) throw new HttpError(404, 'Il corso collegato non è disponibile.');
    return handlePriceForm(ctx, c, l);
  });

  // ---- Prenotazione call gratuita: calendario → orario → dati ----
  const TZ = 'Europe/Rome';
  const fmt = (opts) => new Intl.DateTimeFormat('it-IT', { timeZone: TZ, ...opts });
  const fmtTime = (d) => fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(d));
  const fmtLong = (d) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(d));
  const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // conserva corso, provenienza e campagna mentre si sceglie giorno e orario
  function callQuery(ctx, values, extra) {
    const q = new URLSearchParams();
    const corso = values.course_id || ctx.query.corso; const from = values.source_page || ctx.query.from; const utm = values.utm_campaign || ctx.query.utm_campaign;
    if (/^\d+$/.test(String(corso || ''))) q.set('corso', corso);
    if (from && String(from).startsWith('/')) q.set('from', String(from).slice(0, 300));
    if (utm) q.set('utm_campaign', String(utm).slice(0, 120));
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    return `/call?${q}`;
  }

  function monthGrid(year, month, availableIso, selected, link) {
    const first = romeToUtc(year, month, 1, 12, 0);
    const lead = (romeParts(first).weekday + 6) % 7; // lunedì = 0
    const daysIn = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const today = romeParts(new Date()).iso;
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(html`<span class="cal-cell cal-empty" aria-hidden="true"></span>`);
    for (let d = 1; d <= daysIn; d++) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const n = availableIso.get(iso) || 0;
      const label = `${d} ${MONTHS[month - 1]}${n ? `, ${n} ${n === 1 ? 'orario disponibile' : 'orari disponibili'}` : ', nessun orario disponibile'}`;
      cells.push(n
        ? html`<a class="cal-cell cal-open ${iso === selected ? 'is-selected' : ''} ${iso === today ? 'is-today' : ''}" href="${link(iso)}" aria-label="${label}" ${iso === selected ? raw('aria-current="date"') : ''}>${d}</a>`
        : html`<span class="cal-cell cal-closed ${iso === today ? 'is-today' : ''}" aria-label="${label}">${d}</span>`);
    }
    return html`<div class="cal-grid" role="grid">${['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((w) => html`<span class="cal-head" role="columnheader">${w}</span>`)}${cells}</div>`;
  }

  async function callPage(ctx, { errors = {}, values = {} } = {}) {
    const b = ctx.settings.booking;
    const a = ctx.settings.academy || {};
    const courses = await publishedCourses(db);
    const days = await availableSlots(db, b);
    const avail = new Map(days.map((d) => [d.iso, d.slots.length]));
    const modes = (b.modes || []).filter((m) => ['telefono', 'video'].includes(m));
    const modeText = modes.length === 2 ? 'al telefono o in videochiamata' : modes[0] === 'video' ? 'in videochiamata' : 'al telefono';
    const minutes = Number(b.slot_minutes) || 30;
    const intro = html`<aside class="call-host">
        <img class="call-host-photo" src="${teacherPhoto(a)}" alt="${a.teacher_name || 'Mariangela'}" width="720" height="720">
        <h1>Prenota una consulenza gratuita${a.teacher_name ? html` con ${a.teacher_name}` : ''}</h1>
        <p>La consulenza dura ${minutes} minuti e si svolge ${modeText}. Parliamo della tua esperienza e del corso che vuoi seguire, senza obbligo di acquisto.</p>
      </aside>`;
    let main;
    if (!b.enabled || !days.length) {
      const fs = ctx.settings.price_form || {};
      main = html`<section class="call-panel">
        <h2>${b.enabled ? 'Al momento non ci sono orari disponibili' : 'Concordiamo insieme giorno e orario'}</h2>
        <p>Lascia il tuo numero e indica quando preferisci essere richiamata. Ti contatteremo per fissare la consulenza.</p>
        ${errorSummary(errors)}
        <form method="post" action="/call/richiamami" class="form" novalidate>${contactFields(ctx, { values, errors, courses })}
          <div class="field"><label for="f-when">Quando preferisci essere richiamata?</label><select id="f-when" name="when">
            ${[['', 'Indifferente'], ['mattina', 'Al mattino'], ['pomeriggio', 'Nel pomeriggio'], ['sera', 'In serata']].map(([v, l]) => html`<option value="${v}" ${values.when === v ? raw('selected') : ''}>${l}</option>`)}</select></div>
          <input type="hidden" name="source_page" value="${String(values.source_page || ctx.query.from || '/call').slice(0, 300)}"><input type="hidden" name="utm_campaign" value="${String(values.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn btn-block">Richiamami</button></form>
        ${void fs}</section>`;
    } else {
      // giorno selezionato: dalla richiesta, altrimenti il primo con orari liberi
      const wanted = String(values.day || ctx.query.giorno || '');
      const day = avail.has(wanted) ? wanted : days[0].iso;
      const monthParam = /^\d{4}-\d{2}$/.test(ctx.query.mese || '') ? ctx.query.mese : day.slice(0, 7);
      const [yy, mm] = monthParam.split('-').map(Number);
      const firstMonth = days[0].iso.slice(0, 7); const lastMonth = days[days.length - 1].iso.slice(0, 7);
      const shiftMonth = (n) => { const dt = new Date(Date.UTC(yy, mm - 1 + n, 1)); return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`; };
      const slots = days.find((d) => d.iso === day)?.slots || [];
      const chosenIso = String(values.slot || ctx.query.ora || '');
      const chosen = slots.find((x) => x.start.toISOString() === chosenIso);
      const dayLink = (iso) => callQuery(ctx, values, { mese: iso.slice(0, 7), giorno: iso });
      main = html`<section class="call-panel">
        <ol class="call-steps" aria-label="Passaggi">
          <li class="${!chosen ? 'is-current' : 'is-done'}">Giorno e orario</li><li class="${chosen ? 'is-current' : ''}">I tuoi dati</li><li>Conferma</li></ol>
        <div class="call-pick">
          <div class="call-month">
            <div class="cal-nav">
              ${monthParam > firstMonth ? html`<a href="${callQuery(ctx, values, { mese: shiftMonth(-1) })}" aria-label="Mese precedente">${uiIcon('chevron-left', { size: 20 })}</a>` : html`<span aria-hidden="true"></span>`}
              <h2>${cap(MONTHS[mm - 1])} ${yy}</h2>
              ${monthParam < lastMonth ? html`<a href="${callQuery(ctx, values, { mese: shiftMonth(1) })}" aria-label="Mese successivo">${uiIcon('chevron-right', { size: 20 })}</a>` : html`<span aria-hidden="true"></span>`}
            </div>
            ${monthGrid(yy, mm, avail, day, dayLink)}
          </div>
          <div class="call-times" id="orari">
            <h2>${cap(fmtLong(romeToUtc(...day.split('-').map(Number), 12, 0)))}</h2>
            ${errors.slot ? html`<p class="error" role="alert">${errors.slot}</p>` : ''}
            <div class="time-list">${slots.map((x) => html`<a class="time ${chosen && x.start.getTime() === chosen.start.getTime() ? 'is-selected' : ''}" href="${callQuery(ctx, values, { mese: day.slice(0, 7), giorno: day, ora: x.start.toISOString() })}#dati">${fmtTime(x.start)}</a>`)}</div>
          </div>
        </div>
        ${chosen ? html`<div class="call-form" id="dati">
          <p class="call-summary"><strong>${cap(fmtLong(chosen.start))}</strong>, dalle ${fmtTime(chosen.start)} alle ${fmtTime(chosen.end)} <a href="${callQuery(ctx, values, { mese: day.slice(0, 7), giorno: day })}#orari">Cambia</a></p>
          ${errorSummary(errors)}
          <form method="post" action="/call" class="form" novalidate>
            <input type="hidden" name="slot" value="${chosen.start.toISOString()}"><input type="hidden" name="day" value="${day}">
            ${modes.length > 1 ? html`<fieldset class="mode-pick"><legend>Come preferisci sentirci?</legend>${modes.map((m, i) => html`<label class="mode"><input type="radio" name="mode" value="${m}" ${(values.mode ? values.mode === m : i === 0) ? raw('checked') : ''}><span>${m === 'video' ? 'Videochiamata' : 'Telefono'}</span></label>`)}</fieldset>` : html`<input type="hidden" name="mode" value="${modes[0] || 'telefono'}">`}
            ${contactFields(ctx, { values: { ...values, course_id: values.course_id || ctx.query.corso }, errors, courses })}
            <input type="hidden" name="source_page" value="${String(values.source_page || ctx.query.from || '/call').slice(0, 300)}">
            <input type="hidden" name="utm_campaign" value="${String(values.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120)}">
            <button class="btn btn-block">Conferma la prenotazione</button></form></div>`
    : html`<p class="call-hint">Scegli un giorno evidenziato e poi l'orario che preferisci.</p>`}
      </section>`;
    }
    ctx.html(layout(ctx, { title: 'Prenota una consulenza gratuita', description: `Consulenza gratuita di ${minutes} minuti con Mary Beauty Expert Academy per scegliere il corso in base alla tua esperienza.`, body: html`<div class="wrap call-page">${intro}${main}</div>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/call', (ctx) => callPage(ctx));
  router.post('/call', async (ctx) => {
    if (!rateLimit('call:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const b = ctx.settings.booking;
    if (!b.enabled) return ctx.redirect('/call');
    const { data, errors } = validateRequestContact(ctx);
    if (!ctx.body.slot) errors.slot = 'Scegli un orario.';
    const mode = ['telefono', 'video'].includes(ctx.body.mode) ? ctx.body.mode : 'telefono';
    const values = { ...ctx.body, privacy: data.privacy, marketing: data.marketing };
    if (Object.keys(errors).length) return callPage(ctx, { errors, values });
    const { ref, campaign } = sourceInfo(ctx);
    let booked;
    try {
      booked = await db.tx(async (c) => {
        const { id } = await upsertRequestContact(c, ctx, data, { dedupe: ctx.settings.price_unlock.dedupe, source: ref, campaign });
        const txDb = { query: (s2, p2) => c.query(s2, p2) };
        const bk = await bookSlot(txDb, b, { contactId: id, courseId: data.course_id, startIso: ctx.body.slot, mode, notes: data.message });
        await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, campaign, data) VALUES ($1,'call_booked',$2,$3,$4,$5)`,
          [id, data.course_id, ref, campaign, { booking_id: bk.id }]);
        const token = (await import('../http/core.js')).randomToken(24);
        await c.query('UPDATE bookings SET cancel_token = $2 WHERE id = $1', [bk.id, token]);
        return { contactId: id, status: bk.status, token };
      });
    } catch (e) {
      if (e instanceof SlotTakenError) return callPage(ctx, { errors: { slot: 'Questo orario è appena stato prenotato da un\'altra persona: scegline un altro.' }, values: { ...values, slot: '' } });
      throw e;
    }
    const when = dateIt(ctx.body.slot, true);
    const canCancel = Number(b.cancel_hours) > 0;
    await sendTemplate(db, config, ctx.settings, data.email, 'callRequested', { name: data.first_name, when, confirmed: booked.status === 'confirmed',
      cancelLink: canCancel ? `${baseUrl(ctx, config)}/call/annulla/${booked.token}` : '', mode, site: baseUrl(ctx, config) });
    await notifyAdmin(db, config, ctx.settings, { kind: 'call', what: 'richiesta di call', who: `${data.first_name} ${data.last_name} (${when})`, course: '', link: `${baseUrl(ctx, config)}/admin/call/calendario` });
    recordLeadEvent(ctx);
    ctx.redirect(`/call/prenotata/${booked.token}`);
  });

  async function bookingByToken(token) {
    if (!/^[\w-]{20,60}$/.test(token)) return null;
    return (await db.query(`SELECT b.*, c.first_name FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.cancel_token = $1`, [token])).rows[0] || null;
  }
  router.get('/call/prenotata/:token', async (ctx) => {
    const bk = await bookingByToken(ctx.params.token);
    if (!bk) throw new HttpError(404, 'Prenotazione non trovata.');
    if (ctx.cookies.mb_ev === 'lead') { (ctx.trackEvents ||= []).push({ type: 'lead' }); ctx.clearCookie('mb_ev'); }
    const canCancel = Number(ctx.settings.booking?.cancel_hours) > 0 && bk.status !== 'cancelled';
    ctx.html(layout(ctx, { title: 'Consulenza prenotata', noindex: true, body: html`<section class="wrap narrow block call-done">
      <h1>${bk.status === 'confirmed' ? 'La tua consulenza è confermata' : 'Richiesta di prenotazione ricevuta'}</h1>
      <p class="call-summary"><strong>${cap(fmtLong(bk.starts_at))}</strong>, dalle ${fmtTime(bk.starts_at)} alle ${fmtTime(bk.ends_at)} · ${bk.mode === 'video' ? 'videochiamata' : 'telefono'}</p>
      <p>${bk.status === 'confirmed' ? 'Ti aspettiamo all\'orario indicato.' : 'Mariangela confermerà l\'appuntamento a breve.'} ${bk.mode === 'video' ? 'Riceverai il link della videochiamata prima dell\'appuntamento.' : 'Ti chiameremo al numero che hai indicato.'}</p>
      <div class="btn-row"><a class="btn" href="/call/ics/${ctx.params.token}">Aggiungi al calendario</a><a class="btn btn-outline" href="/corsi">Consulta i corsi</a></div>
      ${canCancel ? html`<p class="small">Un imprevisto? Puoi <a href="/call/annulla/${ctx.params.token}">annullare la consulenza</a>.</p>` : ''}</section>` }));
  });
  // File .ics da aggiungere al calendario del telefono o del computer
  router.get('/call/ics/:token', async (ctx) => {
    const bk = await bookingByToken(ctx.params.token);
    if (!bk || bk.status === 'cancelled') throw new HttpError(404, 'Prenotazione non trovata.');
    const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const esc = (t) => String(t).replace(/[\;,]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
    const name = ctx.settings.academy?.name || 'Mary Beauty Expert Academy';
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mary Beauty Expert Academy//Call//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      `UID:call-${bk.id}@academy`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(bk.starts_at)}`, `DTEND:${z(bk.ends_at)}`,
      `SUMMARY:${esc(`Consulenza conoscitiva – ${name}`)}`, `DESCRIPTION:${esc(bk.mode === 'video' ? 'Videochiamata: riceverai il collegamento prima dell\'appuntamento.' : 'Ti chiameremo al numero indicato.')}`,
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    ctx.send(ics, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="call-mary-beauty.ics"' });
  });

  // Nessun orario disponibile: raccolta del contatto per essere richiamata
  router.post('/call/richiamami', async (ctx) => {
    if (!rateLimit('info:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateRequestContact(ctx);
    if (Object.keys(errors).length) return callPage(ctx, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } });
    const when = { mattina: 'al mattino', pomeriggio: 'nel pomeriggio', sera: 'in serata' }[ctx.body.when] || 'in qualsiasi momento';
    const { ref, campaign } = sourceInfo(ctx);
    const cid = await db.tx(async (c) => {
      const { id } = await upsertRequestContact(c, ctx, data, { dedupe: ctx.settings.price_unlock.dedupe, source: ref, campaign });
      await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, campaign, message) VALUES ($1,'info_request',$2,$3,$4,$5)`,
        [id, data.course_id, ref, campaign, `Chiede di essere richiamata ${when}.${data.message ? ` ${data.message}` : ''}`]);
      const st = (await c.query(`SELECT id FROM crm_statuses WHERE label = 'Da ricontattare'`)).rows[0];
      if (st) await c.query(`UPDATE contacts SET status_id = $2, next_followup_at = COALESCE(next_followup_at, now()) WHERE id = $1 AND (status_id IS NULL OR status_id = (SELECT id FROM crm_statuses ORDER BY is_default DESC, position LIMIT 1))`, [id, st.id]);
      return id;
    });
    await notifyAdmin(db, config, ctx.settings, { kind: 'call', what: 'richiesta di essere richiamata', who: `${data.first_name} ${data.last_name} (${when})`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    recordLeadEvent(ctx);
    ctx.flashNext('Grazie! Ti richiameremo al più presto.');
    ctx.redirect('/call');
  });

  // ---- Annullamento online della call (link personale nell'email di conferma) ----
  async function bookingByCancelToken(token) {
    if (!/^[\w-]{20,60}$/.test(token)) return null;
    return (await db.query(`SELECT b.*, c.first_name, c.last_name, c.id AS cid FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.cancel_token = $1`, [token])).rows[0] || null;
  }
  const cancelAllowed = (ctx, bk) => {
    const h = Number(ctx.settings.booking?.cancel_hours) || 0;
    return h > 0 && ['pending', 'confirmed'].includes(bk.status) && new Date(bk.starts_at).getTime() - Date.now() >= h * 3600_000;
  };
  router.get('/call/annulla/:token', async (ctx) => {
    const bk = await bookingByCancelToken(ctx.params.token);
    if (!bk) throw new HttpError(404, 'Link non valido.');
    const ok = cancelAllowed(ctx, bk);
    ctx.html(layout(ctx, { title: 'Annulla la consulenza', noindex: true, body: html`<section class="wrap narrow block"><h1>Annulla la consulenza</h1>
      <p>Consulenza prevista per <strong>${dateIt(bk.starts_at, true)}</strong>.</p>
      ${bk.status === 'cancelled' ? html`<p>Questa consulenza è già stata annullata.</p>`
    : ok ? html`<form method="post" action="/call/annulla/${ctx.params.token}">${csrfField(ctx)}<button class="btn">Conferma annullamento</button></form>`
      : html`<p>Non è più possibile annullare questa consulenza dal sito. Contatta l'Academy.</p><p><a class="btn btn-outline" href="/contatti">Contatta l’Academy</a></p>`}</section>` }));
  });
  router.post('/call/annulla/:token', async (ctx) => {
    const bk = await bookingByCancelToken(ctx.params.token);
    if (!bk) throw new HttpError(404, 'Link non valido.');
    if (!cancelAllowed(ctx, bk)) throw new HttpError(400, 'Non è più possibile annullare questa consulenza dal sito.');
    await db.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [bk.id]);
    if (bk.cid) await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'note',$2)`, [bk.cid, `Call del ${dateIt(bk.starts_at, true)} annullata online dalla persona`]);
    await notifyAdmin(db, config, ctx.settings, { kind: 'call', what: 'call annullata', who: `${bk.first_name || ''} ${bk.last_name || ''} (${dateIt(bk.starts_at, true)})`, course: '', link: `${baseUrl(ctx, config)}/admin/call/${bk.id}` });
    ctx.flashNext('Consulenza annullata. Puoi prenotare un nuovo appuntamento.');
    ctx.redirect('/call');
  });

  // ---- Contatti e richiesta informazioni ----
  async function contactPage(ctx, { errors = {}, values = {} } = {}) {
    const a = ctx.settings.academy; const wa = String(a.whatsapp || '').replace(/\D/g, '');
    const courses = await publishedCourses(db);
    ctx.html(layout(ctx, { title: 'Contatti', description: 'Contatta Mary Beauty Expert Academy per informazioni sui corsi online o per prenotare una consulenza gratuita.', body: html`<section class="wrap narrow block"><h1>Contatti</h1>
      <ul class="list plain">${a.email ? html`<li>Email: <a href="mailto:${a.email}">${a.email}</a></li>` : ''}${a.phone ? html`<li>Telefono: <a href="tel:${a.phone}">${a.phone}</a></li>` : ''}
      ${wa ? html`<li><a href="https://wa.me/${wa}" target="_blank" rel="noopener">${brandIcon('whatsapp')}Scrivici su WhatsApp</a></li>` : ''}</ul>
      <p><a class="btn btn-outline" href="/call">Prenota una consulenza gratuita</a></p>
      <h2>Richiedi informazioni</h2>${errorSummary(errors)}
      <form method="post" action="/contatti" class="form" novalidate>${contactFields(ctx, { values, errors, courses })}<button class="btn">Invia la richiesta</button></form></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/contatti', (ctx) => contactPage(ctx));
  router.post('/contatti', async (ctx) => {
    if (!rateLimit('info:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateRequestContact(ctx);
    if (Object.keys(errors).length) return contactPage(ctx, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } });
    const cid = await db.tx(async (c) => {
      const { id } = await upsertRequestContact(c, ctx, data, { dedupe: ctx.settings.price_unlock.dedupe, source: '/contatti' });
      await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, message) VALUES ($1,'info_request',$2,'/contatti',$3)`, [id, data.course_id, data.message]);
      return id;
    });
    const course = data.course_id ? (await db.query('SELECT title FROM courses WHERE id = $1', [data.course_id])).rows[0]?.title || '' : '';
    await sendTemplate(db, config, ctx.settings, data.email, 'infoReceived', { name: data.first_name, course });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'richiesta di informazioni', who: `${data.first_name} ${data.last_name}`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.flashNext('Richiesta inviata. Ti risponderemo ai recapiti indicati.');
    ctx.redirect('/contatti');
  });

  // ---- Testi legali (modificabili da admin) ----
  const legal = (key, title) => (ctx) => {
    const text = ctx.settings.legal?.[key] || '';
    const descriptions = {
      privacy_html: 'Informativa sul trattamento dei dati personali, sui diritti delle utenti e sui contatti del titolare.',
      terms_html: 'Condizioni di vendita e fruizione dei corsi online di Mary Beauty Expert Academy.',
      cookie_html: 'Informativa sui cookie necessari, sulle preferenze facoltative e sui contenuti video esterni.',
    };
    ctx.html(layout(ctx, { title, description: descriptions[key], body: html`<section class="wrap narrow block legal-copy"><h1>${title}</h1>
      <p class="flash">${LEGAL_NOTICE}</p>
      ${text ? paragraphs(text) : html`<p class="empty">Il documento non è ancora disponibile. Per informazioni, <a href="/contatti">contatta l’Academy</a>.</p>`}
      ${key === 'cookie_html' ? html`<section id="preferenze" class="edit-box"><h2>Le tue preferenze</h2>
        <p>I cookie necessari sono sempre attivi. Puoi scegliere separatamente gli strumenti facoltativi e modificare la scelta in qualsiasi momento.</p>
        <form method="post" action="/consenso" class="form">${csrfField(ctx)}<input type="hidden" name="choice" value="preferences"><input type="hidden" name="back" value="/cookie#preferenze">
          <div class="check"><input id="cookie-stats" name="stats" type="checkbox" value="1" ${hasInternalStatsConsent(ctx) ? raw('checked') : ''}><label for="cookie-stats">Statistiche interne delle pagine promozionali</label></div>
          <div class="check"><input id="cookie-google" name="google" type="checkbox" value="1" ${hasGoogleConsent(ctx) ? raw('checked') : ''} ${ctx.settings.tracking?.google_tag_id ? '' : raw('disabled')}><label for="cookie-google">Google Tag (Analytics o Google Ads)${ctx.settings.tracking?.google_tag_id ? '' : ' (non configurato)'}</label></div>
          <div class="check"><input id="cookie-meta" name="meta" type="checkbox" value="1" ${hasMetaConsent(ctx) ? raw('checked') : ''} ${ctx.settings.tracking?.meta_pixel_id ? '' : raw('disabled')}><label for="cookie-meta">Meta Pixel (misurazione pubblicitaria)${ctx.settings.tracking?.meta_pixel_id ? '' : ' (non configurato)'}</label></div>
          <div class="check"><input id="cookie-media" name="media" type="checkbox" value="1" ${ctx.cookies.mb_media === 'yes' ? raw('checked') : ''}><label for="cookie-media">Ricorda il consenso al caricamento dei video YouTube/Vimeo</label></div>
          <button class="btn">Salva le preferenze</button><button class="btn btn-outline" name="necessary" value="1">Rifiuta gli strumenti facoltativi</button>
        </form></section>` : ''}
      <p><a href="/privacy">Privacy</a> · <a href="/cookie">Cookie</a> · <a href="/termini">Condizioni di vendita</a> · <a href="/contatti">Contatti</a></p></section>` }));
  };
  router.get('/privacy', legal('privacy_html', 'Informativa sulla privacy'));
  router.get('/termini', legal('terms_html', 'Condizioni di vendita'));
  router.get('/cookie', legal('cookie_html', 'Informativa sui cookie'));

  // Riapre il banner dei cookie per modificare il consenso
  router.get('/consenso/modifica', (ctx) => ctx.redirect('/cookie#preferenze'));

  // Newsletter dal footer: solo email + consenso promozionale esplicito
  router.post('/newsletter', async (ctx) => {
    if (!rateLimit('news:' + ctx.ip, 5, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { normalizeEmail, isEmail } = await import('../services/auth.js');
    const email = normalizeEmail(ctx.body.email);
    const back = String(ctx.body.back || '/'); const to = back.startsWith('/') && !back.startsWith('//') ? back : '/';
    if (ctx.body.website || !isEmail(email) || ctx.body.marketing !== '1') { ctx.flashNext('Per iscriverti inserisci un\'email valida e dai il consenso a ricevere le comunicazioni.', 'err'); return ctx.redirect(to); }
    const cid = await db.tx(async (c) => {
      const ex = (await c.query('SELECT id FROM contacts WHERE lower(email) = $1 ORDER BY id LIMIT 1', [email])).rows[0];
      let id = ex?.id;
      if (id) await c.query(`UPDATE contacts SET marketing_consent = true, marketing_consent_at = now(), privacy_ack_at = COALESCE(privacy_ack_at, now()), updated_at = now() WHERE id = $1`, [id]);
      else id = (await c.query(`INSERT INTO contacts(email, marketing_consent, marketing_consent_at, privacy_ack_at, first_source, origin, status_id)
        VALUES ($1, true, now(), now(), 'newsletter', 'web', (SELECT id FROM crm_statuses ORDER BY is_default DESC, position LIMIT 1)) RETURNING id`, [email])).rows[0].id;
      await c.query(`INSERT INTO contact_events(contact_id, kind, source_page, message) VALUES ($1,'manual',$2,'Iscrizione alla newsletter dal sito')`, [id, to.slice(0, 300)]);
      return id;
    });
    void cid;
    ctx.setCookie('mb_ev', 'lead', { maxAge: 120 });
    ctx.flashNext('Iscrizione agli aggiornamenti sui corsi completata.');
    ctx.redirect(to);
  });

  // Recesso dal contratto (funzione di recesso online): registra la richiesta e invia la conferma di ricezione
  async function withdrawalPage(ctx, { errors = {}, values = {} } = {}) {
    ctx.html(layout(ctx, { title: 'Recedi dal contratto', noindex: true, body: html`<section class="wrap narrow block">
      <h1>Recedi dal contratto</h1>
      <p>Con questo modulo puoi comunicare la tua decisione di recedere dal contratto di acquisto di un corso. Riceverai una conferma con data e ora della richiesta. Le condizioni e i termini del recesso sono indicati nelle <a href="/termini">condizioni di vendita</a>.</p>
      ${errorSummary(errors)}
      <form method="post" action="/recesso" class="form" novalidate>${csrfField(ctx)}
        <div class="grid2">
          ${field('first_name', 'Nome', { value: values.first_name ?? ctx.user?.first_name, error: errors.first_name, required: true, autocomplete: 'given-name' })}
          ${field('last_name', 'Cognome', { value: values.last_name ?? ctx.user?.last_name, error: errors.last_name, required: true, autocomplete: 'family-name' })}
          ${field('email', 'Email usata per l\'acquisto', { type: 'email', value: values.email ?? ctx.user?.email, error: errors.email, required: true, autocomplete: 'email' })}
          ${field('order', 'Numero d\'ordine (se lo conosci)', { value: values.order })}
        </div>
        ${field('course', 'Corso a cui si riferisce il recesso', { value: values.course, error: errors.course, required: true })}
        ${field('message', 'Note (facoltative)', { value: values.message, textarea: true })}
        <div class="check ${errors.confirm ? 'has-error' : ''}"><input type="checkbox" id="f-confirm" name="confirm" value="1" required><label for="f-confirm">Comunico di voler recedere dal contratto relativo al corso indicato. <span class="req">*</span></label>${errors.confirm ? html`<p class="error">${errors.confirm}</p>` : ''}</div>
        <button class="btn">Conferma il recesso</button></form></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/recesso', (ctx) => withdrawalPage(ctx));
  router.post('/recesso', async (ctx) => {
    if (!rateLimit('recesso:' + ctx.ip, 5, 60 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova più tardi.');
    const { normalizeEmail, isEmail } = await import('../services/auth.js');
    const b = ctx.body; const errors = {};
    const v = { first_name: String(b.first_name || '').trim().slice(0, 80), last_name: String(b.last_name || '').trim().slice(0, 80), email: normalizeEmail(b.email),
      order: String(b.order || '').trim().slice(0, 40), course: String(b.course || '').trim().slice(0, 200), message: String(b.message || '').trim().slice(0, 2000) };
    if (!v.first_name) errors.first_name = 'Inserisci il nome.';
    if (!v.last_name) errors.last_name = 'Inserisci il cognome.';
    if (!isEmail(v.email)) errors.email = 'Inserisci un indirizzo email valido.';
    if (!v.course) errors.course = 'Indica il corso.';
    if (b.confirm !== '1') errors.confirm = 'Conferma la richiesta di recesso.';
    if (Object.keys(errors).length) return withdrawalPage(ctx, { errors, values: v });
    const now = new Date();
    const receiptToken = crypto.randomBytes(32).toString('hex');
    const receiptHash = crypto.createHash('sha256').update(receiptToken).digest('hex');
    const receipt = { tipo: 'Conferma di ricezione della comunicazione di recesso', ricevuta_il: now.toISOString(),
      destinatario: ctx.settings.academy.company_info, email_destinatario: ctx.settings.academy.email, richiesta: v,
      nota: 'Questa conferma attesta la ricezione della comunicazione, non l’esito della valutazione né un rimborso già eseguito.' };
    const text = `Richiesta di recesso ricevuta il ${dateIt(now, true)} – corso: ${v.course}${v.order ? ` – ordine n. ${v.order}` : ''}${v.message ? ` – note: ${v.message}` : ''}`;
    const cid = await db.tx(async (c) => {
      let id = (await c.query('SELECT id FROM contacts WHERE lower(email) = $1 ORDER BY id LIMIT 1', [v.email])).rows[0]?.id;
      if (!id) id = (await c.query(`INSERT INTO contacts(first_name, last_name, email, origin, first_source) VALUES ($1,$2,$3,'web','recesso') RETURNING id`, [v.first_name, v.last_name, v.email])).rows[0].id;
      await c.query(`INSERT INTO contact_events(contact_id, kind, message, data) VALUES ($1,'manual',$2,$3)`, [id, text, { type: 'recesso', order: v.order, course: v.course, at: now.toISOString(), receipt_hash: receiptHash, receipt }]);
      return id;
    });
    await sendTemplate(db, config, ctx.settings, v.email, 'withdrawal', { name: v.first_name, at: dateIt(now, true), course: v.course, order: v.order });
    await notifyAdmin(db, config, ctx.settings, { kind: 'sale', what: 'richiesta di recesso', who: `${v.first_name} ${v.last_name}`, course: v.course, link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.html(layout(ctx, { title: 'Recesso ricevuto', noindex: true, body: html`<section class="wrap narrow block"><h1>Richiesta di recesso ricevuta</h1>
      <p>Abbiamo registrato la tua richiesta il <strong>${dateIt(now, true)}</strong> per il corso <strong>${v.course}</strong>${v.order ? html` (ordine n. ${v.order})` : ''}.</p>
      <p><a class="btn" href="/recesso/conferma/${receiptToken}">Scarica la conferma con data, ora e contenuto</a></p>
      <p>Conserva la copia scaricata. ${config.emailEnabled ? html`È previsto anche l’invio all’indirizzo ${v.email}: se non la ricevi, contatta l’Academy.` : 'Le email automatiche non sono attualmente attive.'} La comunicazione sarà valutata dall’Academy; questa ricevuta non indica un rimborso già eseguito.</p></section>` }));
  });

  router.get('/recesso/conferma/:token', async (ctx) => {
    if (!/^[a-f0-9]{64}$/.test(ctx.params.token)) throw new HttpError(404, 'Conferma non disponibile.');
    const hash = crypto.createHash('sha256').update(ctx.params.token).digest('hex');
    const event = (await db.query("SELECT data FROM contact_events WHERE data->>'receipt_hash' = $1 AND data->>'type' = 'recesso' LIMIT 1", [hash])).rows[0];
    if (!event) throw new HttpError(404, 'Conferma non disponibile.');
    ctx.send(confirmationText(event.data.receipt), { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="conferma-recesso.txt"', 'Referrer-Policy': 'no-referrer' });
  });

  router.post('/consenso', (ctx) => {
    const all = ctx.body.choice === 'all' && ctx.body.necessary !== '1';
    const preferences = ctx.body.choice === 'preferences' && ctx.body.necessary !== '1';
    const selected = (key) => all || (preferences && ctx.body[key] === '1');
    const maxAge = 186 * 86400;
    ctx.setCookie('mb_consent', all ? 'all' : preferences ? 'custom' : 'necessary', { maxAge });
    ctx.setCookie('mb_stats', selected('stats') ? 'yes' : 'no', { maxAge });
    ctx.setCookie('mb_google', ctx.settings.tracking?.google_tag_id && selected('google') ? 'yes' : 'no', { maxAge });
    ctx.setCookie('mb_meta', ctx.settings.tracking?.meta_pixel_id && selected('meta') ? 'yes' : 'no', { maxAge });
    ctx.setCookie('mb_media', selected('media') ? 'yes' : 'no', { maxAge });
    // Una nuova scelta non deve riutilizzare dati o conversioni raccolti in precedenza.
    ctx.clearCookie('mb_lv');
    ctx.clearCookie('mb_ev');
    const back = String(ctx.body.back || '/');
    ctx.redirect(back.startsWith('/') && !back.startsWith('//') ? back : '/');
  });

  // File pubblici (copertine, gallerie). I materiali riservati passano da /area/file/:id
  router.get('/file/:id', async (ctx) => {
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, 'File non trovato.');
    const f = (await db.query('SELECT name, mime, data FROM files WHERE id = $1 AND is_public', [ctx.params.id])).rows[0];
    if (!f) throw new HttpError(404, 'File non trovato.');
    ctx.res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    ctx.send(f.data, { 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=86400', 'Content-Disposition': `inline; filename="${encodeURIComponent(f.name)}"` });
  });

  router.get('/robots.txt', (ctx) => {
    const host = ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host;
    const base = config.publicBaseUrl || `${ctx.req.headers['x-forwarded-proto'] || 'https'}://${host}`;
    return ctx.send(`User-agent: *\nDisallow: /admin\nDisallow: /area\nDisallow: /corsi/*/prezzo\nDisallow: /l/*/prezzo\nSitemap: ${base}/sitemap.xml\n`, { 'Content-Type': 'text/plain; charset=utf-8' });
  });
  router.get('/sitemap.xml', async (ctx) => {
    const host = ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host;
    const base = config.publicBaseUrl || `${ctx.req.headers['x-forwarded-proto'] || 'https'}://${host}`;
    const courses = (await db.query(`SELECT slug, updated_at FROM courses WHERE status = 'published' ORDER BY position`)).rows;
    const lps = (await db.query(`SELECT slug, updated_at, online_from, online_until, content FROM landings WHERE status = 'published'`)).rows
      .filter((l) => landingState(l).online && l.content?.noindex !== true);
    const urls = [['/', null], ['/academy', null], ['/corsi', null], ['/formazione', null], ['/call', null], ['/contatti', null],
      ['/privacy', null], ['/cookie', null], ['/termini', null],
      ...courses.map((c) => [`/corsi/${c.slug}`, c.updated_at]), ...lps.map((l) => [`/l/${l.slug}`, l.updated_at])];
    const x = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    ctx.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${x(base + u)}</loc>${d ? `<lastmod>${new Date(d).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`,
      { 'Content-Type': 'application/xml; charset=utf-8' });
  });
  router.get('/salute', async (ctx) => { await db.query('SELECT 1'); ctx.json({ ok: true }); });
  void config; void esc;
}
