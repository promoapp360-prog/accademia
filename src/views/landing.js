// Rendering delle landing page dai tre modelli predefiniti. Le sezioni vuote non vengono mostrate.
// Nessun prezzo viene mai letto qui: il prezzo si vede solo su /l/:slug/prezzo dopo lo sblocco.
import { html, raw, paragraphs, bulletList, videoBlock } from './html.js';
import { layout } from './layout.js';
import { faqBlock, imageGrid, beforeAfter, reviewsBlock, contactFields } from './components.js';

export const LANDING_TEMPLATES = {
  elegante: 'Elegante – copertina scura con logo, sezioni centrate',
  essenziale: 'Essenziale – pagina chiara e lineare, chiusura con fascia di invito all\'azione',
  evidenza: 'In evidenza – titolo grande, benefici in schede, CTA ripetute',
};

export async function renderLanding(ctx, db, l, course, { preview = false } = {}) {
  const k = l.content || {};
  const a = ctx.settings.academy || {};
  const wa = String(a.whatsapp || '').replace(/\D/g, '');
  const utm = ctx.query.utm_campaign ? `?utm_campaign=${encodeURIComponent(String(ctx.query.utm_campaign).slice(0, 120))}` : '';
  const go = (dest) => (preview ? '#' : `/l/${l.slug}/clic/${dest}${utm}`);
  const priceHref = go('prezzo');
  const ctaLabel = k.cta_label || 'Scopri il prezzo';
  const reviews = course && k.show_reviews ? (await db.query('SELECT author, body FROM reviews WHERE course_id = $1 AND published AND authorized ORDER BY created_at DESC', [course.id])).rows : [];
  const ctas = html`<div class="btn-row center">
    ${course ? html`<a class="btn" href="${priceHref}">${ctaLabel}</a>` : ''}
    ${k.show_call !== false ? html`<a class="btn btn-outline" href="${go('call')}">Prenota una call gratuita</a>` : ''}
    ${k.show_whatsapp && wa ? html`<a class="btn btn-outline" href="${go('whatsapp')}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
  </div>`;
  const sec = (title, content) => (content && String(content).trim() ? html`<section class="block"><h2>${title}</h2>${content}</section>` : '');
  const benefits = String(k.benefits || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const benefitsBlock = benefits.length ? (l.template === 'evidenza'
    ? html`<section class="block"><h2>Perché sceglierlo</h2><div class="benefits">${benefits.map((b) => html`<div class="benefit">${b}</div>`)}</div></section>`
    : sec('Cosa otterrai', bulletList(k.benefits))) : '';
  const teacher = k.show_teacher && (k.teacher_text || a.teacher_bio) ? sec(`La docente${a.teacher_name ? ` – ${a.teacher_name}` : ''}`, paragraphs(k.teacher_text || a.teacher_bio)) : '';
  const hero = html`<section class="lp-hero lp-${l.template}"><div class="wrap">
    ${l.template === 'elegante' ? html`<img class="hero-logo" src="/static/img/logo-512.jpg" alt="Mary Beauty Expert" width="160" height="160">` : ''}
    <h1>${l.title}</h1>${k.subtitle ? html`<p class="lead">${k.subtitle}</p>` : ''}${ctas}</div></section>`;
  const body = html`${preview ? html`<div class="preview-bar">Anteprima – pagina non pubblica</div>` : ''}${hero}
    <div class="wrap narrow lp-body lp-${l.template}">
      ${l.cover_file_id ? html`<img class="cover" src="/file/${l.cover_file_id}" alt="">` : ''}
      ${k.video_url ? html`<section class="block">${videoBlock(k.video_url, l.title)}</section>` : ''}
      ${sec('Di cosa si tratta', paragraphs(k.description))}
      ${k.show_form && course ? html`<section class="block lp-form" id="modulo"><h2>${k.form_title || 'Scopri il prezzo'}</h2>
        <p>Il prezzo è riservato: inserisci i tuoi dati e lo vedrai subito dopo l'invio.</p>
        <form method="post" action="${preview ? '#' : `/l/${l.slug}/prezzo`}" class="form" novalidate>${contactFields(ctx, { values: {} })}
          <input type="hidden" name="source_page" value="/l/${l.slug}"><input type="hidden" name="utm_campaign" value="${String(ctx.query.utm_campaign || '').slice(0, 120)}">
          <button class="btn" ${preview ? raw('disabled') : ''}>${ctaLabel}</button></form></section>` : ''}
      ${benefitsBlock}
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
