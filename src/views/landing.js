// Rendering delle landing page dai tre modelli predefiniti. Le sezioni vuote non vengono mostrate.
// Nessun prezzo viene mai letto qui: il prezzo si vede solo su /l/:slug/prezzo dopo lo sblocco.
import { html, raw, paragraphs, videoBlock, dateIt } from './html.js';
import { brandIcon } from './icons.js';
import { layout } from './layout.js';
import { imageGrid, beforeAfter, contactFields, teacherPhoto } from './components.js';
import { LANDING_ACCENTS, LANDING_HEROES, sectionOrder, sectionVisible } from '../services/landings.js';

export const LANDING_TEMPLATES = {
  elegante: 'Elegante – copertina nera con logo e titoli in rosa, atmosfera esclusiva',
  essenziale: 'Essenziale – copertina chiara e luminosa, lettura semplice e diretta',
  evidenza: 'In evidenza – titolo di grande impatto, ideale per offerte e campagne',
};

// Titoli predefiniti delle sezioni (modificabili da Mariangela nel gestionale)
export const LANDING_HEADINGS = {
  eyebrow: 'Mary Beauty Expert Academy',
  description_title: 'Il percorso',
  benefits_title: 'Cosa imparerai',
  program_title: 'Il programma',
  results_title: 'Le competenze che acquisirai',
  teacher_title: 'La docente',
  videos_title: 'Guarda come lavoriamo',
  gallery_title: 'Dal nostro laboratorio',
  reviews_title: 'Le parole delle allieve',
  ba_title: 'Prima e dopo',
  faq_title: 'Domande frequenti',
  courses_title: 'I percorsi formativi',
  form_title: 'Accedi al prezzo riservato',
  form_text: 'Compila il modulo per visualizzare il prezzo del corso. L’invio non comporta alcun obbligo di acquisto.',
  info_title: 'Richiedi informazioni',
  info_text: 'Indica il corso che ti interessa e le tue domande. Ti risponderemo ai recapiti indicati.',
  final_title: 'Quale corso è adatto alla tua esperienza?',
  final_text: 'Prenota una consulenza gratuita con Mariangela per parlare della tua preparazione e del corso che vuoi seguire.',
};

