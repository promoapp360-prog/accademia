import { html, raw, videoEmbed, videoBlock } from './html.js';

export function renderCourseHero(c, { cover, coverDimensions, callOnly = false, giftable = false } = {}) {
  const title = String(c?.title || '').trim();
  const subtitle = String(c?.subtitle || '').trim();
  const courseId = c?.id;
  const hasVideo = Boolean(videoEmbed(c?.video_url));
  const media = hasVideo
    ? html`<div class="course-presentation-media course-presentation-video">${videoBlock(c.video_url, `Presentazione: ${title}`, { eager: true })}</div>`
    : cover
      ? html`<figure class="course-presentation-media course-presentation-cover">
          <img src="${cover}" alt="${title}" ${coverDimensions || raw('')} fetchpriority="high">
        </figure>`
      : '';

  return html`<section class="course-presentation course-hero" aria-labelledby="course-presentation-title">
    <div class="course-presentation-inner">
      <div class="course-presentation-copy">
        <h1 id="course-presentation-title">${title}</h1>
        ${subtitle ? html`<p class="course-presentation-subtitle">${subtitle}</p>` : ''}
        <nav class="course-presentation-actions" aria-label="Azioni del corso">
          ${callOnly
            ? html`<a class="btn course-presentation-primary" href="/call?corso=${courseId}">Prenota una consulenza</a>`
            : html`<a class="btn course-presentation-primary" href="/corsi/${c?.slug}/prezzo">Vedi il prezzo</a>
              <a class="btn btn-outline course-presentation-secondary" href="/call?corso=${courseId}">Prenota una consulenza gratuita</a>`}
        </nav>
        ${giftable ? html`<p class="course-gift-link"><a href="/regala?corso=${c.slug}">Vuoi regalarlo? Regala questo corso</a></p>` : ''}
      </div>
      ${media}
    </div>
  </section>`;
}
