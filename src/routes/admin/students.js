import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, euro, dateIt } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin, normalizeEmail, isEmail } from '../../services/auth.js';
import { grantAccess, courseProgress } from '../../services/access.js';
import { createResetToken } from '../account.js';
import { sendTemplate, baseUrl } from '../../services/email.js';
import { int, str, idParam, input, select, postButton, toCsv, pager, dateInput, parseCsv, textarea } from './common.js';


// Crea un account allieva senza password e restituisce l'id; il link di attivazione viene mostrato una sola volta.
export async function inviteStudent(ctx, db, { email, first_name, last_name, phone = '', contactId = null }) {
  email = normalizeEmail(email);
  const existing = (await db.query('SELECT id, role FROM users WHERE lower(email) = $1', [email])).rows[0];
  if (existing) {
    if (existing.role !== 'student') throw new HttpError(400, 'Questa email appartiene a un account amministratore.');
    if (contactId) await db.query('UPDATE contacts SET user_id = $1 WHERE id = $2', [existing.id, contactId]);
    ctx.flashNext('Esiste già un account con questa email: collegato al contatto.');
    return existing.id;
  }
  const id = await db.tx(async (c) => {
    const r = await c.query(`INSERT INTO users(email, role, first_name, last_name, phone) VALUES ($1,'student',$2,$3,$4) RETURNING id`, [email, first_name, last_name, phone]);
    if (contactId) await c.query('UPDATE contacts SET user_id = $1 WHERE id = $2', [r.rows[0].id, contactId]);
    else await c.query('UPDATE contacts SET user_id = $1 WHERE user_id IS NULL AND lower(email) = $2', [r.rows[0].id, email]);
    return r.rows[0].id;
  });
  const token = await createResetToken(db, id, 24 * 7);
  ctx.setCookie('mb_onetime', token, { maxAge: 300, path: `/admin/allieve/${id}` });
  const sent = (await sendTemplate(db, ctx.appConfig, ctx.settings, email, 'invite', { name: first_name, link: `${baseUrl(ctx, ctx.appConfig)}/reimposta/${token}` })).sent;
  ctx.flashNext(sent ? 'Account creato e link di attivazione inviato via email (valido 7 giorni).' : 'Account creato. Copia il link di attivazione e invialo all\'allieva (valido 7 giorni).');
  return id;
}