export async function renderLanding(ctx, db, l, course, { preview = false, formErrors = {}, formValues = {} } = {}) {
  const k = l.content || {};
  const T = (key) => (k[key] && String(k[key]).trim()) || LANDING_HEADINGS[key];
  const a = ctx.settings.academy || {};
  const wa = String(a.whatsapp || '').replace(/\D/g, '');
  const utm = ctx.query.utm_campaign ? `?utm_campaign=${encodeURIComponent(String(ctx.query.utm_campaign).slice(0, 120))}` : '';
  const go = (dest) => (preview ? '#' : `/l/${l.slug}/clic/${dest}${utm}`);
  const priceHref = k.cta_target === 'corso' ? go('corso') : go('prezzo');
  const ctaLabel = k.cta_label || 'Vedi il prezzo';
  const reviews = course && k.show_reviews ? (await db.query('SELECT author, body FROM reviews WHERE course_id = $1 AND published AND authorized ORDER BY created_at DESC', [course.id])).rows : [];
  const ctas = (light = false) => html`<div class="btn-row lp-ctas">
    ${course ? html`<a class="btn" href="${priceHref}">${ctaLabel}</a>` : ''}
    ${!course && k.show_form ? html`<a class="btn" href="#modulo">${k.cta_label && k.cta_label !== 'Scopri il prezzo' ? k.cta_label : 'Richiedi informazioni'}</a>` : ''}
    ${k.show_call !== false ? html`<a class="btn ${light ? 'btn-light' : 'btn-outline'}" href="${go('call')}">${k.call_label || 'Prenota una consulenza gratuita'}</a>` : ''}
    ${k.show_whatsapp && wa ? html`<a class="btn ${light ? 'btn-light' : 'btn-outline'}" href="${go('whatsapp')}" target="_blank" rel="noopener">${brandIcon('whatsapp')}${k.whatsapp_label || 'Scrivici su WhatsApp'}</a>` : ''}
  </div>`;
  const sec = (title, content, cls = '') => (content && String(content).trim() ? html`<section class="lp-section ${cls}"><h2 class="lp-h2">${title}</h2>${content}</section>` : '');
  const list = (text, cls) => {
    const items = String(text || '').split('\n').map((x) => x.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);
    return items.length ? html`<ol class="${cls}">${items.map((x) => html`<li>${x}</li>`)}</ol>` : '';
  };
  const teacherText = k.teacher_text || a.teacher_bio;
  const teacher = k.show_teacher && teacherText ? html`<section class="lp-section lp-teacher">
      <h2 class="lp-h2">${T('teacher_title')}</h2>${a.teacher_name ? html`<p class="lp-teacher-name">${a.teacher_name}</p>` : ''}
      <div class="teacher-article"><img class="lp-teacher-photo" src="${teacherPhoto(a)}" alt="${a.teacher_name || 'La docente'}" loading="lazy" width="720" height="720">${paragraphs(teacherText)}</div></section>` : '';

  // Sezioni personalizzate create da Mariangela (titolo, testo, immagine, video, pulsante con destinazione scelta)
  const blocks = (Array.isArray(k.blocks) ? k.blocks : []).map((b, i) => ({ ...b, i })).filter((b) => b.title || b.text || b.image_id || b.video_url);
  const blockHref = (b) => (b.btn_target === 'modulo' ? '#modulo' : go(`b${b.i}`));
  const blocksHtml = blocks.map((b) => html`<section class="lp-section lp-block lp-block-${b.layout || 'img-left'}">
      ${b.image_id ? html`<img class="lp-block-img" src="/file/${b.image_id}" alt="${b.title || ''}" loading="lazy">` : ''}
      <div class="lp-block-text">${b.title ? html`<h2 class="lp-h2">${b.title}</h2>` : ''}${paragraphs(b.text)}
        ${b.video_url ? videoBlock(b.video_url, b.title || l.title) : ''}
        ${b.btn_label && b.btn_target ? html`<p><a class="btn" href="${blockHref(b)}" ${b.btn_target === 'whatsapp' || b.btn_target === 'url' ? raw('target="_blank" rel="noopener"') : ''}>${b.btn_label}</a></p>` : ''}</div>
    </section>`);
  const videos = [...(k.video_url ? [{ url: k.video_url, title: '' }] : []), ...(Array.isArray(k.videos) ? k.videos : [])].filter((v) => v && v.url);
  const videosHtml = videos.length ? html`<section class="lp-section lp-videos"><h2 class="lp-h2">${T('videos_title')}</h2>${videos.map((v) => html`<figure class="lp-video">${videoBlock(v.url, v.title || l.title)}${v.title ? html`<figcaption>${v.title}</figcaption>` : ''}</figure>`)}</section>` : '';
  const showcaseIds = (Array.isArray(k.courses) ? k.courses : []).map(Number).filter(Number.isInteger);
  const showcase = showcaseIds.length ? (await db.query(`SELECT id, slug, title, subtitle, cover_file_id FROM courses WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::bigint) AND status = 'published'`, [JSON.stringify(showcaseIds)])).rows
    .sort((x, y) => showcaseIds.indexOf(Number(x.id)) - showcaseIds.indexOf(Number(y.id))) : [];
  const showcaseHtml = showcase.length ? html`<section class="lp-section"><h2 class="lp-h2">${T('courses_title')}</h2><div class="cards">${showcase.map((c) => html`<article class="card">
      ${c.cover_file_id ? html`<img class="card-img" src="/file/${c.cover_file_id}" alt="" loading="lazy">` : html`<div class="card-img card-img-placeholder" aria-hidden="true"><img src="/static/img/logo-192.jpg" alt=""></div>`}
      <div class="card-body"><h3>${c.title}</h3>${c.subtitle ? html`<p>${c.subtitle}</p>` : ''}
      <div class="btn-row"><a class="btn btn-small" href="${go(`c${c.id}`)}">Programma e dettagli</a><a class="btn btn-small btn-outline" href="${go(`p${c.id}`)}">Vedi il prezzo</a></div></div></article>`)}</div></section>` : '';

  const benefits = String(k.benefits || '').split('\n').map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  const benefitsHtml = benefits.length ? html`<section class="lp-section"><h2 class="lp-h2">${T('benefits_title')}</h2><ul class="lp-benefits">${benefits.map((b) => html`<li>${b}</li>`)}</ul></section>` : '';
  const deadline = k.show_deadline && l.promo_ends_at && new Date(l.promo_ends_at) > new Date();
  const heroMode = l.cover_file_id && LANDING_HEROES[k.hero] ? k.hero : 'centrato';
  const coverInHero = heroMode !== 'centrato';
  const hero = html`<section class="lp-hero lp-${l.template} lp-hero-${heroMode}">
    ${heroMode === 'sfondo' ? html`<img class="lp-hero-bg" src="/file/${l.cover_file_id}" alt="" aria-hidden="true">` : ''}
    <div class="wrap lp-hero-inner">
    <div class="lp-hero-text">
    ${l.template === 'elegante' && heroMode === 'centrato' ? html`<img class="lp-hero-logo" src="/static/img/logo-512.jpg" alt="Mary Beauty Expert" width="120" height="120">` : ''}
    <p class="lp-eyebrow">${T('eyebrow')}</p>
    <h1>${l.title}</h1>
    ${k.subtitle ? html`<p class="lp-lead">${k.subtitle}</p>` : ''}
    ${deadline ? html`<p class="lp-deadline">Condizioni riservate valide fino al ${dateIt(l.promo_ends_at, true)}</p>` : ''}
    ${ctas(l.template !== 'essenziale' || heroMode === 'sfondo')}</div>
    ${heroMode === 'diviso' ? html`<img class="lp-hero-cover" src="/file/${l.cover_file_id}" alt="${l.title}">` : ''}
    </div></section>`;
  const form = k.show_form ? (course
    ? html`<section class="lp-section lp-form" id="modulo"><p class="lp-eyebrow">Quota riservata</p><h2 class="lp-h2">${k.form_title && k.form_title !== 'Scopri il prezzo' ? k.form_title : LANDING_HEADINGS.form_title}</h2>
        <p class="lp-form-intro">${T('form_text')}</p>
        <form method="post" action="${preview ? '#' : `/l/${l.slug}/prezzo`}" class="form" novalidate>${contactFields(ctx, { values: {}, compact: true })}
          <input type="hidden" name="source_page" value="/l/${l.slug}"><input type="hidden" name="utm_campaign" value="${String(ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn btn-block" ${preview ? raw('disabled') : ''}>${ctaLabel}</button></form></section>`
    : html`<section class="lp-section lp-form" id="modulo"><h2 class="lp-h2">${k.form_title && k.form_title !== 'Scopri il prezzo' ? k.form_title : T('info_title')}</h2>
        <p class="lp-form-intro">${T('info_text')}</p>
        ${Object.keys(formErrors).length ? html`<div class="flash flash-err" role="alert">Controlla i campi evidenziati.</div>` : ''}
        <form method="post" action="${preview ? '#' : `/l/${l.slug}/info`}" class="form" novalidate>${contactFields(ctx, { values: formValues, errors: formErrors })}
          <input type="hidden" name="utm_campaign" value="${String(formValues.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn btn-block" ${preview ? raw('disabled') : ''}>Invia la richiesta</button></form></section>`) : '';
  const stickyCta = course && !preview && k.sticky_cta !== false ? html`<div class="lp-sticky" aria-hidden="false"><a class="btn btn-block" href="${k.show_form ? '#modulo' : priceHref}">${ctaLabel}</a></div>` : '';
  const faqItems = (Array.isArray(k.faq) ? k.faq : []).filter((f) => f && f.q && f.a);
  const parts = {
    description: sec(T('description_title'), paragraphs(k.description), 'lp-intro'),
    benefits: benefitsHtml,
    form,
    videos: videosHtml,
    blocks: blocksHtml,
    program: sec(T('program_title'), list(k.program, 'lp-program')),
    results: sec(T('results_title'), list(k.results, 'lp-results')),
    teacher,
    showcase: showcaseHtml,
    gallery: imageGrid(k.gallery) ? html`<section class="lp-section"><h2 class="lp-h2">${T('gallery_title')}</h2>${imageGrid(k.gallery)}</section>` : '',
    reviews: reviews.length ? html`<section class="lp-section"><h2 class="lp-h2">${T('reviews_title')}</h2><div class="lp-reviews">${reviews.map((r) => html`<blockquote class="lp-review"><p>${r.body}</p><cite>${r.author}</cite></blockquote>`)}</div></section>` : '',
    ba: beforeAfter(k.before_after) ? html`<div class="lp-ba">${beforeAfter(k.before_after)}</div>` : '',
    faq: faqItems.length ? html`<section class="lp-section lp-faq"><h2 class="lp-h2">${T('faq_title')}</h2>${faqItems.map((f) => html`<details class="faq"><summary>${f.q}</summary><p>${f.a}</p></details>`)}</section>` : '',
  };
  // L'ordine e la visibilità delle sezioni li sceglie Mariangela nel gestionale
  const ordered = sectionOrder(k).filter((key) => key === 'form' || key === 'teacher' || key === 'reviews' || sectionVisible(k, key)).map((key) => parts[key]);
  const accent = LANDING_ACCENTS[k.accent] ? k.accent : 'rosa';
  const body = html`${preview ? html`<div class="preview-bar">Anteprima – pagina non pubblica</div>` : ''}<div class="lp-page lp-tpl-${l.template} lp-accent-${accent}">${hero}
    <div class="wrap lp-body">
      ${l.cover_file_id && !coverInHero ? html`<img class="lp-cover" src="/file/${l.cover_file_id}" alt="${l.title}">` : ''}
      ${ordered}
    </div>
    <section class="lp-final"><div class="wrap"><p class="lp-eyebrow">${T('eyebrow')}</p><h2>${T('final_title')}</h2><p>${T('final_text')}</p>${ctas(true)}</div></section>
    ${stickyCta}</div>`;
  const shareImage = k.share_image_id ? `/file/${k.share_image_id}` : l.cover_file_id ? `/file/${l.cover_file_id}` : '';
  return layout(ctx, { title: l.title, ogTitle: k.share_title || l.title, description: k.share_text || k.subtitle || '', ogImage: shareImage, body, noindex: preview || k.noindex === true, minimal: k.minimal === true });
}
