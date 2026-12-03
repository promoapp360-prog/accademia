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
