// Sito pubblico: porta il focus sul riepilogo degli errori, così chi usa tastiera o lettore di schermo sa subito cosa correggere
(() => {
  const s = document.querySelector('.error-summary');
  if (s) { s.focus({ preventScroll: false }); }
})();
// Recensioni: rotazione gratuita nel browser, interrompibile con mouse, tastiera o pausa.
(() => {
  document.querySelectorAll('a[href="/#dicono-di-noi"]').forEach((link) => {
    link.addEventListener('click', () => {
      const menu = link.closest('details.menu');
      if (menu) menu.open = false;
    });
  });
  document.querySelectorAll('[data-review-carousel]').forEach((carousel) => {
    const slides = [...carousel.querySelectorAll('[data-review-slide]')];
    const controls = carousel.querySelector('[data-review-controls]');
    if (slides.length < 2 || !controls) return;
    const prev = carousel.querySelector('[data-review-prev]');
    const next = carousel.querySelector('[data-review-next]');
    const toggle = carousel.querySelector('[data-review-toggle]');
    const position = carousel.querySelector('[data-review-position]');
    const status = carousel.querySelector('[data-review-status]');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let paused = reducedMotion.matches;
    let hovered = false;
    let focused = false;
    let index = 0;
    let timer;

    function show(nextIndex, announce = false) {
      slides[index].hidden = true;
      index = (nextIndex + slides.length) % slides.length;
      slides[index].hidden = false;
      position.textContent = `${index + 1} / ${slides.length}`;
      if (announce) status.textContent = `Recensione ${index + 1} di ${slides.length}`;
    }
    function sync() {
      clearInterval(timer);
      toggle.textContent = paused ? 'Avvia rotazione' : 'Metti in pausa';
      if (!paused && !hovered && !focused && !document.hidden) {
        timer = setInterval(() => show(index + 1), 6500);
      }
    }
    function manual(direction) {
      show(index + direction, true);
      sync();
    }
    prev.addEventListener('click', () => manual(-1));
    next.addEventListener('click', () => manual(1));
    toggle.addEventListener('click', () => { paused = !paused; sync(); });
    carousel.addEventListener('mouseenter', () => { hovered = true; sync(); });
    carousel.addEventListener('mouseleave', () => { hovered = false; sync(); });
    carousel.addEventListener('focusin', () => { focused = true; sync(); });
    carousel.addEventListener('focusout', (event) => {
      focused = carousel.contains(event.relatedTarget);
      sync();
    });
    carousel.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      manual(event.key === 'ArrowLeft' ? -1 : 1);
    });
    document.addEventListener('visibilitychange', sync);
    reducedMotion.addEventListener('change', () => { paused = reducedMotion.matches; sync(); });
    slides.forEach((slide, slideIndex) => {
      slide.hidden = slideIndex !== 0;
      slide.setAttribute('role', 'group');
      slide.setAttribute('aria-roledescription', 'recensione');
      slide.setAttribute('aria-label', `${slideIndex + 1} di ${slides.length}`);
    });
    controls.hidden = false;
    sync();
  });
})();
// Pagina corso: il pulsante fisso compare solo quando quello in alto non si vede più
(() => {
  const sticky = document.querySelector('.course-sticky');
  const top = document.querySelector('.course-hero .btn');
  if (!sticky || !top || !('IntersectionObserver' in window)) return;
  sticky.classList.add('is-hidden');
  new IntersectionObserver(([e]) => sticky.classList.toggle('is-hidden', e.isIntersecting)).observe(top);
})();
