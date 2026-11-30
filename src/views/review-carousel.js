import { esc, raw } from './html.js';
import { uiIcon } from './icons.js';

const starIcon = (filled) => uiIcon('star', { size: 18, filled, className: `student-reviews__star${filled ? ' is-filled' : ''}` });
const arrowIcon = (direction) => uiIcon(direction === 'next' ? 'arrow-right' : 'arrow-left');

function reviewMarkup(review, index) {
  const body = String(review?.body ?? '');
  const match = body.match(/^([★☆]{1,5})\r?\n/);
  const rating = match?.[1];
  const text = rating ? body.slice(match[0].length) : body;
  const stars = rating
    ? `<div class="student-reviews__rating" role="img" aria-label="Valutazione: ${[...rating].filter((star) => star === '★').length} su 5">${[...rating].map((star) => starIcon(star === '★')).join('')}</div>`
    : '';

  return `<article class="student-reviews__slide" data-review-slide${index ? ' hidden' : ''}>${stars}<blockquote class="student-reviews__quote"><p>${esc(text).replace(/\r?\n/g, '<br>')}</p></blockquote><p class="student-reviews__author">${esc(review?.author ?? '')}</p></article>`;
}

export function reviewCarousel(reviews = []) {
  const items = Array.isArray(reviews) ? reviews : [];
  if (!items.length) return raw('');
  const slides = items.map(reviewMarkup).join('');
  return raw(`<section class="student-reviews" id="dicono-di-noi" data-review-carousel aria-roledescription="carosello" aria-labelledby="student-reviews-title">
  <div class="student-reviews__inner">
    <header class="student-reviews__header">
      <h2 id="student-reviews-title">Dicono di noi</h2>
      <p class="student-reviews__promise">Più di 500 allieve soddisfatte</p>
    </header>
    <div class="student-reviews__content">
      <div class="student-reviews__slides">${slides}</div>
      <div class="student-reviews__controls" data-review-controls hidden>
        <button class="student-reviews__button" type="button" data-review-prev aria-label="Recensione precedente">${arrowIcon('prev')}</button>
        <span class="student-reviews__position" data-review-position aria-hidden="true">1 / ${items.length}</span>
        <button class="student-reviews__button" type="button" data-review-next aria-label="Recensione successiva">${arrowIcon('next')}</button>
        <button class="student-reviews__toggle" type="button" data-review-toggle>Metti in pausa</button>
      </div>
      <p class="student-reviews__visually-hidden" data-review-status aria-live="polite"></p>
    </div>
  </div>
</section>`);
}
