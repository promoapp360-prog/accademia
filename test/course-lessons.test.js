import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCourseLessons, renderCourseCompletion } from '../src/views/course-lessons.js';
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

test('Il riquadro di fine corso mostra il pulsante di richiesta attestato e gli stati successivi', () => {
  const ready = String(renderCourseCompletion({ courseId: 7, certificate: null, csrf: '<input type="hidden" name="_csrf" value="t">' }));
  assert.match(ready, /Hai terminato il corso/);
  assert.match(ready, /Richiedi il tuo attestato/i);
  assert.match(ready, /action="\/area\/corsi\/7\/richiedi-attestato"/);

  const pending = String(renderCourseCompletion({ courseId: 7, certificate: { id: 9, status: 'pending' } }));
  assert.match(pending, /Richiesta attestato inviata/);
  assert.match(pending, /href="\/area\/attestati"/);
  assert.doesNotMatch(pending, /richiedi-attestato/);

  const issued = String(renderCourseCompletion({ courseId: 7, certificate: { id: 9, status: 'issued' } }));
  assert.match(issued, /Scarica il tuo attestato/);
  assert.match(issued, /href="\/area\/attestati\/9"/);
});

function certificateHarness({ enrolled = true, completed = true, certificateMode = 'manual', existingCert = null } = {}) {
  const getRoutes = new Map();
  const postRoutes = new Map();
  let cert = existingCert;
  let inserts = 0;
  const lessons = [1, 2].map(id => ({
    id, module_id: 11, course_id: 7, title: `Lezione ${id}`,
    completed_at: completed ? '2026-12-12T10:00:00Z' : (id === 1 ? '2026-12-12T10:00:00Z' : null),
  }));
  const db = { async query(sql, params) {
    if (sql.startsWith('SELECT 1 FROM enrollments e')) return { rows: enrolled ? [{}] : [] };
    if (sql.startsWith('SELECT id, title, subtitle, video_url, certificate_mode FROM courses')) {
      return { rows: [{ id: 7, title: 'Laminazione Base', subtitle: '', video_url: '', certificate_mode: certificateMode }] };
    }
    if (sql.startsWith('SELECT title, certificate_mode FROM courses')) {
      return { rows: [{ title: 'Laminazione Base', certificate_mode: certificateMode }] };
    }
    if (sql.startsWith('SELECT sequential FROM courses')) return { rows: [{ sequential: false }] };
    if (sql.startsWith('SELECT id, title FROM modules')) return { rows: [{ id: 11, title: 'Modulo 1' }] };
    if (sql.startsWith('SELECT l.id, l.module_id, l.title, p.completed_at')) return { rows: lessons };
    if (sql.startsWith('SELECT count(l.id)::int AS total')) {
      return { rows: [{ total: 2, done: completed ? 2 : 1, last_lesson_id: 2 }] };
    }
    if (sql.startsWith('SELECT id, status') && sql.includes('FROM certificates')) return { rows: cert ? [cert] : [] };
    if (sql.startsWith('INSERT INTO certificates')) {
      if (cert) return { rowCount: 0, rows: [] };
      inserts++;
      cert = { id: 55, status: sql.includes("'issued'") ? 'issued' : 'pending' };
      return { rowCount: 1, rows: [cert] };
    }
    throw new Error(`Query inattesa: ${sql}`);
  } };
  registerStudentRoutes({
    get(path, ...handlers) { getRoutes.set(path, handlers); },
    post(path, ...handlers) { postRoutes.set(path, handlers); },
  }, { db, config: {} });
  async function run(map, path, courseId = 7) {
    const result = { flashes: [] };
    const ctx = {
      params: { id: String(courseId) },
      user: { id: 42, first_name: 'Giulia', last_name: 'Rossi', email: 'giulia@example.test', role: 'student' },
      settings: { academy: {}, tracking: {}, gifts: { enabled: false } },
      url: new URL(`https://academy.example.test${path.replace(':id', String(courseId))}`),
      req: { headers: { host: 'academy.example.test' } },
      cookies: {}, csrf: 'csrf-test', body: {},
      html(value) { result.page = String(value); },
      redirect(value) { result.redirect = value; },
      flashNext(msg) { result.flashes.push(msg); },
    };
    for (const handler of map.get(path)) {
      if (await handler(ctx) === false) break;
    }
    return result;
  }
  return {
    getCourse: () => run(getRoutes, '/area/corsi/:id'),
    requestCert: () => run(postRoutes, '/area/corsi/:id/richiedi-attestato'),
    inserts: () => inserts,
    cert: () => cert,
  };
}

test('La pagina del corso completato mostra il pulsante e registra la richiesta di attestato una sola volta', async () => {
  const h = certificateHarness({ completed: true, certificateMode: 'manual' });
  const before = await h.getCourse();
  assert.match(before.page, /Hai terminato il corso · Richiedi il tuo attestato/);

  const req1 = await h.requestCert();
  assert.equal(req1.redirect, '/area/corsi/7');
  assert.equal(h.inserts(), 1);
  assert.equal(h.cert().status, 'pending');
  assert.match(req1.flashes[0], /Richiesta inviata/);

  const req2 = await h.requestCert();
  assert.equal(req2.redirect, '/area/corsi/7');
  assert.equal(h.inserts(), 1);
  assert.match(req2.flashes[0], /già inviato/);

  const after = await h.getCourse();
  assert.match(after.page, /Richiesta attestato inviata/);
  assert.doesNotMatch(after.page, /richiedi-attestato/);
});

test('Senza completamento di tutte le lezioni il pulsante non compare e la richiesta viene bloccata', async () => {
  const h = certificateHarness({ completed: false, certificateMode: 'manual' });
  const page = await h.getCourse();
  assert.doesNotMatch(page.page, /richiedi-attestato/);
  await assert.rejects(() => h.requestCert(), error => error.status === 403);
  assert.equal(h.inserts(), 0);
});
