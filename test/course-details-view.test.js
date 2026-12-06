import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCourseDetails } from '../src/views/course-details.js';

const course = {
  id: 12,
  slug: 'corso-prova',
  title: 'Corso di prova',
  description: 'Un percorso completo.\n\nCon teoria e pratica.',
  program: 'Modulo introduttivo\n- Tecnica avanzata',
  duration: 'Lezioni online con accesso per sei mesi.',
  objectives: 'Eseguire la procedura.\nRiconoscere gli errori più comuni.',
  audience: 'Per professioniste del settore.',
  requirements: 'Conoscenza della tecnica base.',
  materials: 'Dispensa PDF.\nVideo didattici.',
  certificate_info: 'Attestato di partecipazione al termine.',
  list_price_cents: 12900,
  offer_price_cents: 9900,
  video_url: 'https://youtu.be/privateLesson123',
};

test('La pagina del corso organizza i contenuti esistenti e usa CTA associate al corso', () => {
  const page = String(renderCourseDetails(course, {
    included: [{ slug: 'corso-base', title: 'Corso base' }],
    reviews: [{ author: 'Allieva', body: 'Recensione autorizzata.' }],
    academy: { teacher_name: 'Mariangela', teacher_bio: 'Docente del corso.' },
  }));

  for (const text of ['Il percorso', 'Durata e accesso', 'Attestato', 'Cosa imparerai', 'Le competenze che acquisirai',
    'A chi è rivolto', 'Requisiti', 'Cosa include il corso', 'Corsi compresi nel percorso', 'Recensioni',
    'Con chi impari', 'Prenota una consulenza gratuita']) {
    assert.ok(page.includes(text), text);
  }
  assert.match(page, /class="course-program"/);
  assert.match(page, /href="\/call\?corso=12"/);
  assert.match(page, /href="\/corsi\/corso-base"/);
  assert.doesNotMatch(page, /12900|9900|129,00|99,00|€/);
  assert.doesNotMatch(page, /privateLesson123|youtube-nocookie|<iframe|autoplay/i);
});

test('La pagina nasconde le sezioni senza contenuti e protegge i testi dinamici', () => {
  const page = String(renderCourseDetails({ id: 3, title: '<script>Test</script>' }));

  assert.match(page, /Parliamo di &lt;script&gt;Test&lt;\/script&gt;/);
  assert.match(page, /href="\/call\?corso=3"/);
  assert.doesNotMatch(page, /course-program|course-inclusions|course-audience|course-facts|<script>/);
  assert.doesNotMatch(page, /undefined|null/);
});