export function registerStudentAdminRoutes(router, { db, config }) {
  const A = requireAdmin;

  async function listRows(ctx, limitSql = '') {
    const q = str(ctx.query.q, 100).toLowerCase(); const params = []; const where = [`u.role = 'student'`];
    if (q) { params.push(`%${q}%`); where.push(`(lower(u.first_name || ' ' || u.last_name) LIKE $1 OR lower(u.email) LIKE $1 OR u.phone LIKE $1 OR EXISTS (SELECT 1 FROM user_notes n WHERE n.user_id = u.id AND lower(n.body) LIKE $1))`); }
    if (ctx.query.note === '1') where.push('EXISTS (SELECT 1 FROM user_notes n WHERE n.user_id = u.id)');
    if (int(ctx.query.corso)) { params.push(int(ctx.query.corso)); where.push(`EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = u.id AND e.course_id = $${params.length} AND e.revoked_at IS NULL)`); }
    if (ctx.query.pagamenti === '1') where.push(`EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.status IN ('pending','partial') AND NOT o.simulated)`);
    if (ctx.query.attivita === 'mai') where.push(`NOT EXISTS (SELECT 1 FROM lesson_progress lp WHERE lp.user_id = u.id)`);
    if (ctx.query.attivita === 'inattive') where.push(`EXISTS (SELECT 1 FROM lesson_progress lp WHERE lp.user_id = u.id) AND (SELECT max(last_viewed_at) FROM lesson_progress lp WHERE lp.user_id = u.id) < now() - interval '30 days'`);
    if (ctx.query.attivita === 'attive') where.push(`(SELECT max(last_viewed_at) FROM lesson_progress lp WHERE lp.user_id = u.id) >= now() - interval '30 days'`);
    if (ctx.query.scadenza === '1') where.push(`EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = u.id AND e.revoked_at IS NULL AND e.expires_at BETWEEN now() AND now() + interval '30 days')`);
    const sql = `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.created_at, u.disabled, u.password_hash IS NOT NULL AS activated,
      (SELECT string_agg(c.title, ', ' ORDER BY c.position) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = u.id AND e.revoked_at IS NULL) AS courses,
      (SELECT max(last_viewed_at) FROM lesson_progress lp WHERE lp.user_id = u.id) AS last_activity,
      (SELECT count(*) FROM lesson_progress lp WHERE lp.user_id = u.id AND lp.completed_at IS NOT NULL)::int AS done_lessons,
      (SELECT COALESCE(sum(o.agreed_price_cents - COALESCE((SELECT sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END) FROM payments p WHERE p.order_id = o.id),0)),0)
        FROM orders o WHERE o.user_id = u.id AND o.status IN ('pending','partial') AND NOT o.simulated)::int AS due
      FROM users u WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC ${limitSql}`;
    return { sql, params, where };
  }

  router.get('/admin/allieve', A, async (ctx) => {
    const { params, where } = await listRows(ctx);
    const total = (await db.query(`SELECT count(*)::int n FROM users u WHERE ${where.join(' AND ')}`, params)).rows[0].n;
    const { offset, nav } = pager(ctx, total, 50);
    const { sql } = await listRows(ctx, `LIMIT 50 OFFSET ${offset}`);
    const rows = (await db.query(sql, params)).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const qs = new URLSearchParams(ctx.query); qs.delete('p');
    ctx.html(adminLayout(ctx, { title: 'Allieve', body: html`
      <div class="btn-row"><a class="btn btn-small" href="/admin/allieve/nuova">+ Nuova allieva</a><a class="btn btn-small btn-outline" href="/admin/allieve/importa">Importa da CSV</a><a class="btn btn-small btn-outline" href="/admin/allieve/export.csv?${qs}">Esporta CSV</a></div>
      <form class="filters" method="get"><input name="q" value="${ctx.query.q || ''}" placeholder="Cerca per nome, email, telefono o note" aria-label="Cerca">
        <select name="corso" aria-label="Corso"><option value="">Tutti i corsi</option>${courses.map((c) => html`<option value="${c.id}" ${String(c.id) === ctx.query.corso ? raw('selected') : ''}>${c.title}</option>`)}</select>
        <select name="attivita" aria-label="Attività"><option value="">Qualsiasi attività</option>${[['attive', 'Attive negli ultimi 30 giorni'], ['inattive', 'Inattive da oltre 30 giorni'], ['mai', 'Mai iniziato']].map(([v, l]) => html`<option value="${v}" ${ctx.query.attivita === v ? raw('selected') : ''}>${l}</option>`)}</select>
        <label class="inline-check"><input type="checkbox" name="scadenza" value="1" ${ctx.query.scadenza === '1' ? raw('checked') : ''}> Accesso in scadenza (30 gg)</label>
        <label class="inline-check"><input type="checkbox" name="pagamenti" value="1" ${ctx.query.pagamenti === '1' ? raw('checked') : ''}> Pagamenti da saldare</label>
        <label class="inline-check"><input type="checkbox" name="note" value="1" ${ctx.query.note === '1' ? raw('checked') : ''}> Con note</label>
        <button class="btn btn-small">Filtra</button></form>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nome</th><th>Email</th><th>Corsi</th><th>Avanzamento</th><th>Da saldare</th><th>Stato</th></tr></thead><tbody>
      ${rows.map((u) => html`<tr><td><a href="/admin/allieve/${u.id}">${u.first_name} ${u.last_name}</a></td><td>${u.email}</td><td class="small">${u.courses || '—'}</td>
        <td class="small">${u.done_lessons} lezioni completate${u.last_activity ? html`<br>ultima attività ${dateIt(u.last_activity)}` : ''}</td><td>${u.due ? euro(u.due) : '—'}</td>
        <td>${u.disabled ? 'disattivato' : u.activated ? 'attivo' : 'da attivare'}</td></tr>`)}</tbody></table></div>${nav}` : html`<p class="empty">Nessuna allieva.</p>`}` }));
  });

  router.get('/admin/allieve/export.csv', A, async (ctx) => {
    const { sql, params } = await listRows(ctx);
    const rows = (await db.query(sql, params)).rows;
    ctx.send(toCsv(rows, [['first_name', 'Nome'], ['last_name', 'Cognome'], ['email', 'Email'], ['phone', 'Telefono'], ['courses', 'Corsi'], ['done_lessons', 'Lezioni completate'], ['last_activity', 'Ultima attività'], ['created_at', 'Registrata il']]),
      { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="allieve.csv"' });
  });


  // ---- Importazione allieve (es. migrazione da Stan Store): anteprima obbligatoria, poi conferma ----
  const pick = (r, ...keys) => { for (const k of keys) if (r[k]) return r[k]; return ''; };
  async function analyzeImport(text) {
    const rows = parseCsv(text).slice(0, 2000);
    const courses = (await db.query('SELECT id, slug, title FROM courses')).rows;
    const norm = (v) => String(v || '').trim().toLowerCase();
    return Promise.all(rows.map(async (r, i) => {
      const email = normalizeEmail(pick(r, 'email', 'mail', 'emailaddress'));
      const courseKey = norm(pick(r, 'corso', 'course', 'prodotto', 'product'));
      const course = courses.find((c) => norm(c.slug) === courseKey || norm(c.title) === courseKey);
      const exp = pick(r, 'scadenza', 'expires', 'expiry');
      const item = { line: i + 2, email, first_name: pick(r, 'nome', 'firstname', 'name').slice(0, 80), last_name: pick(r, 'cognome', 'lastname', 'surname').slice(0, 80),
        phone: pick(r, 'telefono', 'phone', 'cellulare').slice(0, 40), course, courseKey, expires: exp, errors: [] };
      if (!isEmail(email)) item.errors.push('email non valida');
      if (!course) item.errors.push(`corso non riconosciuto "${courseKey}"`);
      if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) item.errors.push('scadenza non nel formato AAAA-MM-GG');
      const u = isEmail(email) ? (await db.query('SELECT id, role FROM users WHERE lower(email) = $1', [email])).rows[0] : null;
      if (u && u.role !== 'student') item.errors.push('email di un amministratore');
      item.userId = u?.id || null;
      item.already = Boolean(u && course && (await db.query('SELECT 1 FROM enrollments WHERE user_id = $1 AND course_id = $2 AND revoked_at IS NULL', [u.id, course.id])).rows.length);
      return item;
    }));
  }
  const importForm = (ctx, text = '') => html`<form method="post" action="/admin/allieve/importa" enctype="multipart/form-data" class="form">${csrfField(ctx)}
    <div class="field"><label for="a-csv">File CSV</label><input id="a-csv" type="file" name="csv" accept=".csv,text/csv"></div>
    ${textarea('csv_text', 'Oppure incolla qui il contenuto CSV', text, { rows: 8 })}
    <button class="btn btn-small" name="step" value="preview">Mostra anteprima</button></form>`;
  router.get('/admin/allieve/importa', A, (ctx) => ctx.html(adminLayout(ctx, { title: 'Importa allieve', body: html`
    <p class="help">Per riconoscere le allieve che hanno già acquistato (es. da Stan Store). Nulla viene modificato finché non confermi l'anteprima. Le allieve importate ricevono l'account senza password: genera il link di attivazione dalla loro scheda${ctx.appConfig.emailEnabled ? ' oppure invialo via email al momento della conferma' : ''}.</p>
    <p class="help">Colonne (prima riga = intestazioni, separatore ; o ,): <code>email</code> (obbligatoria), <code>nome</code>, <code>cognome</code>, <code>telefono</code>, <code>corso</code> (titolo esatto o indirizzo del corso, obbligatorio), <code>scadenza</code> (AAAA-MM-GG, facoltativa).</p>
    ${importForm(ctx)}` })));
  router.post('/admin/allieve/importa', A, async (ctx) => {
    const text = ctx.files.csv ? ctx.files.csv.data.toString('utf8') : String(ctx.body.csv_text || '');
    if (text.length > 1_000_000) throw new HttpError(413, 'File troppo grande.');
    const items = await analyzeImport(text);
    const valid = items.filter((x) => !x.errors.length && !x.already);
    if (ctx.body.step === 'confirm') {
      const { romeToUtc } = await import('../../services/booking.js');
      let created = 0; let assigned = 0;
      for (const x of valid) {
        await db.tx(async (c) => {
          let uid = (await c.query('SELECT id FROM users WHERE lower(email) = $1', [x.email])).rows[0]?.id;
          if (!uid) {
            uid = (await c.query(`INSERT INTO users(email, role, first_name, last_name, phone) VALUES ($1,'student',$2,$3,$4) RETURNING id`, [x.email, x.first_name, x.last_name, x.phone])).rows[0].id;
            await c.query('UPDATE contacts SET user_id = $1 WHERE user_id IS NULL AND lower(email) = $2', [uid, x.email]);
            created++;
          }
          const [y, m, d] = x.expires ? x.expires.split('-').map(Number) : [];
          await c.query(`INSERT INTO enrollments(user_id, course_id, source, expires_at, note) VALUES ($1,$2,'migration',$3,'Importazione')`,
            [uid, x.course.id, x.expires ? romeToUtc(y, m, d, 23, 59) : null]);
          assigned++;
          x.userId = uid;
        });
        if (ctx.body.send_invites === '1' && ctx.appConfig.emailEnabled) {
          const u = (await db.query('SELECT password_hash FROM users WHERE id = $1', [x.userId])).rows[0];
          if (!u.password_hash) {
            const token = await createResetToken(db, x.userId, 24 * 7);
            await sendTemplate(db, ctx.appConfig, ctx.settings, x.email, 'invite', { name: x.first_name, link: `${baseUrl(ctx, ctx.appConfig)}/reimposta/${token}` });
          }
        }
      }
      ctx.flashNext(`Importazione completata: ${created} account creati, ${assigned} accessi assegnati.`);
      return ctx.redirect('/admin/allieve');
    }
    ctx.html(adminLayout(ctx, { title: 'Anteprima importazione', body: html`
      <p>${items.length} righe lette · <strong>${valid.length} da importare</strong> · ${items.filter((x) => x.already).length} già presenti · ${items.filter((x) => x.errors.length).length} con errori (verranno saltate).</p>
      ${items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Riga</th><th>Email</th><th>Nome</th><th>Corso</th><th>Scadenza</th><th>Esito</th></tr></thead><tbody>
      ${items.map((x) => html`<tr><td>${x.line}</td><td>${x.email}</td><td>${x.first_name} ${x.last_name}</td><td>${x.course ? x.course.title : x.courseKey}</td><td>${x.expires || 'nessuna'}</td>
        <td>${x.errors.length ? html`<span class="badge warn">${x.errors.join(', ')}</span>` : x.already ? 'accesso già presente' : x.userId ? 'account esistente: assegna corso' : 'nuovo account + corso'}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessuna riga valida trovata.</p>`}
      ${valid.length ? html`<form method="post" action="/admin/allieve/importa" class="form">${csrfField(ctx)}<textarea name="csv_text" hidden aria-hidden="true">${text}</textarea>
        ${ctx.appConfig.emailEnabled ? html`<div class="check"><input type="checkbox" id="a-inv" name="send_invites" value="1"><label for="a-inv">Invia via email il link di attivazione ai nuovi account</label></div>` : ''}
        <button class="btn" name="step" value="confirm">Conferma e importa ${valid.length} righe</button></form>` : ''}
      <h2>Ricarica un altro file</h2>${importForm(ctx, text)}` }));
  });
  router.get('/admin/allieve/nuova', A, (ctx) => ctx.html(adminLayout(ctx, { title: 'Nuova allieva', body: html`
    <p class="help">Crea l'account e ottieni un link di attivazione da inviare all'allieva (WhatsApp o email): con il link sceglierà la sua password.</p>
    <form method="post" action="/admin/allieve/nuova" class="form">${csrfField(ctx)}<div class="grid2">${input('first_name', 'Nome', '', { required: true })}${input('last_name', 'Cognome', '', { required: true })}
    ${input('email', 'Email', '', { type: 'email', required: true })}${input('phone', 'Telefono')}</div><button class="btn">Crea account</button></form>` })));
  router.post('/admin/allieve/nuova', A, async (ctx) => {
    const email = normalizeEmail(ctx.body.email);
    if (!isEmail(email) || !str(ctx.body.first_name)) { ctx.flashNext('Nome ed email valida sono obbligatori.', 'err'); return ctx.redirect('/admin/allieve/nuova'); }
    const id = await inviteStudent(ctx, db, { email, first_name: str(ctx.body.first_name, 80), last_name: str(ctx.body.last_name, 80), phone: str(ctx.body.phone, 40) });
    ctx.redirect(`/admin/allieve/${id}`);
  });

  router.get('/admin/allieve/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const u = (await db.query(`SELECT id, email, first_name, last_name, phone, disabled, created_at, password_hash IS NOT NULL AS activated FROM users WHERE id = $1 AND role = 'student'`, [id])).rows[0];
    if (!u) throw new HttpError(404, 'Allieva non trovata.');
    const enr = (await db.query(`SELECT e.*, c.title, c.is_bundle FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = $1 ORDER BY e.created_at DESC`, [id])).rows;
    const courses = (await db.query('SELECT id, title, access_days FROM courses ORDER BY position')).rows;
    const progress = [];
    for (const c of courses.filter((x) => enr.some((e) => !e.revoked_at))) { const p = await courseProgress(db, id, c.id); if (p.done || p.lastLessonId) progress.push({ title: c.title, ...p }); }
    const orders = (await db.query('SELECT o.id, o.agreed_price_cents, o.status, o.created_at, c.title FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.user_id = $1 ORDER BY o.created_at DESC', [id])).rows;
    const contact = (await db.query('SELECT id FROM contacts WHERE user_id = $1 LIMIT 1', [id])).rows[0];
    const notes = (await db.query('SELECT * FROM user_notes WHERE user_id = $1 ORDER BY created_at DESC', [id])).rows;
    const oneTime = ctx.cookies.mb_onetime;
    if (oneTime) ctx.setCookies.push(`mb_onetime=; Path=/admin/allieve/${id}; Max-Age=0; HttpOnly; SameSite=Lax`);
    ctx.html(adminLayout(ctx, { title: `${u.first_name} ${u.last_name}`, body: html`
      <p><a href="/admin/allieve">${uiIcon('arrow-left')} Tutte le allieve</a></p>
      ${oneTime && /^[\w-]{30,60}$/.test(oneTime) ? html`<div class="flash flash-ok"><strong>Link personale (mostrato una sola volta):</strong><br><input class="copy" readonly value="${baseUrl(ctx, config)}/reimposta/${oneTime}" aria-label="Link di attivazione"></div>` : ''}
      <p>${u.email} · ${u.phone || 'telefono non indicato'} · ${u.disabled ? 'account disattivato' : u.activated ? 'account attivo' : 'in attesa di attivazione'} ${contact ? html`· <a href="/admin/crm/${contact.id}">scheda CRM</a>` : ''}</p>
      <div class="btn-row">${postButton(ctx, `/admin/allieve/${id}/link`, u.activated ? 'Genera link per nuova password' : 'Genera nuovo link di attivazione')}
      ${postButton(ctx, `/admin/allieve/${id}/stato`, u.disabled ? 'Riattiva account' : 'Disattiva account', { confirm: u.disabled ? '' : 'Disattivare l\'account? L\'allieva non potrà accedere.' })}</div>
      <details class="edit-box"><summary>Modifica dati anagrafici</summary>
        <form method="post" action="/admin/allieve/${id}/dati" class="form">${csrfField(ctx)}<div class="grid2">
          ${input('first_name', 'Nome', u.first_name, { required: true })}${input('last_name', 'Cognome', u.last_name)}
          ${input('email', 'Email (è anche il nome utente)', u.email, { type: 'email', required: true })}${input('phone', 'Telefono', u.phone)}</div>
          <button class="btn btn-small">Salva dati</button></form></details>
      <h2>Note interne</h2>
      ${notes.length ? html`<ul class="timeline">${notes.map((n) => html`<li><span class="small">${dateIt(n.created_at, true)}</span><br>${n.body} ${postButton(ctx, `/admin/allieve/${id}/note/${n.id}/elimina`, 'Elimina', { confirm: 'Eliminare la nota?' })}</li>`)}</ul>` : html`<p class="small">Nessuna nota.</p>`}
      <form method="post" action="/admin/allieve/${id}/note" class="form inline-form">${csrfField(ctx)}${input('body', 'Nuova nota (visibile solo nel gestionale)', '')}<button class="btn btn-small">Aggiungi</button></form>
      <h2>Accessi ai corsi</h2>
      ${enr.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Corso</th><th>Origine</th><th>Dal</th><th>Scadenza</th><th>Stato</th><th></th></tr></thead><tbody>
      ${enr.map((e) => html`<tr><td>${e.title}${e.is_bundle ? ' (pacchetto)' : ''}</td><td>${e.source === 'purchase' ? 'acquisto' : e.source === 'migration' ? 'migrazione' : 'assegnazione'}</td>
        <td>${dateIt(e.starts_at)}</td><td>${e.expires_at ? dateIt(e.expires_at) : 'senza scadenza'}</td><td>${e.revoked_at ? 'revocato' : e.expires_at && new Date(e.expires_at) < new Date() ? 'scaduto' : 'attivo'}</td>
        <td>${e.revoked_at ? '' : html`<form method="post" action="/admin/allieve/${id}/accessi/${e.id}" class="inline">${csrfField(ctx)}
          <input type="date" name="expires" value="${dateInput(e.expires_at)}" aria-label="Nuova scadenza"><button class="btn btn-small btn-outline" name="action" value="extend">Aggiorna scadenza</button>
          <button class="btn btn-small btn-outline" name="action" value="unlimited">Senza scadenza</button>
          <button class="btn btn-small btn-danger" name="action" value="revoke">Revoca</button></form>`}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun accesso.</p>`}
      <form method="post" action="/admin/allieve/${id}/accessi" class="form inline-form">${csrfField(ctx)}
        ${select('course_id', 'Assegna corso', courses.map((c) => [c.id, c.title + (c.access_days ? ` (${c.access_days} gg)` : '')]), '')}
        ${input('days', 'Durata in giorni (vuoto = durata del corso; 0 = senza scadenza)', '', { type: 'number', attrs: 'min="0"' })}
        ${input('note', 'Nota', '')}<button class="btn btn-small">Assegna</button></form>
      ${progress.length ? html`<h2>Avanzamento</h2><ul class="list plain">${progress.map((p) => html`<li>${p.title}: ${p.done}/${p.total} lezioni (${p.percent}%) – ${p.state}</li>`)}</ul>` : ''}
      <h2>Ordini</h2>${orders.length ? html`<ul class="list plain">${orders.map((o) => html`<li><a href="/admin/vendite/${o.id}">${dateIt(o.created_at)} – ${o.title}</a> – ${euro(o.agreed_price_cents)} (${o.status})</li>`)}</ul>` : html`<p class="small">Nessun ordine.</p>`}` }));
  });

  router.post('/admin/allieve/:id/dati', A, async (ctx) => {
    const id = idParam(ctx); const email = normalizeEmail(ctx.body.email);
    if (!isEmail(email) || !str(ctx.body.first_name)) { ctx.flashNext('Nome ed email valida sono obbligatori.', 'err'); return ctx.redirect(`/admin/allieve/${id}`); }
    if ((await db.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, id])).rows.length) { ctx.flashNext('Email già usata da un altro account.', 'err'); return ctx.redirect(`/admin/allieve/${id}`); }
    await db.query(`UPDATE users SET first_name = $2, last_name = $3, email = $4, phone = $5 WHERE id = $1 AND role = 'student'`, [id, str(ctx.body.first_name, 80), str(ctx.body.last_name, 80), email, str(ctx.body.phone, 40)]);
    ctx.flashNext('Dati aggiornati.'); ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/note', A, async (ctx) => {
    const id = idParam(ctx); const body = str(ctx.body.body, 4000);
    if (body) await db.query('INSERT INTO user_notes(user_id, body) VALUES ($1,$2)', [id, body]);
    ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/note/:nid/elimina', A, async (ctx) => {
    const id = idParam(ctx);
    await db.query('DELETE FROM user_notes WHERE id = $1 AND user_id = $2', [int(ctx.params.nid), id]);
    ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/link', A, async (ctx) => {
    const id = idParam(ctx);
    const token = await createResetToken(db, id, 24 * 7);
    ctx.setCookie('mb_onetime', token, { maxAge: 300, path: `/admin/allieve/${id}` });
    ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/stato', A, async (ctx) => {
    const id = idParam(ctx);
    await db.query(`UPDATE users SET disabled = NOT disabled WHERE id = $1 AND role = 'student'`, [id]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [id]);
    ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/accessi', A, async (ctx) => {
    const id = idParam(ctx); const courseId = int(ctx.body.course_id);
    const c = (await db.query('SELECT access_days FROM courses WHERE id = $1', [courseId])).rows[0];
    if (!c) throw new HttpError(400, 'Corso non valido.');
    const days = ctx.body.days === '' || ctx.body.days === undefined ? c.access_days : int(ctx.body.days);
    await grantAccess(db, { userId: id, courseId, source: 'manual', accessDays: days, note: str(ctx.body.note, 300) });
    ctx.flashNext('Accesso assegnato.');
    ctx.redirect(`/admin/allieve/${id}`);
  });
  router.post('/admin/allieve/:id/accessi/:eid', A, async (ctx) => {
    const id = idParam(ctx); const eid = int(ctx.params.eid);
    const a = ctx.body.action;
    if (a === 'revoke') await db.query('UPDATE enrollments SET revoked_at = now() WHERE id = $1 AND user_id = $2', [eid, id]);
    else if (a === 'unlimited') await db.query('UPDATE enrollments SET expires_at = NULL WHERE id = $1 AND user_id = $2', [eid, id]);
    else if (a === 'extend' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.body.expires || '')) {
      const { romeToUtc } = await import('../../services/booking.js');
      const [y, m, d] = ctx.body.expires.split('-').map(Number);
      await db.query('UPDATE enrollments SET expires_at = $1 WHERE id = $2 AND user_id = $3', [romeToUtc(y, m, d, 23, 59), eid, id]);
    }
    ctx.flashNext('Accesso aggiornato.');
    ctx.redirect(`/admin/allieve/${id}`);
  });

  // ---- Attestati ----
  router.get('/admin/attestati', A, async (ctx) => {
    const rows = (await db.query(`SELECT ce.*, c.title, u.first_name, u.last_name FROM certificates ce JOIN courses c ON c.id = ce.course_id JOIN users u ON u.id = ce.user_id ORDER BY ce.status = 'pending' DESC, ce.created_at DESC LIMIT 300`)).rows;
    const students = (await db.query(`SELECT id, first_name, last_name, email FROM users WHERE role = 'student' ORDER BY last_name, first_name`)).rows;
    const courses = (await db.query('SELECT id, title FROM courses WHERE NOT is_bundle ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Attestati', body: html`
      <p class="help">L'attestato documenta la formazione svolta e non è presentato come certificazione ufficiale. La modalità di rilascio (manuale/automatica) si imposta in ogni corso.</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Allieva</th><th>Corso</th><th>Stato</th><th>Codice</th><th></th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td>${r.first_name} ${r.last_name}</td><td>${r.title}</td><td>${r.status === 'issued' ? `rilasciato ${dateIt(r.issued_at)}` : r.status === 'pending' ? 'da approvare' : 'revocato'}</td><td>${r.code}</td>
        <td>${r.status !== 'issued' ? postButton(ctx, `/admin/attestati/${r.id}/rilascia`, 'Rilascia', { cls: 'btn btn-small' }) : html`<a class="btn btn-small btn-outline" href="/admin/attestati/${r.id}/pdf" target="_blank">PDF</a> ${postButton(ctx, `/admin/attestati/${r.id}/revoca`, 'Revoca', { confirm: 'Revocare l\'attestato?' })}`}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun attestato.</p>`}
      <h2>Rilascia manualmente</h2><form method="post" action="/admin/attestati/nuovo" class="form inline-form">${csrfField(ctx)}
        ${select('user_id', 'Allieva', students.map((s) => [s.id, `${s.last_name} ${s.first_name} (${s.email})`]), '')}
        ${select('course_id', 'Corso', courses.map((c) => [c.id, c.title]), '')}<button class="btn btn-small">Rilascia</button></form>` }));
  });
  router.get('/admin/attestati/:id/pdf', A, async (ctx) => {
    const { buildCertificate } = await import('../../services/certificates.js');
    const r = await buildCertificate(db, ctx.settings, idParam(ctx));
    if (!r) throw new HttpError(404, 'Attestato non rilasciato.');
    ctx.send(r.pdf, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="attestato-${r.code}.pdf"` });
  });
  router.post('/admin/attestati/:id/rilascia', A, async (ctx) => {
    const r = (await db.query(`UPDATE certificates ce SET status = 'issued', issued_at = now() FROM users u, courses c
      WHERE ce.id = $1 AND u.id = ce.user_id AND c.id = ce.course_id RETURNING u.email, u.first_name, c.title`, [idParam(ctx)])).rows[0];
    if (r) await sendTemplate(db, config, ctx.settings, r.email, 'certificate', { name: r.first_name, course: r.title, site: baseUrl(ctx, config) });
    ctx.flashNext('Attestato rilasciato.'); ctx.redirect('/admin/attestati');
  });
  router.post('/admin/attestati/:id/revoca', A, async (ctx) => {
    await db.query(`UPDATE certificates SET status = 'revoked' WHERE id = $1`, [idParam(ctx)]);
    ctx.redirect('/admin/attestati');
  });
  router.post('/admin/attestati/nuovo', A, async (ctx) => {
    const { randomToken } = await import('../../http/core.js');
    const code = 'MBE-' + randomToken(6).replace(/[^A-Za-z0-9]/g, 'X').toUpperCase().slice(0, 8);
    await db.query(`INSERT INTO certificates(code, user_id, course_id, status, issued_at) VALUES ($1,$2,$3,'issued',now())
      ON CONFLICT (user_id, course_id) DO UPDATE SET status = 'issued', issued_at = now()`, [code, int(ctx.body.user_id), int(ctx.body.course_id)]);
    ctx.flashNext('Attestato rilasciato.'); ctx.redirect('/admin/attestati');
  });
}
