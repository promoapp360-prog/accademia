import { html } from './html.js';
import { uiIcon } from './icons.js';

export function renderCourseLessons(outline, { locked = new Set() } = {}) {
  let number = 0;
  return html`<div class="course-lessons">
    ${outline.map(module => html`<section class="course-lessons-module">
      <h2>${module.title}</h2>
      <ol class="course-lessons-grid">
        ${module.lessons.map(lesson => {
          const index = ++number;
          const isLocked = locked.has(lesson.id);
          const content = html`
            <span class="course-lesson-number" aria-hidden="true">${String(index).padStart(2, '0')}</span>
            <span class="course-lesson-copy">
              <span class="course-lesson-label">Video lezione</span>
              <span class="course-lesson-title">${lesson.title}</span>
              <span class="course-lesson-action">${isLocked ? 'si sblocca completando le lezioni precedenti' : lesson.completed_at ? 'Completata · Rivedi la lezione' : 'Guarda la lezione'}</span>
            </span>
            ${isLocked ? '' : uiIcon('arrow-right', { size: 20 })}
          `;
          return html`<li class="course-lesson${lesson.completed_at ? ' is-complete' : ''}${isLocked ? ' is-locked' : ''}">
            ${isLocked ? html`<div class="course-lesson-link">${content}</div>` : html`<a class="course-lesson-link" href="/area/lezioni/${lesson.id}">${content}</a>`}
          </li>`;
        })}
      </ol>
    </section>`)}
  </div>`;
}

export function renderCourseCompletion({ courseId, certificate = null, csrf = '' } = {}) {
  if (certificate?.status === 'issued') {
    return html`<section class="course-completion" aria-labelledby="course-completion-title">
      <div class="course-completion-head">${uiIcon('award', { size: 20 })}<span>Attestato disponibile</span></div>
      <h2 id="course-completion-title">Hai terminato il corso</h2>
      <p>Il tuo attestato di partecipazione è pronto per il download.</p>
      <div class="course-completion-actions"><a class="btn" href="/area/attestati/${encodeURIComponent(String(certificate.id))}">Scarica il tuo attestato</a></div>
    </section>`;
  }
  if (certificate?.status === 'pending') {
    return html`<section class="course-completion" aria-labelledby="course-completion-title">
      <div class="course-completion-head">${uiIcon('award', { size: 20 })}<span>Richiesta inviata</span></div>
      <h2 id="course-completion-title">Richiesta attestato inviata</h2>
      <p>Hai già richiesto il tuo attestato per questo corso. Riceverai un’email appena sarà disponibile nella tua area.</p>
      <div class="course-completion-actions"><a class="btn btn-outline" href="/area/attestati">Vai ai miei attestati</a></div>
    </section>`;
  }
  if (certificate?.status === 'revoked') {
    return html`<section class="course-completion" aria-labelledby="course-completion-title">
      <div class="course-completion-head">${uiIcon('award', { size: 20 })}<span>Attestato non disponibile</span></div>
      <h2 id="course-completion-title">Hai terminato il corso</h2>
      <p>L’attestato per questo corso non è al momento disponibile. Per informazioni contatta l’assistenza.</p>
      <div class="course-completion-actions"><a class="btn btn-outline" href="/area/assistenza">Contatta l’assistenza</a></div>
    </section>`;
  }
  return html`<section class="course-completion" aria-labelledby="course-completion-title">
    <div class="course-completion-head">${uiIcon('award', { size: 20 })}<span>Corso completato</span></div>
    <h2 id="course-completion-title">Hai terminato il corso</h2>
    <p>Complimenti per aver completato tutte le lezioni. Invia la richiesta per ricevere il tuo attestato di partecipazione.</p>
    <div class="course-completion-actions">
      <form method="post" action="/area/corsi/${encodeURIComponent(String(courseId))}/richiedi-attestato">${csrf}<button class="btn">Hai terminato il corso · Richiedi il tuo attestato</button></form>
    </div>
  </section>`;
}
