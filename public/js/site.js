// Sito pubblico: porta il focus sul riepilogo degli errori, così chi usa tastiera o lettore di schermo sa subito cosa correggere
(() => {
  const s = document.querySelector('.error-summary');
  if (s) { s.focus({ preventScroll: false }); }
})();
// Pagina corso: il pulsante fisso compare solo quando quello in alto non si vede più
(() => {
  const sticky = document.querySelector('.course-sticky');
  const top = document.querySelector('.course-hero .btn');
  if (!sticky || !top || !('IntersectionObserver' in window)) return;
  sticky.classList.add('is-hidden');
  new IntersectionObserver(([e]) => sticky.classList.toggle('is-hidden', e.isIntersecting)).observe(top);
})();
