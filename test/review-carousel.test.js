import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { reviewCarousel } from '../src/views/review-carousel.js';

test('Le recensioni mantengono voti autentici, escaping e prima scheda visibile senza JavaScript', () => {
  const page = String(reviewCarousel([
    { author: 'Allieva A.', body: '★★★★☆\nUn corso chiaro.' },
    { author: '<img src=x>', body: '★★★★★\n<script>test</script>' },
    { author: 'Allieva B.', body: 'Un testo senza voto.' },
  ]));
  assert.match(page, /id="dicono-di-noi"/);
  assert.match(page, /Più di 500 allieve soddisfatte/);
  assert.match(page, /Valutazione: 4 su 5/);
  assert.match(page, /Valutazione: 5 su 5/);
  assert.equal((page.match(/role="img"/g) || []).length, 2);
  assert.equal((page.match(/data-review-slide hidden/g) || []).length, 2);
  assert.match(page, /data-review-controls hidden/);
  assert.doesNotMatch(page, /<script>|<img src=x>/);
  assert.match(page, /&lt;script&gt;test&lt;\/script&gt;/);
  assert.equal(String(reviewCarousel([])), '');
});

function carouselBrowser({ reducedMotion = false, count = 3 } = {}) {
  function element() {
    return {
      events: {}, hidden: false, attributes: {},
      addEventListener(name, callback) { this.events[name] = callback; },
      setAttribute(name, value) { this.attributes[name] = value; },
      fire(name, event = {}) { this.events[name]?.(event); },
    };
  }
  const slides = Array.from({ length: count }, element);
  const elements = Object.fromEntries(['controls', 'prev', 'next', 'toggle', 'position', 'status'].map((key) => [key, element()]));
  elements.controls.hidden = true;
  const carousel = element();
  carousel.querySelectorAll = () => slides;
  carousel.querySelector = (selector) => elements[selector.match(/data-review-(.+)\]/)[1]];
  carousel.contains = () => false;
  const document = element();
  document.hidden = false;
  document.querySelector = () => null;
  document.querySelectorAll = (selector) => selector === '[data-review-carousel]' ? [carousel] : [];
  const motion = element();
  motion.matches = reducedMotion;
  const timers = new Map();
  let timerId = 0;
  vm.runInNewContext(fs.readFileSync(new URL('../public/js/site.js', import.meta.url), 'utf8'), {
    document, window: { matchMedia: () => motion },
    setInterval(callback, delay) { assert.equal(delay, 6500); timers.set(++timerId, callback); return timerId; },
    clearInterval(id) { timers.delete(id); },
  });
  return { slides, elements, carousel, document, motion, timers, tick: () => [...timers.values()][0]?.() };
}

test('Il carosello ruota, naviga e si ferma con pausa, mouse, focus e scheda nascosta', () => {
  const b = carouselBrowser();
  assert.equal(b.elements.controls.hidden, false);
  assert.equal(b.timers.size, 1);
  b.tick();
  assert.equal(b.slides[1].hidden, false);
  assert.equal(b.elements.position.textContent, '2 / 3');
  assert.equal(b.elements.status.textContent, undefined, 'Nessun annuncio automatico invasivo');
  b.elements.prev.fire('click');
  assert.equal(b.elements.position.textContent, '1 / 3');
  assert.equal(b.elements.status.textContent, 'Recensione 1 di 3');
  b.elements.toggle.fire('click');
  assert.equal(b.timers.size, 0);
  assert.equal(b.elements.toggle.textContent, 'Avvia rotazione');
  b.elements.next.fire('click');
  assert.equal(b.elements.position.textContent, '2 / 3');
  assert.equal(b.timers.size, 0);
  b.elements.toggle.fire('click');
  for (const [stop, start] of [['mouseenter', 'mouseleave'], ['focusin', 'focusout']]) {
    b.carousel.fire(stop); assert.equal(b.timers.size, 0);
    b.carousel.fire(start); assert.equal(b.timers.size, 1);
  }
  b.document.hidden = true; b.document.fire('visibilitychange');
  assert.equal(b.timers.size, 0);
  b.document.hidden = false; b.document.fire('visibilitychange');
  assert.equal(b.timers.size, 1);
  b.carousel.fire('keydown', { key: 'ArrowLeft', preventDefault() {} });
  assert.equal(b.elements.position.textContent, '1 / 3');
});

test('Movimento ridotto e una sola recensione non avviano la rotazione automatica', () => {
  const reduced = carouselBrowser({ reducedMotion: true });
  assert.equal(reduced.timers.size, 0);
  assert.equal(reduced.elements.toggle.textContent, 'Avvia rotazione');
  reduced.elements.next.fire('click');
  assert.equal(reduced.slides[1].hidden, false);
  const single = carouselBrowser({ count: 1 });
  assert.equal(single.timers.size, 0);
  assert.equal(single.elements.controls.hidden, true);
});
