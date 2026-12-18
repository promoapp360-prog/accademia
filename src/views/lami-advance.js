import { html, raw, paragraphs, bulletList } from './html.js';
import { uiIcon } from './icons.js';
import { renderCourseHero } from './course-hero.js';
import { faqBlock, imageGrid, beforeAfter, reviewsBlock, teacherPhoto } from './components.js';
import { COMMON_COURSE_GUARANTEES } from '../services/course-availability.js';

function curriculum(program) {
  const techniques = String(program || '')
    .split('\n')
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (!techniques.length) return raw('');
  return html`<section class="lami-section lami-curriculum" aria-labelledby="lami-curriculum-title">
    <div class="lami-section-heading"><h2 id="lami-curriculum-title">Cosa imparerai</h2></div>
    <ol class="lami-techniques">${techniques.map((technique) => {
      const comma = technique.indexOf(',');
      return html`<li><div class="lami-technique-copy">${comma < 0
        ? html`<strong>${technique}</strong>`
        : html`<strong>${technique.slice(0, comma)}</strong><span>${technique.slice(comma)}</span>`}</div></li>`;
    })}</ol>
  </section>`;
}

export function renderLamiAdvance(c, { cover, coverDimensions, settings, reviews }) {
  const academy = settings?.academy || {};
  const benefits = bulletList(c.objectives);
  const includedItems = [c.duration, c.materials, c.certificate_info].filter((item) => item && String(item).trim());
  const included = bulletList(includedItems.join('\n'));
  const hasAudience = Boolean(String(c.audience || '').trim());
  const hasRequirements = Boolean(String(c.requirements || '').trim());
  const hasTeacher = Boolean(String(academy.teacher_bio || '').trim());

  return html`<div class="lami-course">
    ${renderCourseHero(c, { cover, coverDimensions, callOnly: true })}

    <div class="lami-content">

      <div class="lami-overview">
      ${c.description ? html`<section class="lami-section lami-intro" aria-labelledby="lami-intro-title">
        <div class="lami-section-heading"><h2 id="lami-intro-title">Descrizione</h2></div>
        <div class="lami-prose">${paragraphs(c.description)}</div>
      </section>` : ''}

      ${String(benefits).trim() ? html`<section class="lami-section lami-benefits" aria-labelledby="lami-benefits-title">
        <div class="lami-section-heading"><h2 id="lami-benefits-title">Le competenze che acquisirai</h2></div>
        <div class="lami-prose">${benefits}</div>
      </section>` : ''}
      </div>

      ${curriculum(c.program)}

      ${String(included).trim() ? html`<section class="lami-section lami-included" aria-labelledby="lami-included-title">
        <div class="lami-section-heading"><h2 id="lami-included-title">Il percorso include</h2></div>
        <div class="lami-included-layout">
          <div class="lami-prose">
            ${paragraphs(c.duration)}
            ${bulletList(c.materials)}
          </div>
          ${c.certificate_info ? html`<div class="lami-certificates">
            ${uiIcon('award', { size: 36 })}
            <h3>Attestati di partecipazione</h3>
            ${paragraphs(c.certificate_info)}
          </div>` : ''}
        </div>
        <div class="lami-prose" style="margin-top:1.1rem">
          <p>${COMMON_COURSE_GUARANTEES.materials}</p>
          <p>${COMMON_COURSE_GUARANTEES.updates}</p>
        </div>
      </section>` : ''}

      ${String(faqBlock(c.faq)).trim() ? html`<div class="lami-section lami-faq">${faqBlock(c.faq)}</div>` : ''}

      <section class="lami-enquiry" aria-labelledby="lami-enquiry-title">
        <div><h2 id="lami-enquiry-title">Lami Advance è adatto alla tua preparazione?</h2><p>Parla con Mariangela dei requisiti del corso e delle modalità di iscrizione. La consulenza è gratuita.</p></div>
        <a class="btn lami-primary" href="/call?corso=${c.id}">${uiIcon('phone')}Prenota una call</a>
      </section>

      ${(hasAudience || hasRequirements) ? html`<section class="lami-section lami-audience" aria-labelledby="lami-audience-title">
        <div class="lami-section-heading"><h2 id="lami-audience-title">A chi è rivolto il percorso</h2></div>
        <div class="lami-audience-grid">
          ${hasAudience ? html`<div class="lami-audience-item"><h3>A chi è rivolto</h3>${paragraphs(c.audience)}</div>` : ''}
          ${hasRequirements ? html`<div class="lami-audience-item"><h3>Requisiti</h3>${paragraphs(c.requirements)}</div>` : ''}
        </div>
      </section>` : ''}

      ${imageGrid(c.gallery, c.title) ? html`<section class="lami-section lami-gallery" aria-labelledby="lami-gallery-title"><div class="lami-section-heading"><h2 id="lami-gallery-title">Galleria</h2></div>${imageGrid(c.gallery, c.title)}</section>` : ''}
      ${reviews?.length ? html`<div class="lami-section lami-reviews">${reviewsBlock(reviews)}</div>` : ''}
      ${beforeAfter(c.before_after) ? html`<div class="lami-section lami-before-after">${beforeAfter(c.before_after)}</div>` : ''}

      ${hasTeacher ? html`<section class="lami-section lami-teacher" aria-labelledby="lami-teacher-title">
        <div class="lami-section-heading"><h2 id="lami-teacher-title">Con chi impari</h2></div>
        <div class="lami-teacher-layout">
          <img class="lami-teacher-photo" src="${teacherPhoto(academy)}" alt="${academy.teacher_name || 'La docente'}" width="720" height="720" loading="lazy">
          <div class="lami-prose">${paragraphs(String(academy.teacher_bio).split(/\n{2,}/)[0])}<p><a href="/academy">Leggi la sua storia</a></p></div>
        </div>
      </section>` : ''}

      <section class="lami-last-call" aria-label="Richiesta di iscrizione">
        <a class="btn lami-primary" href="/call?corso=${c.id}">${uiIcon('phone')}Prenota una call</a>
      </section>
    </div>

    <div class="course-sticky lami-sticky"><a class="btn lami-primary" href="/call?corso=${c.id}">${uiIcon('phone')}Prenota una call</a></div>
  </div>`;
}
