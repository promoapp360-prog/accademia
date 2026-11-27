// Rendering delle landing page dai tre modelli predefiniti. Le sezioni vuote non vengono mostrate.
// Nessun prezzo viene mai letto qui: il prezzo si vede solo su /l/:slug/prezzo dopo lo sblocco.
import { html, raw, paragraphs, bulletList, videoBlock, dateIt } from './html.js';
import { layout } from './layout.js';
import { faqBlock, imageGrid, beforeAfter, reviewsBlock, contactFields } from './components.js';

export const LANDING_TEMPLATES = {
  elegante: 'Elegante – copertina scura con logo, sezioni centrate',
  essenziale: 'Essenziale – pagina chiara e lineare, chiusura con fascia di invito all\'azione',
  evidenza: 'In evidenza – titolo grande, benefici in schede, CTA ripetute',
};

export async function renderLanding(ctx, db, l, course, { preview = false, formErrors = {}, formValues = {} } = {}) {
  const k = l.content || {};
  const a = ctx.settings.academy || {};
  const wa = String(a.whatsapp || '').replace(/\D/g, '');
  const utm = ctx.query.utm_campaign ? `?utm_campaign=${encodeURIComponent(String(ctx.query.utm_campaign).slice(0, 120))}` : '';
  const go = (dest) => (preview ? '#' : `/l/${l.slug}/clic/${dest}${utm}`);
  const priceHref = k.cta_target === 'corso' ? go('corso') : go('prezzo');
  const ctaLabel = k.cta_label || 'Scopri il prezzo';
  const reviews = course && k.show_reviews ? (await db.query('SELECT author, body FROM reviews WHERE course_id = $1 AND published AND authorized ORDER BY created_at DESC', [course.id])).rows : [];
  const ctas = html`<div class="btn-row center">
    ${course ? html`<a class="btn" href="${priceHref}">${ctaLabel}</a>` : ''}
    ${!course && k.show_form ? html`<a class="btn" href="#modulo">${k.cta_label && k.cta_label !== 'Scopri il prezzo' ? k.cta_label : 'Richiedi informazioni'}</a>` : ''}
    ${k.show_call !== false ? html`<a class="btn btn-outline" href="${go('call')}">${k.call_label || 'Prenota una call gratuita'}</a>` : ''}
    ${k.show_whatsapp && wa ? html`<a class="btn btn-outline" href="${go('whatsapp')}" target="_blank" rel="noopener">${k.whatsapp_label || 'WhatsApp'}</a>` : ''}
  </div>`;
  // Sezioni personalizzate create da Mariangela (titolo, testo, immagine, video, pulsante con destinazione scelta)
  const blocks = (Array.isArray(k.blocks) ? k.blocks : []).map((b, i) => ({ ...b, i })).filter((b) => b.title || b.text || b.image_id || b.video_url);
  const blockHref = (b) => (b.btn_target === 'modulo' ? '#modulo' : go(`b${b.i}`));
  const blocksHtml = blocks.map((b) => html`<section class="block lp-block lp-block-${b.layout || 'img-left'}">
      ${b.image_id ? html`<img class="lp-block-img" src="/file/${b.image_id}" alt="${b.title || ''}" loading="lazy">` : ''}
      <div class="lp-block-text">${b.title ? html`<h2>${b.title}</h2>` : ''}${paragraphs(b.text)}
        ${b.video_url ? videoBlock(b.video_url, b.title || l.title) : ''}
        ${b.btn_label && b.btn_target ? html`<p><a class="btn" href="${blockHref(b)}" ${b.btn_target === 'whatsapp' || b.btn_target === 'url' ? raw('target="_blank" rel="noopener"') : ''}>${b.btn_label}</a></p>` : ''}</div>
    </section>`);
  // Più video
  const videos = [...(k.video_url ? [{ url: k.video_url, title: '' }] : []), ...(Array.isArray(k.videos) ? k.videos : [])].filter((v) => v && v.url);
  const videosHtml = videos.length ? html`<section class="block lp-videos">${k.videos_title ? html`<h2>${k.videos_title}</h2>` : ''}${videos.map((v) => html`<div class="lp-video">${v.title ? html`<h3>${v.title}</h3>` : ''}${videoBlock(v.url, v.title || l.title)}</div>`)}</section>` : '';
  // Corsi collegati in vetrina (nessun prezzo: i pulsanti portano alla scheda o allo sblocco del prezzo)
  const showcaseIds = (Array.isArray(k.courses) ? k.courses : []).map(Number).filter(Number.isInteger);
  const showcase = showcaseIds.length ? (await db.query(`SELECT id, slug, title, subtitle, cover_file_id FROM courses WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::bigint) AND status = 'published'`, [JSON.stringify(showcaseIds)])).rows
    .sort((x, y) => showcaseIds.indexOf(Number(x.id)) - showcaseIds.indexOf(Number(y.id))) : [];
  const showcaseHtml = showcase.length ? html`<section class="block"><h2>${k.courses_title || 'I corsi'}</h2><div class="cards">${showcase.map((c) => html`<article class="card">
      ${c.cover_file_id ? html`<img class="card-img" src="/file/${c.cover_file_id}" alt="" loading="lazy">` : html`<div class="card-img card-img-placeholder" aria-hidden="true"><img src="/static/img/logo-192.jpg" alt=""></div>`}
      <div class="card-body"><h3>${c.title}</h3>${c.subtitle ? html`<p>${c.subtitle}</p>` : ''}
      <div class="btn-row"><a class="btn btn-small" href="${go(`c${c.id}`)}">Dettagli</a><a class="btn btn-small btn-outline" href="${go(`p${c.id}`)}">Scopri il prezzo</a></div></div></article>`)}</div></section>` : '';
  const sec = (title, content) => (content && String(content).trim() ? html`<section class="block"><h2>${title}</h2>${content}</section>` : '');
  const benefits = String(k.benefits || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const benefitsBlock = benefits.length ? (l.template === 'evidenza'
    ? html`<section class="block"><h2>Perché sceglierlo</h2><div class="benefits">${benefits.map((b) => html`<div class="benefit">${b}</div>`)}</div></section>`
    : sec('Cosa otterrai', bulletList(k.benefits))) : '';
  const teacher = k.show_teacher && (k.teacher_text || a.teacher_bio) ? sec(`La docente${a.teacher_name ? ` – ${a.teacher_name}` : ''}`, paragraphs(k.teacher_text || a.teacher_bio)) : '';
  const hero = html`<section class="lp-hero lp-${l.template}"><div class="wrap">
    ${l.template === 'elegante' ? html`<img class="hero-logo" src="/static/img/logo-512.jpg" alt="Mary Beauty Expert" width="160" height="160">` : ''}
    <h1>${l.title}</h1>${k.subtitle ? html`<p class="lead">${k.subtitle}</p>` : ''}
    ${k.show_deadline && l.promo_ends_at && new Date(l.promo_ends_at) > new Date() ? html`<p class="lp-deadline">Offerta riservata valida fino al ${dateIt(l.promo_ends_at, true)}</p>` : ''}${ctas}</div></section>`;
  const body = html`${preview ? html`<div class="preview-bar">Anteprima – pagina non pubblica</div>` : ''}${hero}
    <div class="wrap narrow lp-body lp-${l.template}">
      ${l.cover_file_id ? html`<img class="cover" src="/file/${l.cover_file_id}" alt="">` : ''}
      ${sec('Di cosa si tratta', paragraphs(k.description))}
      ${videosHtml}
      ${k.show_form && course ? html`<section class="block lp-form" id="modulo"><h2>${k.form_title || 'Scopri il prezzo'}</h2>
        <p>Il prezzo è riservato: inserisci i tuoi dati e lo vedrai subito dopo l'invio.</p>
        <form method="post" action="${preview ? '#' : `/l/${l.slug}/prezzo`}" class="form" novalidate>${contactFields(ctx, { values: {} })}
          <input type="hidden" name="source_page" value="/l/${l.slug}"><input type="hidden" name="utm_campaign" value="${String(ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn" ${preview ? raw('disabled') : ''}>${ctaLabel}</button></form></section>` : ''}
      ${k.show_form && !course ? html`<section class="block lp-form" id="modulo"><h2>${k.form_title && k.form_title !== 'Scopri il prezzo' ? k.form_title : 'Richiedi informazioni'}</h2>
        ${Object.keys(formErrors).length ? html`<div class="flash flash-err" role="alert">Controlla i campi evidenziati.</div>` : ''}
        <form method="post" action="${preview ? '#' : `/l/${l.slug}/info`}" class="form" novalidate>${contactFields(ctx, { values: formValues, errors: formErrors })}
          <input type="hidden" name="utm_campaign" value="${String(formValues.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn" ${preview ? raw('disabled') : ''}>Invia la richiesta</button></form></section>` : ''}
      ${benefitsBlock}
      ${blocksHtml}
      ${showcaseHtml}
      ${sec('Programma', bulletList(k.program))}
      ${sec('Risultati attesi', bulletList(k.results))}
      ${teacher}
      ${imageGrid(k.gallery) ? html`<section class="block"><h2>Galleria</h2>${imageGrid(k.gallery)}</section>` : ''}
      ${reviewsBlock(reviews)}
      ${beforeAfter(k.before_after)}
      ${faqBlock(k.faq)}
      ${l.template !== 'essenziale' ? html`<section class="block">${ctas}</section>` : ''}
    </div>
    ${l.template === 'essenziale' ? html`<section class="cta-band"><div class="wrap center"><h2>${k.final_title || 'Vuoi saperne di più?'}</h2>${ctas}</div></section>` : ''}`;
  return layout(ctx, { title: l.title, description: k.subtitle || '', body, noindex: preview });
}
