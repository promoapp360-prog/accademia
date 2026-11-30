import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, euro, dateIt, parseEuroToCents } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin, normalizeEmail, isEmail } from '../../services/auth.js';
import { normalizePhone, upsertContact } from '../../services/contacts.js';
import { int, str, idParam, input, textarea, select, checkbox, money, postButton, toCsv, pager, dateTimeInput } from './common.js';

const KIND = { price_request: 'Richiesta prezzo', call_booked: 'Consulenza prenotata', note: 'Nota', status: 'Cambio stato', manual: 'Inserimento manuale', order: 'Ordine', info_request: 'Richiesta informazioni' };
const ORIGINS = [['web', 'Sito / pagina promozionale'], ['manuale', 'Manuale'], ['whatsapp', 'WhatsApp'], ['telefono', 'Telefono'], ['social', 'Social'], ['altro', 'Altro']];

function romeLocalToDate(v) {
  // "YYYY-MM-DDTHH:MM" ora italiana -> Date
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(v || ''));
  if (!m) return null;
  return import('../../services/booking.js').then(({ romeToUtc }) => romeToUtc(+m[1], +m[2], +m[3], +(m[4] || 9), +(m[5] || 0)));
}
export { romeLocalToDate };

export function registerCrmRoutes(router, { db }) {
  const A = requireAdmin;

  async function listQuery(ctx) {
    const where = []; const params = [];
    const q = str(ctx.query.q, 100);
    if (q) { params.push(`%${q.toLowerCase()}%`); where.push(`(lower(c.first_name || ' ' || c.last_name) LIKE $${params.length} OR lower(c.email) LIKE $${params.length} OR c.phone_norm LIKE $${params.length} OR lower(c.city) LIKE $${params.length})`); }
    if (int(ctx.query.stato)) { params.push(int(ctx.query.stato)); where.push(`c.status_id = $${params.length}`); }
    if (int(ctx.query.corso)) { params.push(int(ctx.query.corso)); where.push(`EXISTS (SELECT 1 FROM contact_events e WHERE e.contact_id = c.id AND e.course_id = $${params.length})`); }
    if (ctx.query.ricontatto === '1') where.push('c.next_followup_at IS NOT NULL AND c.next_followup_at <= now() + interval \'1 day\'');
    if (ctx.query.marketing === '1') where.push('c.marketing_consent');
    if (ctx.query.origine) { params.push(str(ctx.query.origine, 20)); where.push(`c.origin = $${params.length}`); }
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  }

  router.get('/admin/crm', A, async (ctx) => {
    const { sql, params } = await listQuery(ctx);
    const total = (await db.query(`SELECT count(*)::int n FROM contacts c ${sql}`, params)).rows[0].n;
    const { offset, nav } = pager(ctx, total, 50);
    const rows = (await db.query(`SELECT c.*, s.label AS status_label,
        (SELECT string_agg(DISTINCT co.title, ', ') FROM contact_events e JOIN courses co ON co.id = e.course_id WHERE e.contact_id = c.id) AS courses,
        (SELECT count(*) FROM contacts d WHERE d.id <> c.id AND ((d.email <> '' AND lower(d.email) = lower(c.email)) OR (d.phone_norm <> '' AND d.phone_norm = c.phone_norm)))::int AS dup
      FROM contacts c LEFT JOIN crm_statuses s ON s.id = c.status_id ${sql} ORDER BY c.created_at DESC LIMIT 50 OFFSET ${offset}`, params)).rows;
    const statuses = (await db.query('SELECT id, label FROM crm_statuses ORDER BY position')).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const exportQs = new URLSearchParams(ctx.query); exportQs.delete('p');
    ctx.html(adminLayout(ctx, { title: 'Contatti CRM', body: html`
      <div class="btn-row"><a class="btn btn-small" href="/admin/crm/nuovo">+ Nuovo contatto</a><a class="btn btn-small btn-outline" href="/admin/crm/export.csv?${exportQs}">Esporta CSV</a></div>
      <form class="filters" method="get">
        <input name="q" value="${ctx.query.q || ''}" placeholder="Cerca nome, email, telefono, città" aria-label="Cerca">
        <select name="stato" aria-label="Stato"><option value="">Tutti gli stati</option>${statuses.map((s) => html`<option value="${s.id}" ${String(s.id) === ctx.query.stato ? raw('selected') : ''}>${s.label}</option>`)}</select>
        <select name="corso" aria-label="Corso"><option value="">Tutti i corsi</option>${courses.map((s) => html`<option value="${s.id}" ${String(s.id) === ctx.query.corso ? raw('selected') : ''}>${s.title}</option>`)}</select>
        <select name="origine" aria-label="Origine"><option value="">Tutte le origini</option>${ORIGINS.map(([v, l]) => html`<option value="${v}" ${v === ctx.query.origine ? raw('selected') : ''}>${l}</option>`)}</select>
        <label class="inline-check"><input type="checkbox" name="ricontatto" value="1" ${ctx.query.ricontatto === '1' ? raw('checked') : ''}> Da ricontattare oggi</label>
        <label class="inline-check"><input type="checkbox" name="marketing" value="1" ${ctx.query.marketing === '1' ? raw('checked') : ''}> Consenso promozionale</label>
        <button class="btn btn-small">Filtra</button></form>
      <p class="small">${total} contatti</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nome</th><th>Recapiti</th><th>Corsi</th><th>Stato</th><th>Ricontatto</th><th>Creato</th></tr></thead><tbody>
      ${rows.map((c) => html`<tr><td><a href="/admin/crm/${c.id}">${c.first_name} ${c.last_name}</a>${c.dup ? html` <span class="badge warn" title="Possibile duplicato">duplicato?</span>` : ''}</td>
        <td>${c.email}<br><span class="small">${c.phone}</span></td><td class="small">${c.courses || '—'}</td><td>${c.status_label || '—'}</td>
        <td>${c.next_followup_at ? dateIt(c.next_followup_at, true) : '—'}</td><td>${dateIt(c.created_at)}</td></tr>`)}</tbody></table></div>${nav}` : html`<p class="empty">Nessun contatto trovato.</p>`}` }));
  });

  router.get('/admin/crm/export.csv', A, async (ctx) => {
    const { sql, params } = await listQuery(ctx);
    const rows = (await db.query(`SELECT c.*, s.label AS stato FROM contacts c LEFT JOIN crm_statuses s ON s.id = c.status_id ${sql} ORDER BY c.created_at DESC`, params)).rows;
    for (const r of rows) { r.agreed = r.agreed_price_cents !== null ? (r.agreed_price_cents / 100).toFixed(2).replace('.', ',') : ''; r.mkt = r.marketing_consent ? 'sì' : 'no'; }
    const csv = toCsv(rows, [['first_name', 'Nome'], ['last_name', 'Cognome'], ['email', 'Email'], ['phone', 'Telefono'], ['city', 'Città'], ['stato', 'Stato'],
      ['origin', 'Origine'], ['first_source', 'Provenienza'], ['first_campaign', 'Campagna'], ['agreed', 'Prezzo concordato'], ['mkt', 'Consenso promozionale'],
      ['privacy_ack_at', 'Presa visione privacy'], ['next_followup_at', 'Prossimo ricontatto'], ['created_at', 'Creato']]);
    ctx.send(csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="contatti.csv"' });
  });

  function contactForm(ctx, c, statuses, action, errors = {}) {
    return html`<form method="post" action="${action}" class="form">${csrfField(ctx)}
      ${errors._ ? html`<div class="flash flash-err">${errors._}</div>` : ''}
      <div class="grid2">${input('first_name', 'Nome', c.first_name, { required: true })}${input('last_name', 'Cognome', c.last_name)}
      ${input('email', 'Email', c.email, { type: 'email' })}${input('phone', 'Telefono', c.phone)}
      ${input('city', 'Città', c.city)}${select('origin', 'Origine', ORIGINS, c.origin || 'manuale')}
      ${input('experience', 'Esperienza', c.experience)}${input('business', 'Attività', c.business)}
      ${select('status_id', 'Stato commerciale', statuses.map((s) => [s.id, s.label]), c.status_id)}
      ${money('agreed_price', 'Prezzo concordato', c.agreed_price_cents)}
      ${input('next_followup_at', 'Prossimo ricontatto', dateTimeInput(c.next_followup_at), { type: 'datetime-local' })}</div>
      ${checkbox('marketing_consent', 'Consenso a comunicazioni promozionali', c.marketing_consent)}
      <button class="btn">Salva</button></form>`;
  }

  async function readContactForm(ctx) {
    const b = ctx.body;
    const data = { first_name: str(b.first_name, 80), last_name: str(b.last_name, 80), email: normalizeEmail(b.email), phone: str(b.phone, 40),
      city: str(b.city, 80), experience: str(b.experience, 200), business: str(b.business, 200), status_id: int(b.status_id),
      origin: ORIGINS.some(([v]) => v === b.origin) ? b.origin : 'manuale', marketing: b.marketing_consent === '1',
      agreed: parseEuroToCents(b.agreed_price), followup: b.next_followup_at ? await romeLocalToDate(b.next_followup_at) : null };
    const errors = {};
    if (!data.first_name) errors._ = 'Il nome è obbligatorio.';
    if (data.email && !isEmail(data.email)) errors._ = 'Email non valida.';
    if (!data.email && !data.phone) errors._ = 'Inserisci almeno email o telefono.';
    if (Number.isNaN(data.agreed)) errors._ = 'Prezzo concordato non valido.';
    return { data, errors };
  }

  router.get('/admin/crm/nuovo', A, async (ctx) => {
    const statuses = (await db.query('SELECT id, label FROM crm_statuses ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Nuovo contatto', body: html`<p class="help">Per persone arrivate da WhatsApp, telefono o social. Se email o telefono corrispondono a un contatto esistente, i dati vengono uniti a quella scheda.</p>${contactForm(ctx, { origin: 'manuale', status_id: statuses[0]?.id }, statuses, '/admin/crm/nuovo')}` }));
  });
  router.post('/admin/crm/nuovo', A, async (ctx) => {
    const { data, errors } = await readContactForm(ctx);
    if (Object.keys(errors).length) {
      const statuses = (await db.query('SELECT id, label FROM crm_statuses ORDER BY position')).rows;
      return ctx.html(adminLayout(ctx, { title: 'Nuovo contatto', body: contactForm(ctx, { ...ctx.body }, statuses, '/admin/crm/nuovo', errors) }), 422);
    }
    const id = await db.tx(async (c) => {
      const r = await upsertContact(c, { ...data, privacy: false }, { dedupe: 'email_or_phone', source: 'inserimento manuale', origin: data.origin });
      await c.query(`UPDATE contacts SET status_id = COALESCE($2, status_id), agreed_price_cents = $3, next_followup_at = $4, marketing_consent = $5 WHERE id = $1`,
        [r.id, data.status_id, data.agreed, data.followup, data.marketing]);
      await c.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'manual',$2)`, [r.id, r.isNew ? 'Contatto inserito manualmente' : 'Dati aggiunti a contatto esistente']);
      return r.id;
    });
    ctx.flashNext('Contatto salvato.');
    ctx.redirect(`/admin/crm/${id}`);
  });

  router.get('/admin/crm/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const c = (await db.query('SELECT * FROM contacts WHERE id = $1', [id])).rows[0];
    if (!c) throw new HttpError(404, 'Contatto non trovato.');
    const statuses = (await db.query('SELECT id, label FROM crm_statuses ORDER BY position')).rows;
    const events = (await db.query(`SELECT e.*, co.title AS course_title, l.title AS landing_title FROM contact_events e LEFT JOIN courses co ON co.id = e.course_id LEFT JOIN landings l ON l.id = e.landing_id WHERE e.contact_id = $1 ORDER BY e.created_at DESC`, [id])).rows;
    const bookings = (await db.query('SELECT * FROM bookings WHERE contact_id = $1 ORDER BY starts_at DESC', [id])).rows;
    const orders = (await db.query('SELECT o.*, co.title FROM orders o JOIN courses co ON co.id = o.course_id WHERE o.contact_id = $1 ORDER BY o.created_at DESC', [id])).rows;
    const dups = (await db.query(`SELECT id, first_name, last_name, email, phone FROM contacts WHERE id <> $1 AND ((email <> '' AND lower(email) = lower($2)) OR (phone_norm <> '' AND phone_norm = $3))`, [id, c.email, c.phone_norm])).rows;
    const user = c.user_id ? (await db.query('SELECT id, email FROM users WHERE id = $1', [c.user_id])).rows[0] : null;
    ctx.html(adminLayout(ctx, { title: `${c.first_name} ${c.last_name}`, body: html`
      <p><a href="/admin/crm">${uiIcon('arrow-left')} Tutti i contatti</a></p>
      ${dups.length ? html`<div class="flash flash-err">Possibili duplicati: ${dups.map((d) => html`<a href="/admin/crm/${d.id}">${d.first_name} ${d.last_name} (${d.email || d.phone})</a> ${postButton(ctx, `/admin/crm/${id}/unisci`, 'Unisci in questa scheda', { hidden: { other: d.id }, confirm: 'Unire il contatto selezionato in questa scheda? Lo storico verrà spostato qui.' })} `)}</div>` : ''}
      <div class="cols">
        <div>${contactForm(ctx, c, statuses, `/admin/crm/${id}`)}
          <p class="small">Provenienza: ${c.first_source || '—'}${c.first_campaign ? ` · campagna ${c.first_campaign}` : ''} · Privacy: ${c.privacy_ack_at ? `presa visione il ${dateIt(c.privacy_ack_at, true)}` : 'non registrata'} · Consenso promozionale: ${c.marketing_consent ? `sì (${dateIt(c.marketing_consent_at)})` : 'no'}</p>
          <p class="small">Account allieva: ${user ? html`<a href="/admin/allieve/${user.id}">${user.email}</a>` : html`nessuno ${c.email ? postButton(ctx, `/admin/crm/${id}/crea-allieva`, 'Crea account allieva', { confirm: 'Creare un account allieva con questa email? Riceverai un link di attivazione da inviarle.' }) : ''}`}</p>
          ${postButton(ctx, `/admin/crm/${id}/elimina`, 'Elimina contatto', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare definitivamente il contatto e il suo storico? (es. su richiesta di cancellazione dati)' })}
        </div>
        <div>
          <h2>Aggiungi nota</h2><form method="post" action="/admin/crm/${id}/nota" class="form">${csrfField(ctx)}${textarea('message', 'Nota interna', '', { rows: 3 })}<button class="btn btn-small">Aggiungi</button></form>
          <h2>Ordini</h2>${orders.length ? html`<ul class="list plain">${orders.map((o) => html`<li><a href="/admin/vendite/${o.id}">${o.title}</a> – ${euro(o.agreed_price_cents)} (${o.status})</li>`)}</ul>` : html`<p class="small">Nessun ordine.</p>`}
          <p><a class="btn btn-small btn-outline" href="/admin/vendite/nuovo?contatto=${id}">+ Registra ordine</a></p>
          <h2>Consulenze</h2><p><a class="btn btn-small btn-outline" href="/admin/call/nuova?contatto=${id}">+ Fissa una consulenza</a></p>${bookings.length ? html`<ul class="list plain">${bookings.map((b) => html`<li><a href="/admin/call/${b.id}">${dateIt(b.starts_at, true)}</a> – ${({ pending: 'Da confermare', confirmed: 'Confermata', cancelled: 'Annullata', done: 'Effettuata' })[b.status] || b.status}${b.outcome ? ` – ${b.outcome}` : ''}</li>`)}</ul>` : html`<p class="small">Nessuna consulenza.</p>`}
          <h2>Storico</h2>${events.length ? html`<ul class="timeline">${events.map((e) => html`<li><span class="small">${dateIt(e.created_at, true)}</span> <strong>${KIND[e.kind] || e.kind}</strong>
            ${e.course_title ? html` · ${e.course_title}` : ''}${e.landing_title ? html` · pagina promozionale “${e.landing_title}”` : ''}${e.source_page ? html` · <span class="small">${e.source_page}</span>` : ''}${e.campaign ? html` · campagna ${e.campaign}` : ''}
            ${e.message ? html`<br>${e.message}` : ''}</li>`)}</ul>` : html`<p class="small">Nessun evento.</p>`}
        </div></div>` }));
  });

  router.post('/admin/crm/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const { data, errors } = await readContactForm(ctx);
    if (Object.keys(errors).length) { ctx.flashNext(errors._, 'err'); return ctx.redirect(`/admin/crm/${id}`); }
    const old = (await db.query('SELECT status_id, marketing_consent FROM contacts WHERE id = $1', [id])).rows[0];
    if (!old) throw new HttpError(404, 'Contatto non trovato.');
    await db.query(`UPDATE contacts SET first_name=$2, last_name=$3, email=$4, phone=$5, phone_norm=$6, city=$7, experience=$8, business=$9, status_id=$10, origin=$11,
      agreed_price_cents=$12, next_followup_at=$13, marketing_consent=$14, marketing_consent_at = CASE WHEN $14 AND NOT marketing_consent THEN now() WHEN NOT $14 THEN NULL ELSE marketing_consent_at END, updated_at=now() WHERE id=$1`,
    [id, data.first_name, data.last_name, data.email, data.phone, normalizePhone(data.phone), data.city, data.experience, data.business, data.status_id, data.origin, data.agreed, data.followup, data.marketing]);
    if (old.status_id !== data.status_id) {
      const lbl = (await db.query('SELECT label FROM crm_statuses WHERE id = $1', [data.status_id])).rows[0]?.label || '';
      await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'status',$2)`, [id, `Nuovo stato: ${lbl}`]);
    }
    ctx.flashNext('Contatto aggiornato.');
    ctx.redirect(`/admin/crm/${id}`);
  });

  router.post('/admin/crm/:id/nota', A, async (ctx) => {
    const id = idParam(ctx); const msg = str(ctx.body.message, 4000);
    if (msg) await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'note',$2)`, [id, msg]);
    ctx.redirect(`/admin/crm/${id}`);
  });

  router.post('/admin/crm/:id/unisci', A, async (ctx) => {
    const id = idParam(ctx); const other = int(ctx.body.other);
    if (!other || other === id) throw new HttpError(400, 'Contatto non valido.');
    await db.tx(async (c) => {
      for (const t of ['contact_events', 'price_unlocks', 'bookings', 'orders']) await c.query(`UPDATE ${t} SET contact_id = $1 WHERE contact_id = $2`, [id, other]);
      await c.query(`UPDATE contacts t SET user_id = COALESCE(t.user_id, o.user_id), marketing_consent = t.marketing_consent OR o.marketing_consent,
        city = COALESCE(NULLIF(t.city,''), o.city), phone = COALESCE(NULLIF(t.phone,''), o.phone), phone_norm = COALESCE(NULLIF(t.phone_norm,''), o.phone_norm),
        email = COALESCE(NULLIF(t.email,''), o.email) FROM contacts o WHERE t.id = $1 AND o.id = $2`, [id, other]);
      await c.query('DELETE FROM contacts WHERE id = $1', [other]);
      await c.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'note','Unito con un contatto duplicato')`, [id]);
    });
    ctx.flashNext('Contatti uniti.');
    ctx.redirect(`/admin/crm/${id}`);
  });

  router.post('/admin/crm/:id/elimina', A, async (ctx) => {
    const id = idParam(ctx);
    await db.query('DELETE FROM contacts WHERE id = $1', [id]);
    ctx.flashNext('Contatto eliminato.');
    ctx.redirect('/admin/crm');
  });

  router.post('/admin/crm/:id/crea-allieva', A, async (ctx) => {
    const id = idParam(ctx);
    const c = (await db.query('SELECT * FROM contacts WHERE id = $1', [id])).rows[0];
    if (!c || !isEmail(c.email)) throw new HttpError(400, 'Il contatto non ha un\'email valida.');
    const { inviteStudent } = await import('./students.js');
    const userId = await inviteStudent(ctx, db, { email: c.email, first_name: c.first_name, last_name: c.last_name, phone: c.phone, contactId: id });
    ctx.redirect(`/admin/allieve/${userId}`);
  });
  void money;
}
