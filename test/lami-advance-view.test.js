import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLamiAdvance } from '../src/views/lami-advance.js';

const course = {
  id: 2, slug: 'corso-laminazione-avanzato', title: 'Lami Advance',
  subtitle: 'Formazione avanzata.', description: 'Presentazione.',
  objectives: 'Riconoscere le difficoltà.\nCorreggere i risultati.',
  program: 'Tecnica No Glue, senza colla.\nPrima tecnica coreana.\nSeconda tecnica coreana.\nTecnica coreana con colla.\nCorrezione della laminazione.',
  duration: 'Accesso per 6 mesi.', materials: 'Chat Telegram.\nDispensa PDF.',
  certificate_info: 'Due attestati di partecipazione.',
  audience: 'Per chi conosce la laminazione.', requirements: 'Corso base.',
  faq: [{ q: 'Quando apre?', a: 'La data sarà comunicata.' }],
};
const options = { cover: '/static/img/corso-lami-advance.webp', settings: { academy: {} }, reviews: [] };

test('Lami Advance presenta le informazioni ordinate con collegamenti reali e prezzi riservati', () => {
  const page = String(renderLamiAdvance({ ...course, list_price_cents: 26900, offer_price_cents: 23900 }, options));
  let previous = -1;
  for (const heading of ['Descrizione', 'Le competenze che acquisirai', 'Cosa imparerai', 'Il percorso include', 'Domande frequenti', 'A chi è rivolto il percorso']) {
    const index = page.indexOf(`>${heading}</h2>`);
    assert.ok(index > previous, heading);
    previous = index;
  }
  assert.match(page, /<ol class="lami-techniques">/);
  assert.equal((page.match(/class="lami-technique-copy"/g) || []).length, 5);
  assert.doesNotMatch(page, /href="\/corsi\/corso-laminazione-avanzato\/prezzo"/);
  assert.match(page, /href="\/call\?corso=2"/);
  assert.equal((page.match(/>Prenota una consulenza<\/a>/g) || []).length, 4);
  assert.match(page, /Due attestati/);
  assert.match(page, /<details class="faq">/);
  assert.doesNotMatch(page, /26900|23900/);
});

test('I campi del corso sono protetti e le sezioni vuote non inventano informazioni', () => {
  const page = String(renderLamiAdvance({ id: 2, slug: course.slug, title: '<script>alert(1)</script>' }, { ...options, cover: '' }));
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(page, /<script>|lami-curriculum-title|lami-included-title|lami-benefits-title|lami-teacher-title|class="lami-faq"/);
});
