import { uiIcon } from '../views/icons.js';
import { HttpError } from '../http/core.js';
import { html, raw, paragraphs, videoBlock, dateIt, euro } from '../views/html.js';
import { layout, csrfField } from '../views/layout.js';
import { requireStudent } from '../services/auth.js';
import { accessibleCourses, hasCourseAccess, courseProgress, courseOutline, afterLessonCompleted } from '../services/access.js';
import { buildCertificate } from '../services/certificates.js';
import { sendTemplate, baseUrl } from '../services/email.js';

const STATUS_LABEL = { pending: 'In attesa', partial: 'Parzialmente pagato', paid: 'Pagato', refunded: 'Rimborsato', cancelled: 'Annullato' };

export function registerStudentRoutes(router, { db, config }) {
  const page = (ctx, title, body) => ctx.html(layout(ctx, { title, noindex: true, body: html`<section class="wrap block">${body}</section>` }));

  router.get('/area', requireStudent, async (ctx) => {
    const courses = await accessibleCourses(db, ctx.user.id);
    for (const c of courses) c.progress = await courseProgress(db, ctx.user.id, c.id);
    const certs = (await db.query(`SELECT ce.id, ce.status, ce.issued_at, c.title FROM certificates ce JOIN courses c ON c.id = ce.course_id WHERE ce.user_id = $1 ORDER BY ce.created_at DESC`, [ctx.user.id])).rows;
    const orders = (await db.query(`SELECT o.created_at, o.agreed_price_cents, o.status, c.title FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.user_id = $1 ORDER BY o.created_at DESC`, [ctx.user.id])).rows;
    const groups = { 'in corso': [], 'da iniziare': [], completato: [] };
    for (const c of courses) groups[c.progress.state].push(c);
    const card = (c) => html`<article class="card course-progress">
      <div class="card-body"><h3>${c.title}</h3>${c.via ? html`<p class="small">Incluso in: ${c.via}</p>` : ''}
      <div class="progress" role="progressbar" aria-valuenow="${c.progress.percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${c.progress.percent}%"></span></div>
      <p class="small">${c.progress.done}/${c.progress.total} lezioni · ${c.progress.percent}%${c.expires_at ? html` · accesso fino al ${dateIt(c.expires_at)}` : ''}</p>
      <a class="btn btn-small" href="/area/corsi/${c.id}">${c.progress.state === 'da iniziare' ? 'Inizia il corso' : c.progress.state === 'completato' ? 'Rivedi le lezioni' : 'Riprendi il corso'}</a></div></article>`;
    page(ctx, 'Area allieve', html`<div class="row-between"><h1>Ciao ${ctx.user.first_name}</h1><div class="btn-row"><a class="btn btn-small btn-outline" href="/area/materiali">Materiali</a><a class="btn btn-small btn-outline" href="/area/profilo">Profilo</a>
      <form method="post" action="/esci">${csrfField(ctx)}<button class="btn btn-small btn-outline">Esci</button></form></div></div>
      ${courses.length ? '' : html`<p class="empty">Non hai ancora corsi attivi. I corsi compaiono qui dopo l'acquisto confermato o l'assegnazione da parte dell'Academy. <a href="/corsi">Scopri i corsi</a></p>`}
      ${Object.entries({ 'In corso': groups['in corso'], 'Da iniziare': groups['da iniziare'], Completati: groups.completato })
    .map(([t, list]) => (list.length ? html`<h2>${t}</h2><div class="cards">${list.map(card)}</div>` : ''))}
      ${certs.length ? html`<h2>Attestati</h2><ul class="list plain">${certs.map((c) => html`<li>${c.title} – ${c.status === 'issued' ? html`<a href="/area/attestati/${c.id}">Scarica PDF</a> (${dateIt(c.issued_at)})` : c.status === 'pending' ? 'in attesa di approvazione' : 'non disponibile'}</li>`)}</ul>` : ''}
      ${orders.length ? html`<h2>I miei acquisti</h2><table class="table"><thead><tr><th>Data</th><th>Corso</th><th>Importo</th><th>Stato</th></tr></thead><tbody>
        ${orders.map((o) => html`<tr><td>${dateIt(o.created_at)}</td><td>${o.title}</td><td>${euro(o.agreed_price_cents)}</td><td>${STATUS_LABEL[o.status]}</td></tr>`)}</tbody></table>` : ''}`);
  });

  router.get('/area/materiali', requireStudent, async (ctx) => {
    const courses = await accessibleCourses(db, ctx.user.id);
    const sections = [];
    for (const c of courses) {
      const { locked } = await lockState(c.id, ctx.user.id);
      const rows = (await db.query(`SELECT lf.title, lf.file_id, f.name, f.mime, f.size, l.id AS lesson_id, l.title AS lesson FROM lesson_files lf JOIN files f ON f.id = lf.file_id
        JOIN lessons l ON l.id = lf.lesson_id AND l.published JOIN modules m ON m.id = l.module_id WHERE m.course_id = $1 ORDER BY m.position, m.id, l.position, l.id, lf.position`, [c.id])).rows
        .filter((r) => !locked.has(r.lesson_id));
      if (rows.length) sections.push({ title: c.title, rows });
    }
    page(ctx, 'Materiali didattici', html`<p><a href="/area">${uiIcon('arrow-left')} I miei corsi</a></p><h1>Materiali didattici</h1>
      ${sections.length ? sections.map((s) => html`<h2>${s.title}</h2><ul class="list plain">${s.rows.map((r) => html`<li><a href="/area/file/${r.file_id}">${r.title || r.name}</a> <span class="small">· ${r.lesson} · ${Math.max(1, Math.round(r.size / 1024))} KB</span></li>`)}</ul>`)
    : html`<p class="empty">Nei corsi a cui hai accesso non ci sono materiali scaricabili disponibili.</p>`}`);
  });

  async function requireAccess(ctx, courseId) {
    if (!(await hasCourseAccess(db, ctx.user.id, courseId))) throw new HttpError(403, 'Non hai accesso a questo corso.');
  }

  router.get('/area/corsi/:id', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Corso non trovato.');
    await requireAccess(ctx, id);
    const c = (await db.query('SELECT id, title, subtitle, video_url FROM courses WHERE id = $1', [id])).rows[0];
    const outline = await courseOutline(db, id, ctx.user.id);
    const { locked } = await lockState(id, ctx.user.id);
    const prog = await courseProgress(db, ctx.user.id, id);
    const first = outline.flatMap((m) => m.lessons)[0];
    const resume = prog.lastLessonId || first?.id;
    page(ctx, c.title, html`<p><a href="/area">${uiIcon('arrow-left')} I miei corsi</a></p><h1>${c.title}</h1>
      ${c.video_url ? html`<section class="block"><h2>Video del corso</h2>${videoBlock(c.video_url, `Video del corso: ${c.title}`, { eager: true })}</section>` : ''}
      <div class="progress"><span style="width:${prog.percent}%"></span></div><p class="small">${prog.state} · ${prog.percent}%</p>
      ${resume ? html`<p><a class="btn" href="/area/lezioni/${resume}">${prog.lastLessonId ? 'Riprendi da dove eri rimasta' : 'Inizia il corso'}</a></p>` : html`<p class="empty">Non ci sono ancora lezioni disponibili per questo corso.</p>`}
      ${outline.map((m) => html`<section class="module"><h2>${m.title}</h2><ol class="lessons">${m.lessons.map((l) => html`<li class="${l.completed_at ? 'done' : ''}">${locked.has(l.id) ? html`<span class="locked">${l.title}</span> <span class="badge">si sblocca completando le lezioni precedenti</span>` : html`<a href="/area/lezioni/${l.id}">${l.title}</a>`}${l.completed_at ? html` <span class="badge">completata</span>` : ''}</li>`)}</ol></section>`)}`);
  });

  async function lessonWithCourse(id) {
    const l = (await db.query(`SELECT l.*, m.course_id FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.id = $1 AND l.published`, [id])).rows[0];
    if (!l) throw new HttpError(404, 'Lezione non trovata.');
    return l;
  }

  // Corsi "in ordine progressivo": una lezione si apre solo quando le precedenti sono completate
  async function lockState(courseId, userId) {
    const seq = (await db.query('SELECT sequential FROM courses WHERE id = $1', [courseId])).rows[0]?.sequential;
    const flat = (await courseOutline(db, courseId, userId)).flatMap((m) => m.lessons);
    const locked = new Set();
    if (seq) { let open = true; for (const l of flat) { if (!open) locked.add(l.id); if (!l.completed_at) open = false; } }
    return { flat, locked };
  }

  router.get('/area/lezioni/:id', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Lezione non trovata.');
    const l = await lessonWithCourse(id);
    await requireAccess(ctx, l.course_id);
    const { flat, locked } = await lockState(l.course_id, ctx.user.id);
    if (locked.has(id)) throw new HttpError(403, 'Questa lezione si sblocca dopo aver completato le lezioni precedenti.');
    await db.query(`INSERT INTO lesson_progress(user_id, lesson_id, last_viewed_at) VALUES ($1,$2,now())
      ON CONFLICT (user_id, lesson_id) DO UPDATE SET last_viewed_at = now()`, [ctx.user.id, id]);
    const allFiles = (await db.query('SELECT lf.title, lf.file_id, f.name, f.mime FROM lesson_files lf JOIN files f ON f.id = lf.file_id WHERE lf.lesson_id = $1 ORDER BY lf.position, lf.id', [id])).rows;
    const images = allFiles.filter((f) => /^image\//.test(f.mime));
    const files = allFiles.filter((f) => !/^image\//.test(f.mime));
    const idx = flat.findIndex((x) => x.id === id);
    const done = flat[idx]?.completed_at;
    page(ctx, l.title, html`<p><a href="/area/corsi/${l.course_id}">${uiIcon('arrow-left')} Indice del corso</a></p><h1>${l.title}</h1>
      ${l.video_url ? videoBlock(l.video_url, l.title) : ''}
      ${paragraphs(l.body)}
      ${images.length ? html`<div class="lesson-images">${images.map((f) => html`<figure><img src="/area/file/${f.file_id}" alt="${f.title || f.name}" loading="lazy">${f.title ? html`<figcaption>${f.title}</figcaption>` : ''}</figure>`)}</div>` : ''}
      ${files.length ? html`<h2>Materiali</h2><ul class="list plain">${files.map((f) => html`<li><a href="/area/file/${f.file_id}?lezione=${id}">${f.title || f.name}</a></li>`)}</ul>` : ''}
      <div class="btn-row">
        ${done ? html`<span class="badge">Lezione completata</span>` : html`<form method="post" action="/area/lezioni/${id}/completa">${csrfField(ctx)}<button class="btn">Segna come completata</button></form>`}
        ${idx > 0 ? html`<a class="btn btn-outline" href="/area/lezioni/${flat[idx - 1].id}">${uiIcon('arrow-left')} Lezione precedente</a>` : ''}
        ${idx >= 0 && idx < flat.length - 1 && !locked.has(flat[idx + 1].id) ? html`<a class="btn btn-outline" href="/area/lezioni/${flat[idx + 1].id}">Lezione successiva ${uiIcon('arrow-right')}</a>` : ''}
      </div>`);
  });

  router.post('/area/lezioni/:id/completa', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Lezione non trovata.');
    const l = await lessonWithCourse(id);
    await requireAccess(ctx, l.course_id);
    if ((await lockState(l.course_id, ctx.user.id)).locked.has(id)) throw new HttpError(403, 'Questa lezione si sblocca dopo aver completato le lezioni precedenti.');
    await db.query(`INSERT INTO lesson_progress(user_id, lesson_id, completed_at, last_viewed_at) VALUES ($1,$2,now(),now())
      ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed_at = COALESCE(lesson_progress.completed_at, now()), last_viewed_at = now()`, [ctx.user.id, id]);
    const p = await afterLessonCompleted(db, ctx.user.id, l.course_id);
    if (p.state === 'completato') ctx.flashNext('Complimenti, hai completato il corso!');
    if (p.certificateIssued) {
      const title = (await db.query('SELECT title FROM courses WHERE id = $1', [l.course_id])).rows[0].title;
      await sendTemplate(db, config, ctx.settings, ctx.user.email, 'certificate', { name: ctx.user.first_name, course: title, site: baseUrl(ctx, config) });
    }
    const flat = (await courseOutline(db, l.course_id, ctx.user.id)).flatMap((m) => m.lessons);
    const next = flat[flat.findIndex((x) => x.id === id) + 1];
    ctx.redirect(next ? `/area/lezioni/${next.id}` : `/area/corsi/${l.course_id}`);
  });

  // Materiali riservati: autorizzazione verificata sul server a ogni download
  router.get('/area/file/:id', requireStudent, async (ctx) => {
    const fid = Number(ctx.params.id); if (!Number.isInteger(fid)) throw new HttpError(404, 'File non trovato.');
    const links = (await db.query(`SELECT m.course_id, l.id AS lesson_id FROM lesson_files lf JOIN lessons l ON l.id = lf.lesson_id AND l.published JOIN modules m ON m.id = l.module_id WHERE lf.file_id = $1`, [fid])).rows;
    let allowed = false;
    for (const x of links) {
      if (await hasCourseAccess(db, ctx.user.id, x.course_id) && !(await lockState(x.course_id, ctx.user.id)).locked.has(x.lesson_id)) { allowed = true; break; }
    }
    if (!allowed) throw new HttpError(403, 'Non hai accesso a questo materiale.');
    const f = (await db.query('SELECT name, mime, data FROM files WHERE id = $1', [fid])).rows[0];
    ctx.res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; plugin-types application/pdf");
    const inline = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(f.mime);
    ctx.send(f.data, { 'Content-Type': f.mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(f.name)}"`, 'Cache-Control': 'private, no-store' });
  });

  router.get('/area/attestati/:id', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Attestato non trovato.');
    const r = await buildCertificate(db, ctx.settings, id, ctx.user.id);
    if (!r) throw new HttpError(404, 'Attestato non disponibile.');
    ctx.send(r.pdf, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="attestato-${r.code}.pdf"` });
  });
  void raw;
}
