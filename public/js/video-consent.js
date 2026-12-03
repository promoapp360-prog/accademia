// Iframe creati solo dopo una scelta: nessuna richiesta/miniatura al fornitore prima del consenso.
(() => {
  function load(block) {
    if (block.querySelector('iframe')) return;
    const src = block.dataset.videoSrc || '';
    if (!/^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]+|player\.vimeo\.com\/video\/\d+)$/.test(src)) return;
    const iframe = document.createElement('iframe');
    iframe.title = block.dataset.videoTitle || 'Video';
    iframe.loading = block.dataset.videoLoading || 'lazy';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow = 'fullscreen; picture-in-picture; encrypted-media';
    iframe.allowFullscreen = true;
    iframe.src = src; // Nessun parametro autoplay.
    block.replaceChildren(iframe);
    block.classList.remove('video-consent');
  }
  if (document.body.dataset.mediaConsent === 'yes') document.querySelectorAll('[data-video-src]').forEach(load);
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-load-video]');
    if (button) load(button.closest('[data-video-src]'));
  });
})();
