import { html, raw, euro, dateIt, safeUrl } from '../views/html.js';
import { adminLayout, csrfField } from '../views/layout.js';
import { requireAdmin } from '../services/auth.js';
import { saveSetting } from '../services/settings.js';
import { registerCrmRoutes } from './admin/crm.js';
import { registerStudentAdminRoutes } from './admin/students.js';
import { registerSalesRoutes } from './admin/sales.js';
import { registerCourseRoutes } from './admin/courses.js';
import { registerLandingRoutes } from './admin/landings.js';
import { int, str, input, textarea, select, checkbox, postButton } from './admin/common.js';

export function registerAdminRoutes(router, deps) {
  const { db, config } = deps;
  const A = requireAdmin;

  router.get('/admin', A, async (ctx) => {
    const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
    const s = await one(`SELECT
      (SELECT count(*) FROM users WHERE role = 'student')::int AS students,
      (SELECT count(*) FROM contacts WHERE created_at > now() - interval '7 days')::int AS new_contacts,
      (SELECT count(*) FROM contact_events WHERE kind = 'price_request' AND created_at > now() - interval '30 days')::int AS price_requests,
      (SELECT count(*) FROM bookings WHERE status IN ('pending','confirmed') AND starts_at >= now())::int AS calls,
      (SELECT count(*) FROM bookings WHERE status = 'pending' AND starts_at >= now())::int AS calls_pending,
      (SELECT count(*) FROM contacts WHERE next_followup_at IS NOT NULL AND next_followup_at <= now() + interval '1 day')::int AS followups,
      (SELECT count(*) FROM contacts c JOIN crm_statuses st ON st.id = c.status_id WHERE st.label NOT IN ('Nuovo contatto','Vendita conclusa','Non interessato'))::int AS deals,
      (SELECT count(*) FROM courses WHERE status = 'published')::int AS published,
      (SELECT count(*) FROM orders WHERE status = 'paid')::int AS sold,
      (SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0) FROM payments WHERE recorded_at > date_trunc('month', now()))::int AS revenue_month,
      (SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0) FROM payments)::int AS revenue_total,
      (SELECT count(*) FROM certificates WHERE status = 'pending')::int AS certs_pending`);
    const landings = (await db.query(`SELECT l.id, l.title, l.views, (SELECT count(*) FROM contact_events e WHERE e.landing_id = l.id AND e.kind='price_request')::int AS req FROM landings l WHERE l.status = 'published' ORDER BY l.views DESC LIMIT 5`)).rows;
    const byCourse = (await db.query(`SELECT c.title, count(e.id)::int AS n FROM contact_events e JOIN courses c ON c.id = e.course_id WHERE e.kind = 'price_request' AND e.created_at > now() - interval '30 days' GROUP BY c.title ORDER BY n DESC`)).rows;
    const nextCalls = (await db.query(`SELECT b.id, b.starts_at, b.status, c.first_name, c.last_name FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.status IN ('pending','confirmed') AND b.starts_at >= now() ORDER BY b.starts_at LIMIT 5`)).rows;
    const followups = (await db.query(`SELECT id, first_name, last_name, next_followup_at FROM contacts WHERE next_followup_at IS NOT NULL AND next_followup_at <= now() + interval '1 day' ORDER BY next_followup_at LIMIT 8`)).rows;
    const todo = [];
    const courseGaps = (await db.query(`SELECT count(*)::int n FROM courses WHERE status = 'published' AND list_price_cents IS NULL`)).rows[0].n;
    if (courseGaps) todo.push(html`<li>${courseGaps} corsi pubblicati senza prezzo: <a href="/admin/corsi">completa i prezzi</a> (fino ad allora dopo lo sblocco si vede “prezzo in definizione”).</li>`);
    if (!ctx.settings.legal.privacy_html) todo.push(html`<li>Informativa privacy non inserita: <a href="/admin/impostazioni#legale">aggiungi il testo approvato</a>.</li>`);
    if (!ctx.settings.booking.enabled) todo.push(html`<li>Prenotazione call disattivata: <a href="/admin/call">imposta disponibilità</a>.</li>`);
    if (!ctx.settings.academy.about) todo.push(html`<li>Presentazione Academy e biografia da inserire: <a href="/admin/impostazioni">Impostazioni</a>.</li>`);
    const tile = (n, label, href) => html`<a class="tile" href="${href}"><span class="tile-n">${n}</span><span>${label}</span></a>`;
    ctx.html(adminLayout(ctx, { title: 'Dashboard', body: html`
      ${todo.length ? html`<div class="todo"><h2>Da completare</h2><ul>${todo}</ul></div>` : ''}
      <div class="tiles">
        ${tile(s.new_contacts, 'Nuovi contatti (7 gg)', '/admin/crm')}${tile(s.price_requests, 'Richieste prezzo (30 gg)', '/admin/crm')}
        ${tile(s.calls, `Call in programma${s.calls_pending ? ` (${s.calls_pending} da confermare)` : ''}`, '/admin/call')}${tile(s.followups, 'Da ricontattare', '/admin/crm?ricontatto=1')}
        ${tile(s.deals, 'Trattative aperte', '/admin/crm')}${tile(s.students, 'Allieve', '/admin/allieve')}
        ${tile(s.published, 'Corsi pubblicati', '/admin/corsi')}${tile(s.sold, 'Ordini pagati', '/admin/vendite?stato=paid')}
        ${tile(euro(s.revenue_month), 'Incassi del mese', '/admin/vendite')}${tile(euro(s.revenue_total), 'Incassi totali registrati', '/admin/vendite')}
        ${tile(s.certs_pending, 'Attestati da approvare', '/admin/attestati')}
      </div>
      <div class="cols">
        <div><h2>Prossime call</h2>${nextCalls.length ? html`<ul class="list plain">${nextCalls.map((c) => html`<li><a href="/admin/call/${c.id}">${dateIt(c.starts_at, true)}</a> – ${c.first_name} ${c.last_name}${c.status === 'pending' ? ' (da confermare)' : ''}</li>`)}</ul>` : html`<p class="small">Nessuna call in programma.</p>`}
          <h2>Da ricontattare</h2>${followups.length ? html`<ul class="list plain">${followups.map((c) => html`<li><a href="/admin/crm/${c.id}">${c.first_name} ${c.last_name}</a> – ${dateIt(c.next_followup_at, true)}</li>`)}</ul>` : html`<p class="small">Nessun ricontatto in scadenza.</p>`}</div>
        <div><h2>Richieste prezzo per corso (30 gg)</h2>${byCourse.length ? html`<ul class="list plain">${byCourse.map((r) => html`<li>${r.title}: ${r.n}</li>`)}</ul>` : html`<p class="small">Nessuna richiesta.</p>`}
          <h2>Landing</h2>${landings.length ? html`<ul class="list plain">${landings.map((l) => html`<li><a href="/admin/landing/${l.id}">${l.title}</a>: ${l.views} visite, ${l.req} richieste</li>`)}</ul>` : html`<p class="small">Nessuna landing pubblicata.</p>`}</div>
      </div>` }));
  });

  // ---- Impostazioni ----
  router.get('/admin/impostazioni', A, async (ctx) => {
    const st = ctx.settings; const a = st.academy; const pf = st.price_form; const pu = st.price_unlock;
    const statuses = (await db.query('SELECT * FROM crm_statuses ORDER BY position, id')).rows;
    const fieldMode = (k, label) => select(`pf_${k}`, label, [['off', 'Non mostrare'], ['optional', 'Facoltativo'], ['required', 'Obbligatorio']], pf[k]);
    const integ = (ok, name, vars) => html`<li><strong>${name}</strong>: ${ok ? 'credenziali presenti nei Secrets' : html`non configurato (Secrets: <code>${vars}</code>)`}</li>`;
    ctx.html(adminLayout(ctx, { title: 'Impostazioni', body: html`
      <form method="post" action="/admin/impostazioni" class="form">${csrfField(ctx)}
      <fieldset><legend>Academy e contatti</legend><div class="grid2">
        ${input('name', 'Nome', a.name)}${input('teacher_name', 'Nome docente', a.teacher_name)}
        ${input('email', 'Email pubblica', a.email, { type: 'email' })}${input('phone', 'Telefono pubblico', a.phone)}
        ${input('whatsapp', 'Numero WhatsApp (con prefisso, es. 39333...)', a.whatsapp)}${input('instagram', 'Instagram (link completo)', a.instagram, { type: 'url' })}
        ${input('facebook', 'Facebook (link completo)', a.facebook, { type: 'url' })}${input('tiktok', 'TikTok (link completo)', a.tiktok, { type: 'url' })}</div>
        ${input('tagline', 'Frase di presentazione (homepage)', a.tagline)}${input('banner', 'Banner homepage (testo breve, vuoto = nascosto)', a.banner)}
        ${textarea('about', 'Presentazione Academy', a.about, { rows: 6 })}${textarea('teacher_bio', 'Biografia ed esperienza della docente', a.teacher_bio, { rows: 6 })}
        ${input('company_info', 'Dati aziendali nel piè di pagina (es. ragione sociale, P.IVA)', a.company_info)}</fieldset>
      <fieldset id="legale"><legend>Testi legali</legend><p class="help">Inserisci solo testi approvati dalla titolare o dal suo consulente. Finché sono vuoti, le pagine mostrano “testo in fase di approvazione”.</p>
        ${textarea('privacy_html', 'Informativa privacy', st.legal.privacy_html, { rows: 8 })}${textarea('terms_html', 'Termini e condizioni di vendita', st.legal.terms_html, { rows: 8 })}${textarea('cookie_html', 'Cookie policy', st.legal.cookie_html, { rows: 6 })}</fieldset>
      <fieldset><legend>Regole sblocco prezzi</legend><div class="grid2">
        ${select('unlock_scope', 'Lo sblocco vale per', [['course', 'Solo il corso richiesto'], ['all', 'Tutti i corsi']], pu.scope)}
        ${input('unlock_days', 'Durata sblocco in giorni (0 = senza scadenza)', pu.duration_days, { type: 'number', attrs: 'min="0" max="3650"' })}
        ${select('unlock_dedupe', 'Contatti già registrati', [['email_or_phone', 'Riconosci per email o telefono e aggiorna la scheda'], ['none', 'Crea sempre una nuova scheda']], pu.dedupe)}</div>
        <p class="help">Lo sblocco è legato al browser della persona (cookie tecnico) ed è verificato dal server. Il modulo va sempre inviato: il riconoscimento serve solo a non duplicare le schede CRM.</p>
        <h3>Campi del modulo (nome, cognome, email e cellulare sono sempre obbligatori)</h3><div class="grid2">
        ${fieldMode('city', 'Città')}${fieldMode('experience', 'Esperienza beauty')}${fieldMode('business', 'Attività')}${fieldMode('message', 'Messaggio')}</div></fieldset>
      <fieldset><legend>Account allieve</legend>${checkbox('registration_open', 'Registrazione libera dal sito (se disattivata, gli account si creano su invito)', st.accounts.registration_open)}</fieldset>
      <fieldset><legend>Tracciamento (facoltativo)</legend><p class="help">Gli strumenti vengono caricati solo se configurati qui e solo dopo il consenso della visitatrice al banner cookie. Aggiorna la cookie policy prima di attivarli.</p>
        <div class="grid2">${input('meta_pixel_id', 'ID Pixel Meta', st.tracking.meta_pixel_id)}${input('google_tag_id', 'ID Google (G-... / AW-...)', st.tracking.google_tag_id)}</div></fieldset>
      <button class="btn">Salva impostazioni</button></form>
      <h2>Stati commerciali CRM</h2>
      <form method="post" action="/admin/impostazioni/stati" class="form">${csrfField(ctx)}
        ${statuses.map((s) => html`<div class="grid3"><input type="number" class="narrow-input" name="pos_${s.id}" value="${s.position}" aria-label="Ordine"><input name="label_${s.id}" value="${s.label}" aria-label="Nome stato">
          <label class="inline-check"><input type="radio" name="default" value="${s.id}" ${s.is_default ? raw('checked') : ''}> iniziale</label></div>`)}
        ${input('new_label', 'Aggiungi stato', '')}<button class="btn btn-small">Salva stati</button></form>
      <h2>Integrazioni</h2><ul class="list plain">
        ${integ(config.smtpConfigured, 'Email di servizio', 'SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM')}
        ${integ(config.stripeConfigured, 'Stripe', 'STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET')}
        ${integ(config.paypalConfigured, 'PayPal', 'PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET')}</ul>
      <p class="help">In questa versione l'invio email e i pagamenti online non sono ancora collegati: anche con i Secrets presenti restano disattivati finché l'integrazione non viene completata e approvata (vedi README).</p>` }));
  });

  router.post('/admin/impostazioni', A, async (ctx) => {
    const b = ctx.body; const u = (v) => (v ? safeUrl(v) : '');
    await saveSetting(db, 'academy', { name: str(b.name, 120) || 'Mary Beauty Expert Academy', teacher_name: str(b.teacher_name, 80), email: str(b.email, 200), phone: str(b.phone, 40),
      whatsapp: str(b.whatsapp, 20).replace(/\D/g, ''), instagram: u(b.instagram), facebook: u(b.facebook), tiktok: u(b.tiktok), tagline: str(b.tagline, 300), banner: str(b.banner, 300),
      about: str(b.about, 20000), teacher_bio: str(b.teacher_bio, 20000), company_info: str(b.company_info, 400) });
    await saveSetting(db, 'legal', { privacy_html: str(b.privacy_html, 100000), terms_html: str(b.terms_html, 100000), cookie_html: str(b.cookie_html, 50000) });
    const days = int(b.unlock_days);
    await saveSetting(db, 'price_unlock', { scope: b.unlock_scope === 'all' ? 'all' : 'course', duration_days: days === null ? 30 : Math.min(3650, days), dedupe: b.unlock_dedupe === 'none' ? 'none' : 'email_or_phone' });
    const fm = (v) => (['off', 'optional', 'required'].includes(v) ? v : 'optional');
    await saveSetting(db, 'price_form', { city: fm(b.pf_city), experience: fm(b.pf_experience), business: fm(b.pf_business), message: fm(b.pf_message) });
    await saveSetting(db, 'accounts', { registration_open: b.registration_open === '1' });
    await saveSetting(db, 'tracking', { meta_pixel_id: /^\d{5,20}$/.test(b.meta_pixel_id || '') ? b.meta_pixel_id : '', google_tag_id: /^[A-Z]{1,3}-[A-Z0-9]{4,20}$/i.test(b.google_tag_id || '') ? b.google_tag_id : '' });
    ctx.flashNext('Impostazioni salvate.'); ctx.redirect('/admin/impostazioni');
  });

  router.post('/admin/impostazioni/stati', A, async (ctx) => {
    const b = ctx.body;
    await db.tx(async (c) => {
      for (const k of Object.keys(b)) {
        const m = /^label_(\d+)$/.exec(k);
        if (m && str(b[k], 60)) await c.query('UPDATE crm_statuses SET label = $2, position = COALESCE($3, position), is_default = COALESCE(id = $4::bigint, false) WHERE id = $1', [+m[1], str(b[k], 60), int(b[`pos_${m[1]}`]), int(b.default)]);
      }
      if (str(b.new_label, 60)) await c.query('INSERT INTO crm_statuses(label, position) VALUES ($1, (SELECT COALESCE(max(position),0)+1 FROM crm_statuses))', [str(b.new_label, 60)]);
    });
    ctx.flashNext('Stati aggiornati.'); ctx.redirect('/admin/impostazioni');
  });

  router.get('/admin/email', A, async (ctx) => {
    const rows = (await db.query('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 100')).rows;
    ctx.html(adminLayout(ctx, { title: 'Email di servizio', body: html`<p class="help">Il servizio di invio email non è ancora attivo: qui trovi i messaggi che il sistema avrebbe inviato (nessuna email è partita). Contatta le persone manualmente se necessario.</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Data</th><th>Destinatario</th><th>Oggetto</th><th>Testo</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${dateIt(r.created_at, true)}</td><td>${r.to_email}</td><td>${r.subject}</td><td class="small">${r.body}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun messaggio.</p>`}` }));
  });

  registerCrmRoutes(router, deps);
  registerStudentAdminRoutes(router, deps);
  registerSalesRoutes(router, deps);
  registerCourseRoutes(router, deps);
  registerLandingRoutes(router, deps);
  void postButton;
}
