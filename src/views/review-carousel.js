import { esc, raw } from './html.js';

const starIcon = (filled) => `<svg class="student-reviews__star${filled ? ' is-filled' : ''}" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m10 1.7 2.5 5.1 5.6.8-4.1 4 .97 5.6L10 14.55l-4.97 2.66L6 11.6l-4.1-4 5.6-.8L10 1.7Z"/></svg>`;
const arrowIcon = (direction) => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${direction === 'next' ? 'M3.5 10h12m-5-5 5 5-5 5' : 'M16.5 10h-12m5 5-5-5 5-5'}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;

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
