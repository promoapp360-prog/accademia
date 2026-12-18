import { html, paragraphs, bulletList } from './html.js';
import { beforeAfter, faqBlock, imageGrid, reviewsBlock, teacherPhoto } from './components.js';
import { uiIcon } from './icons.js';
import { COMMON_COURSE_GUARANTEES, courseAvailability } from '../services/course-availability.js';

function textLines(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

function numberedProgram(value) {
  const topics = textLines(value);
  if (!topics.length) return '';
  return html`<ol class="course-program">${topics.map((topic, index) => html`<li>
    <span class="course-program-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
    <span class="course-program-text">${topic}</span>
  </li>`)}</ol>`;
}

function listSection(title, value, className) {
  const items = textLines(value);
  if (!items.length) return '';
  return html`<section class="course-detail-section ${className}">
    <h2>${title}</h2>${bulletList(items.join('\n'))}
  </section>`;
}

export function renderCourseDetails(course, { included = [], reviews = [], academy = {} } = {}) {
  const description = String(course?.description || '').trim();
  const duration = String(course?.duration || '').trim();
  const certificate = String(course?.certificate_info || '').trim();
  const program = numberedProgram(course?.program);
  const outcomes = listSection('Le competenze che acquisirai', course?.objectives, 'course-outcomes');
  const audience = String(course?.audience || '').trim();
  const requirements = String(course?.requirements || '').trim();
  const materials = listSection('Cosa include il corso', course?.materials, 'course-inclusions');
  const hasOverview = description || duration || certificate;
  const hasTeacher = String(academy?.teacher_bio || '').trim();
  const courseId = course?.id;
  const availability = courseAvailability(course);

  return html`<div class="course-detail">
    <div class="course-detail-inner">
      ${hasOverview ? html`<div class="course-overview">
        ${description ? html`<section class="course-description" aria-labelledby="course-description-title">
          <h2 id="course-description-title">Il percorso</h2>${paragraphs(description)}
        </section>` : ''}
        ${(duration || certificate) ? html`<aside class="course-facts" aria-label="Informazioni sul corso">
          ${duration ? html`<section class="course-fact"><h2>Durata e accesso</h2>${paragraphs(duration)}</section>` : ''}
          ${certificate ? html`<section class="course-fact"><h2>Attestato</h2>${paragraphs(certificate)}</section>` : ''}
        </aside>` : ''}
      </div>` : ''}

      ${included.length ? html`<section class="course-detail-section course-bundle">
        <h2>Corsi compresi nel percorso</h2>
        <ul class="course-link-list">${included.map((item) => html`<li><a href="/corsi/${item.slug}">${item.title}</a></li>`)}</ul>
      </section>` : ''}

      ${program ? html`<section class="course-detail-section course-curriculum">
        <h2>Cosa imparerai</h2>${program}
      </section>` : ''}

      ${outcomes}

      ${(audience || requirements) ? html`<div class="course-audience-grid">
        ${listSection('A chi è rivolto', audience, 'course-audience')}
        ${listSection('Requisiti', requirements, 'course-requirements')}
      </div>` : ''}

      ${materials}

      ${availability ? html`<section class="course-detail-section course-guarantees" aria-labelledby="course-guarantees-title">
        <h2 id="course-guarantees-title">Materiale didattico, attestati e aggiornamenti</h2>
        <div class="course-guarantees-grid">
          <div class="course-guarantee-card"><h3>Materiale didattico e attestati in PDF</h3><p>${COMMON_COURSE_GUARANTEES.materials}</p></div>
          <div class="course-guarantee-card"><h3>Assistenza e aggiornamenti gratuiti</h3><p>${COMMON_COURSE_GUARANTEES.updates}</p></div>
        </div>
      </section>` : ''}

      ${imageGrid(course?.gallery, course?.title) ? html`<section class="course-detail-section course-gallery">
        <h2>Galleria</h2>${imageGrid(course.gallery, course.title)}
      </section>` : ''}
      ${reviewsBlock(reviews)}
      ${beforeAfter(course?.before_after)}
      ${faqBlock(course?.faq)}

      ${hasTeacher ? html`<section class="course-detail-section course-teacher">
        <h2>Con chi impari</h2>
        <div class="teacher-article">
          <img class="teacher-photo" src="${teacherPhoto(academy)}" alt="${academy.teacher_name || 'La docente'}" width="720" height="720" loading="lazy">
          ${paragraphs(String(academy.teacher_bio).split(/\n{2,}/)[0])}
          <p><a href="/academy">Leggi la storia della docente</a></p>
        </div>
      </section>` : ''}

      <section class="course-detail-cta" aria-labelledby="course-detail-cta-title">
        <div><h2 id="course-detail-cta-title">Parliamo di ${course?.title || 'questo corso'}</h2>
          <p>Confrontati con Mariangela sul programma, sui requisiti e sulle modalità di iscrizione.</p>
        </div>
        <a class="btn" href="/call?corso=${courseId}">${uiIcon('phone')}Prenota una consulenza gratuita</a>
      </section>
    </div>
  </div>`;
}
