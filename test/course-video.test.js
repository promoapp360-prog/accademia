import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoEmbed, videoBlock, raw } from '../src/views/html.js';
import { renderCourseHero } from '../src/views/course-hero.js';
import { renderLamiAdvance } from '../src/views/lami-advance.js';
import { registerCourseRoutes } from '../src/routes/admin/courses.js';

const id = 'AbcD_1234-x';
const course = { id: 7, slug: 'corso-prova', title: 'Corso di prova', subtitle: 'Teoria e pratica.', video_url: `https://youtu.be/${id}` };
const options = { cover: '/static/img/copertina.webp', coverDimensions: raw('width="800" height="600"') };

test('YouTube normale, condiviso, Shorts, live e incorporamento usano solo il dominio privacy', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=8`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=condivisione`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) assert.equal(videoEmbed(url), `https://www.youtube-nocookie.com/embed/${id}`);
  for (const url of ['javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=abcdefg', 'ftp://youtube.com/watch?v=abcdefg', 'https://youtube.com/playlist?list=abcdefg', 'https://youtu.be/bad<script>']) {
    assert.equal(videoEmbed(url), null, url);
  }
  assert.equal(videoEmbed('https://vimeo.com/123456'), 'https://player.vimeo.com/video/123456');
  assert.match(String(videoBlock(course.video_url)), /loading="lazy"/);
});

test('Il video compare una sola volta nel primo blocco, senza foto duplicata o autoplay', () => {
  const hero = String(renderCourseHero(course, options));
  assert.match(hero, /loading="eager"/);
  assert.match(hero, /title="Presentazione: Corso di prova"/);
  assert.doesNotMatch(hero, /<img|autoplay/);
  const lami = String(renderLamiAdvance(course, { ...options, settings: {}, reviews: [] }));
  assert.equal((lami.match(/<iframe/g) || []).length, 1);
  assert.ok(lami.indexOf('<iframe') < lami.indexOf('class="lami-content"'));
  assert.doesNotMatch(lami, /href="\/corsi\/corso-prova\/prezzo"/);
  assert.match(lami, /Prenota una consulenza/);
});

test('Senza video la foto conserva le dimensioni originali; titoli e URL sono sicuri', () => {
  const hero = String(renderCourseHero({ ...course, title: '<script>test</script>', video_url: '' }, options));
  assert.doesNotMatch(hero, /<iframe|<script>/);
  assert.match(hero, /width="800" height="600"/);
  assert.match(hero, /&lt;script&gt;test&lt;\/script&gt;/);
  assert.match(hero, /href="\/corsi\/corso-prova\/prezzo"/);
});

function adminHarness(initialUrl = '') {
  const routes = new Map();
  const stored = { ...course, video_url: initialUrl };
  let writes = 0;
  const db = { async query(sql, params) {
    if (sql.startsWith('SELECT * FROM courses WHERE id')) return { rows: [stored] };
    if (sql.startsWith('UPDATE courses SET title=')) { stored.video_url = params[9]; writes++; }
    return { rows: [] };
  } };
  registerCourseRoutes({ get() {}, post(path, ...handlers) { routes.set(path, handlers); } }, { db, config: {} });
  return { stored, writes: () => writes, async save(url) {
    const messages = [];
    const ctx = { params: { id: '7' }, body: { title: course.title, slug: course.slug, status: 'published', video_url: url }, files: {},
      flashNext: (...args) => messages.push(args), redirect() {} };
    await routes.get('/admin/corsi/:id').at(-1)(ctx);
    return messages;
  } };
}

test('La scheda admin salva, sostituisce e rimuove il video; rifiuta link non validi senza scrivere', async () => {
  const admin = adminHarness();
  await admin.save(course.video_url);
  assert.equal(admin.stored.video_url, course.video_url);
  await admin.save('https://www.youtube.com/shorts/ZyxW_9876-a');
  assert.equal(admin.stored.video_url, 'https://www.youtube.com/shorts/ZyxW_9876-a');
  const errors = await admin.save('https://example.test/video');
  assert.equal(admin.writes(), 2);
  assert.match(errors[0][0], /Link video non valido/);
  assert.equal(errors[0][1], 'err');
  await admin.save('');
  assert.equal(admin.stored.video_url, '');
  assert.equal(admin.writes(), 3);
});
