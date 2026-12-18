import { uiIcon } from '../views/icons.js';
import { HttpError } from '../http/core.js';
import { html, raw, paragraphs, videoBlock } from '../views/html.js';
import { csrfField } from '../views/layout.js';
import { studentLayout } from '../views/student-layout.js';
import { renderDashboard, renderStudentCourses, renderStudentCatalog, renderStudentOrders, renderStudentCertificates, renderStudentSupport } from '../views/student-dashboard.js';
import { studentCourses, upcomingCourses, studentCatalog, studentOrders, studentCertificates, studentResume } from '../services/student-area.js';
import { upsertContact } from '../services/contacts.js';
import { requireStudent } from '../services/auth.js';
import { accessibleCourses, hasCourseAccess, courseProgress, courseOutline, afterLessonCompleted, requestCourseCertificate } from '../services/access.js';
import { buildCertificate } from '../services/certificates.js';
import { sendTemplate, notifyAdmin, baseUrl } from '../services/email.js';
import { renderCourseLessons, renderCourseCompletion } from '../views/course-lessons.js';
import { digitalGateState, acceptDigitalStart, confirmationText } from '../services/course-contracts.js';
import { digitalConsent } from '../views/digital-consent.js';

export function registerStudentRoutes(router, { db, config }) {
  const page = (ctx, title, body, stylesheets = []) => ctx.html(studentLayout(ctx, { title, stylesheets, body }));

  router.get('/area', requireStudent, async (ctx) => {
    const userId = ctx.user.id;
    const [courses, certificates, orders, catalog] = await Promise.all([
      studentCourses(db, userId), studentCertificates(db, userId),
      studentOrders(db, userId), studentCatalog(db, userId, config, ctx.settings),
    ]);
    const resume = await studentResume(db, userId, courses);
    page(ctx, 'La mia dashboard', renderDashboard({ user: ctx.user, courses, certificates, orders, catalog, resume }));
  });

  router.get('/area/corsi', requireStudent, async (ctx) => {
    const [courses, upcoming] = await Promise.all([studentCourses(db, ctx.user.id), upcomingCourses(db, ctx.user.id)]);
    page(ctx, 'I miei corsi', renderStudentCourses({ courses, upcoming }));
  });

  router.get('/area/esplora', requireStudent, async (ctx) => {
    page(ctx, 'Esplora i corsi', renderStudentCatalog({ courses: await studentCatalog(db, ctx.user.id, config, ctx.settings), ctx }));
  });

  router.post('/area/preiscrizione/:slug', requireStudent, async (ctx) => {
    const course = (await db.query(`SELECT id, slug, title FROM courses WHERE slug = $1 AND status = 'published'`, [ctx.params.slug])).rows[0];
    if (!course) throw new HttpError(404, 'Corso non trovato.');
    const u = ctx.user;
    const cid = await db.tx(async (tx) => {
      const { id } = await upsertContact(tx, {
        first_name: u.first_name || 'Allieva', last_name: u.last_name || '', email: u.email, phone: u.phone || '',
        city: '', experience: '', business: '', message: '', privacy: true, marketing: false,
      }, { dedupe: ctx.settings.price_unlock.dedupe, source: '/area/esplora', userId: u.id });
      await tx.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, message) VALUES ($1,'info_request',$2,'/area/esplora',$3)`,
        [id, course.id, `Preiscrizione al corso ${course.title} dall’area allieve (attivazione gennaio 2027)`]);
      return id;
    });
    await sendTemplate(db, config, ctx.settings, u.email, 'infoReceived', { name: u.first_name || 'Allieva', course: `Preiscrizione: ${course.title}` });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'preiscrizione al corso', who: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email, course: course.title, link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.flashNext(`Preiscrizione registrata per ${course.title}. Ti avviseremo appena il corso sarà attivo.`);
    ctx.redirect('/area/esplora');
  });

  router.get('/area/acquisti', requireStudent, async (ctx) => {
    page(ctx, 'I miei acquisti', renderStudentOrders({ orders: await studentOrders(db, ctx.user.id), orderReceived: ctx.query?.ordine === 'ricevuto' }));
  });

  router.get('/area/attestati', requireStudent, async (ctx) => {
    page(ctx, 'I miei attestati', renderStudentCertificates({ certificates: await studentCertificates(db, ctx.user.id) }));
  });

  router.get('/area/assistenza', requireStudent, (ctx) => {
    page(ctx, 'Assistenza', renderStudentSupport());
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
    page(ctx, 'Materiali didattici', html`<p><a href="/area/corsi">${uiIcon('arrow-left')} I miei corsi</a></p><h1>Materiali didattici</h1>
      ${sections.length ? sections.map((s) => html`<h2>${s.title}</h2><ul class="list plain">${s.rows.map((r) => html`<li><a href="/area/file/${r.file_id}">${r.title || r.name}</a> <span class="small">· ${r.lesson} · ${Math.max(1, Math.round(r.size / 1024))} KB</span></li>`)}</ul>`)
    : html`<p class="empty">Nei corsi a cui hai accesso non ci sono materiali scaricabili disponibili.</p>`}`);
  });

  async function requireAccess(ctx, courseId) {
    if (!(await hasCourseAccess(db, ctx.user.id, courseId))) throw new HttpError(403, 'Non hai accesso a questo corso.');
  }

  async function contentGate(ctx, courseId) {
    const state = await digitalGateState(db, ctx.user.id, courseId);
    if (!state) return false;
    page(ctx, 'Prima di iniziare', html`<h1>Prima di iniziare</h1>${digitalConsent(ctx, courseId, state, ctx.url.pathname)}`);
    return true;
  }
  router.post('/area/corsi/:id/consenso', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Corso non trovato.');
    await requireAccess(ctx, id);
    const state = await digitalGateState(db, ctx.user.id, id);
    if (!state) return ctx.redirect(`/area/corsi/${id}`);
    if (ctx.body.consent_0 !== '1' || ctx.body.consent_1 !== '1') throw new HttpError(422, 'Per richiedere l’avvio anticipato servono entrambe le dichiarazioni. Puoi anche attendere il termine ordinario di recesso.');
    const receipt = await acceptDigitalStart(db, { state, user: ctx.user, settings: ctx.settings });
    ctx.send(confirmationText(receipt.snapshot) + `\nSHA-256: ${receipt.snapshot_hash}\n`, {
      'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="conferma-contenuti-${state.order_id}.txt"`,
    });
  });
  router.post('/area/corsi/:id/avvia', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Corso non trovato.');
    await requireAccess(ctx, id);
    // La destinazione è vincolata al corso e alle sue lezioni/materiali pubblicati.
    const next = String(ctx.body.next || '');
    let valid = false;
    if (next === `/area/corsi/${id}`) valid = Boolean((await db.query('SELECT video_url FROM courses WHERE id = $1', [id])).rows[0]?.video_url);
    const lesson = /^\/area\/lezioni\/(\d+)$/.exec(next);
    const file = /^\/area\/file\/(\d+)$/.exec(next);
    if (lesson) valid = (await lessonWithCourse(Number(lesson[1]))).course_id === id && !(await lockState(id, ctx.user.id)).locked.has(Number(lesson[1]));
    if (file) {
      const links = (await db.query('SELECT l.id FROM lesson_files lf JOIN lessons l ON l.id = lf.lesson_id AND l.published JOIN modules m ON m.id = l.module_id WHERE lf.file_id = $1 AND m.course_id = $2', [Number(file[1]), id])).rows;
      const { locked } = await lockState(id, ctx.user.id);
      valid = links.some((l) => !locked.has(l.id));
    }
    if (!valid) throw new HttpError(400, 'Destinazione non valida per questo corso.');
    const state = await digitalGateState(db, ctx.user.id, id);
    if (state) {
      if (!state.accepted_at || !state.receipt_provided_at) throw new HttpError(403, 'Prima accetta le dichiarazioni e scarica la conferma contrattuale.');
      await db.query(`UPDATE digital_access_consents SET started_at = now(), first_resource = $3
        WHERE order_id = $1 AND user_id = $2 AND started_at IS NULL`, [state.order_id, ctx.user.id, next]);
    }
    ctx.redirect(next);
  });
  router.get('/area/acquisti/:id/conferma.txt', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Conferma non trovata.');
    const consent = (await db.query('SELECT snapshot, snapshot_hash FROM digital_access_consents WHERE order_id = $1 AND user_id = $2', [id, ctx.user.id])).rows[0];
    const contract = (await db.query('SELECT snapshot FROM order_documents WHERE order_id = $1 AND user_id = $2', [id, ctx.user.id])).rows[0];
    if (!consent && !contract) throw new HttpError(404, 'Conferma non disponibile.');
    ctx.send(confirmationText(consent?.snapshot || contract.snapshot) + (consent ? `\nSHA-256: ${consent.snapshot_hash}\n` : ''),
      { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="conferma-ordine-${id}.txt"` });
  });

  router.get('/area/corsi/:id', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Corso non trovato.');
    await requireAccess(ctx, id);
    const c = (await db.query('SELECT id, title, subtitle, video_url, certificate_mode FROM courses WHERE id = $1', [id])).rows[0];
    const outline = await courseOutline(db, id, ctx.user.id);
    const { locked } = await lockState(id, ctx.user.id);
    const prog = await courseProgress(db, ctx.user.id, id);
    const first = outline.flatMap((m) => m.lessons)[0];
    const resume = prog.lastLessonId || first?.id;
    const gate = c.video_url ? await digitalGateState(db, ctx.user.id, id) : null;
    const cert = prog.state === 'completato' && c.certificate_mode !== 'disabled'
      ? (await db.query('SELECT id, status, issued_at FROM certificates WHERE user_id = $1 AND course_id = $2', [ctx.user.id, id])).rows[0] || null
      : null;
    page(ctx, c.title, html`<p><a href="/area/corsi">${uiIcon('arrow-left')} I miei corsi</a></p><h1>${c.title}</h1>
      ${c.video_url ? html`<section class="block"><h2>Video del corso</h2>${gate ? digitalConsent(ctx, id, gate, `/area/corsi/${id}`) : videoBlock(c.video_url, `Video del corso: ${c.title}`, { eager: true })}</section>` : ''}
      <div class="progress"><span style="width:${prog.percent}%"></span></div><p class="small">${prog.state} · ${prog.percent}%</p>
      ${resume ? html`<p><a class="btn" href="/area/lezioni/${resume}">${prog.lastLessonId ? 'Riprendi da dove eri rimasta' : 'Inizia il corso'}</a></p>` : html`<p class="empty">Non ci sono ancora lezioni disponibili per questo corso.</p>`}
      ${renderCourseLessons(outline, { locked })}
      ${prog.state === 'completato' && c.certificate_mode !== 'disabled' ? renderCourseCompletion({ courseId: id, certificate: cert, csrf: csrfField(ctx) }) : ''}`, ['/static/css/course-lessons.css?v=2']);
  });

  router.post('/area/corsi/:id/richiedi-attestato', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Corso non trovato.');
    await requireAccess(ctx, id);
    const prog = await courseProgress(db, ctx.user.id, id);
    if (prog.state !== 'completato') throw new HttpError(403, 'Completa tutte le lezioni del corso prima di richiedere l’attestato.');
    const res = await requestCourseCertificate(db, ctx.user.id, id);
    if (res.status === 'disabled') throw new HttpError(400, 'Questo corso non prevede il rilascio di un attestato.');
    if (res.status === 'revoked') {
      ctx.flashNext('L’attestato per questo corso non è disponibile. Contatta l’assistenza.');
      return ctx.redirect(`/area/corsi/${id}`);
    }
    if (res.status === 'issued') {
      if (res.created) {
        await sendTemplate(db, config, ctx.settings, ctx.user.email, 'certificate', { name: ctx.user.first_name, course: res.title, site: baseUrl(ctx, config) });
        ctx.flashNext('Il tuo attestato è pronto per il download.');
      } else {
        ctx.flashNext('Il tuo attestato è già disponibile.');
      }
      return ctx.redirect(`/area/corsi/${id}`);
    }
    if (res.created) {
      await notifyAdmin(db, config, ctx.settings, {
        what: 'richiesta di attestato',
        who: `${ctx.user.first_name || ''} ${ctx.user.last_name || ''}`.trim() || ctx.user.email,
        course: res.title,
        link: `${baseUrl(ctx, config)}/admin/attestati`,
      });
      ctx.flashNext('Richiesta inviata! Riceverai un’email appena il tuo attestato sarà pronto.');
    } else {
      ctx.flashNext('Hai già inviato la richiesta per questo attestato.');
    }
    ctx.redirect(`/area/corsi/${id}`);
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
    if (await contentGate(ctx, l.course_id)) return;
    await db.query(`INSERT INTO lesson_progress(user_id, lesson_id, last_viewed_at) VALUES ($1,$2,now())
      ON CONFLICT (user_id, lesson_id) DO UPDATE SET last_viewed_at = now()`, [ctx.user.id, id]);
    const allFiles = (await db.query('SELECT lf.title, lf.file_id, f.name, f.mime FROM lesson_files lf JOIN files f ON f.id = lf.file_id WHERE lf.lesson_id = $1 ORDER BY lf.position, lf.id', [id])).rows;
    const images = allFiles.filter((f) => /^image\//.test(f.mime));
    const files = allFiles.filter((f) => !/^image\//.test(f.mime));
    const idx = flat.findIndex((x) => x.id === id);
    const done = flat[idx]?.completed_at;
    const courseCompleted = flat.length > 0 && flat.every((x) => x.completed_at);
    let completionBlock = '';
    if (courseCompleted) {
      const certMode = (await db.query('SELECT certificate_mode FROM courses WHERE id = $1', [l.course_id])).rows[0]?.certificate_mode;
      if (certMode && certMode !== 'disabled') {
        const cert = (await db.query('SELECT id, status, issued_at FROM certificates WHERE user_id = $1 AND course_id = $2', [ctx.user.id, l.course_id])).rows[0] || null;
        completionBlock = renderCourseCompletion({ courseId: l.course_id, certificate: cert, csrf: csrfField(ctx) });
      }
    }
    page(ctx, l.title, html`<p><a href="/area/corsi/${l.course_id}">${uiIcon('arrow-left')} Indice del corso</a></p>
      <div class="lesson-heading"><p class="lesson-heading-label">Lezione ${idx + 1} di ${flat.length}</p><h1>${l.title}</h1></div>
      ${l.video_url ? html`<div class="lesson-player">${videoBlock(l.video_url, l.title, { eager: true })}</div>` : ''}
      ${paragraphs(l.body)}
      ${images.length ? html`<div class="lesson-images">${images.map((f) => html`<figure><img src="/area/file/${f.file_id}" alt="${f.title || f.name}" loading="lazy">${f.title ? html`<figcaption>${f.title}</figcaption>` : ''}</figure>`)}</div>` : ''}
      ${files.length ? html`<h2>Materiali</h2><ul class="list plain">${files.map((f) => html`<li><a href="/area/file/${f.file_id}?lezione=${id}">${f.title || f.name}</a></li>`)}</ul>` : ''}
      <div class="btn-row">
        ${done ? html`<span class="badge">Lezione completata</span>` : html`<form method="post" action="/area/lezioni/${id}/completa">${csrfField(ctx)}<button class="btn">Segna come completata</button></form>`}
        ${idx > 0 ? html`<a class="btn btn-outline" href="/area/lezioni/${flat[idx - 1].id}">${uiIcon('arrow-left')} Lezione precedente</a>` : ''}
        ${idx >= 0 && idx < flat.length - 1 && !locked.has(flat[idx + 1].id) ? html`<a class="btn btn-outline" href="/area/lezioni/${flat[idx + 1].id}">Lezione successiva ${uiIcon('arrow-right')}</a>` : ''}
      </div>
      ${completionBlock}`, ['/static/css/course-lessons.css?v=2']);
  });

  router.post('/area/lezioni/:id/completa', requireStudent, async (ctx) => {
    const id = Number(ctx.params.id); if (!Number.isInteger(id)) throw new HttpError(404, 'Lezione non trovata.');
    const l = await lessonWithCourse(id);
    await requireAccess(ctx, l.course_id);
    if ((await lockState(l.course_id, ctx.user.id)).locked.has(id)) throw new HttpError(403, 'Questa lezione si sblocca dopo aver completato le lezioni precedenti.');
    if (await digitalGateState(db, ctx.user.id, l.course_id)) throw new HttpError(403, 'Prima di completare la lezione devi richiedere l’avvio dei contenuti.');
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
    let allowed = false; let accessCourse = null;
    for (const x of links) {
      if (await hasCourseAccess(db, ctx.user.id, x.course_id) && !(await lockState(x.course_id, ctx.user.id)).locked.has(x.lesson_id)) { allowed = true; accessCourse = x.course_id; break; }
    }
    if (!allowed) throw new HttpError(403, 'Non hai accesso a questo materiale.');
    if (await contentGate(ctx, accessCourse)) return;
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
