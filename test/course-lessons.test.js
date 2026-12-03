import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCourseLessons } from '../src/views/course-lessons.js';
import { registerStudentRoutes } from '../src/routes/student.js';

const outline = [{
  id: 1, title: 'Lezioni del corso',
  lessons: [1, 2, 3].map(id => ({ id, title: `Lezione ${id}`, completed_at: id === 1 ? '2026-01-01' : null })),
}];

test('Le schede mostrano tre lezioni ordinate, link protetti e stato di completamento', () => {
  const page = String(renderCourseLessons(outline));
  for (const id of [1, 2, 3]) {
    assert.match(page, new RegExp(`href="/area/lezioni/${id}"`));
    assert.match(page, new RegExp(`Lezione ${id}`));
    assert.match(page, new RegExp(`aria-hidden="true">0${id}`));
  }
  assert.match(page, /Completata · Rivedi la lezione/);
  assert.equal((page.match(/class="course-lesson-link"/g) || []).length, 3);
  assert.doesNotMatch(page, /youtu|iframe|autoplay/);
});

test('Le lezioni bloccate non hanno un collegamento e conservano la sequenza', () => {
  const page = String(renderCourseLessons(outline, { locked: new Set([2, 3]) }));
  assert.match(page, /href="\/area\/lezioni\/1"/);
  assert.doesNotMatch(page, /href="\/area\/lezioni\/[23]"/);
  assert.match(page, /si sblocca completando le lezioni precedenti/);
});

test('La numerazione continua fra moduli e i titoli sono escapati', () => {
  const page = String(renderCourseLessons([
    { title: '<script>modulo</script>', lessons: outline[0].lessons.slice(0, 1) },
    { title: 'Modulo 2', lessons: [{ id: 7, title: '<script>titolo</script>' }] },
  ]));
  assert.match(page, /aria-hidden="true">02/);
  assert.doesNotMatch(page, /<script>/);
  assert.match(page, /&lt;script&gt;titolo/);
});

function lessonHarness({ enrolled = true, signedIn = true } = {}) {
  const routes = new Map();
  const lessons = [1, 2, 3].map(id => ({
    id, module_id: 11, course_id: 7, title: `Lezione ${id}`,
    video_url: `https://youtu.be/VideoTest0${id}?autoplay=1`, body: '', completed_at: null,
  }));
  let progressWrites = 0;
  const db = { async query(sql, params) {
    if (sql.includes('LEFT JOIN digital_access_consents')) return { rows: [] };
    if (sql.startsWith('SELECT l.*, m.course_id')) return { rows: lessons.filter(l => l.id === params[0]) };
    if (sql.startsWith('SELECT 1 FROM enrollments e')) return { rows: enrolled ? [{}] : [] };
    if (sql.startsWith('SELECT sequential FROM courses')) return { rows: [{ sequential: false }] };
    if (sql.startsWith('SELECT id, title FROM modules')) return { rows: [{ id: 11, title: 'Lezioni del corso' }] };
    if (sql.startsWith('SELECT l.id, l.module_id, l.title, p.completed_at')) return { rows: lessons };
    if (sql.startsWith('INSERT INTO lesson_progress')) { progressWrites++; return { rows: [] }; }
    if (sql.startsWith('SELECT lf.title')) return { rows: [] };
    throw new Error(`Query inattesa: ${sql}`);
  } };
  registerStudentRoutes({ get(path, ...handlers) { routes.set(path, handlers); }, post() {} }, { db, config: {} });
  return {
    progressWrites: () => progressWrites,
    async get(id) {
      const result = {};
      const ctx = {
        params: { id: String(id) }, user: signedIn ? { id: 42, first_name: 'Allieva', role: 'student' } : null,
        settings: { academy: {}, tracking: {}, gifts: { enabled: false } },
        url: new URL(`https://academy.example.test/area/lezioni/${id}`), cookies: {}, csrf: 'csrf-test',
        html(value) { result.page = String(value); }, redirect(value) { result.redirect = value; },
      };
      for (const handler of routes.get('/area/lezioni/:id')) {
        if (await handler(ctx) === false) break;
      }
      return result;
    },
  };
}

test('Le tre lezioni mostrano ciascuna il proprio player, senza autoplay, con navigazione corretta', async () => {
  const student = lessonHarness();
  for (const id of [1, 2, 3]) {
    const { page } = await student.get(id);
    assert.match(page, new RegExp(`Lezione ${id} di 3`));
    assert.match(page, new RegExp(`youtube-nocookie.com/embed/VideoTest0${id}`));
    assert.equal((page.match(/data-video-src=/g) || []).length, 1);
    assert.doesNotMatch(page, /<iframe/);
    assert.doesNotMatch(page, /autoplay/i);
    assert.match(page, /course-lessons\.css/);
    if (id > 1) assert.match(page, new RegExp(`href="/area/lezioni/${id - 1}"`));
    if (id < 3) assert.match(page, new RegExp(`href="/area/lezioni/${id + 1}"`));
  }
  assert.equal(student.progressWrites(), 3);
});

test('Gli anonimi e le allieve senza accesso non vedono i video e non creano progressi', async () => {
  const anon = lessonHarness({ signedIn: false });
  const response = await anon.get(1);
  assert.match(response.redirect, /^\/accedi\?next=/);
  assert.equal(response.page, undefined);
  assert.equal(anon.progressWrites(), 0);
  const denied = lessonHarness({ enrolled: false });
  for (const id of [1, 2, 3]) await assert.rejects(() => denied.get(id), error => error.status === 403);
  assert.equal(denied.progressWrites(), 0);
});
