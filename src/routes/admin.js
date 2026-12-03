import { html, raw, euro, dateIt, safeUrl } from '../views/html.js';
import { adminLayout, csrfField } from '../views/layout.js';
import { requireAdmin } from '../services/auth.js';
import { saveSetting } from '../services/settings.js';
import { registerCrmRoutes } from './admin/crm.js';
import { registerStudentAdminRoutes } from './admin/students.js';
import { registerSalesRoutes } from './admin/sales.js';
import { registerCourseRoutes } from './admin/courses.js';
import { registerLandingRoutes } from './admin/landings.js';
import { registerGiftAdminRoutes } from './admin/gifts.js';
import { int, str, input, textarea, select, checkbox, postButton, saveUpload } from './admin/common.js';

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
      (SELECT count(*) FROM orders WHERE status = 'paid' AND NOT simulated)::int AS sold,
      (SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0) FROM payments WHERE provider <> 'simulazione' AND recorded_at > date_trunc('month', now()))::int AS revenue_month,
      (SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0) FROM payments WHERE provider <> 'simulazione')::int AS revenue_total,
      (SELECT count(*) FROM certificates WHERE status = 'pending')::int AS certs_pending`);
    const landings = (await db.query(`SELECT l.id, l.title, l.views, (SELECT count(*) FROM contact_events e WHERE e.landing_id = l.id AND e.kind='price_request')::int AS req FROM landings l WHERE l.status = 'published' ORDER BY l.views DESC LIMIT 5`)).rows;
    const byCourse = (await db.query(`SELECT c.title, count(e.id)::int AS n FROM contact_events e JOIN courses c ON c.id = e.course_id WHERE e.kind = 'price_request' AND e.created_at > now() - interval '30 days' GROUP BY c.title ORDER BY n DESC`)).rows;
    const nextCalls = (await db.query(`SELECT b.id, b.starts_at, b.status, c.first_name, c.last_name FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.status IN ('pending','confirmed') AND b.starts_at >= now() ORDER BY b.starts_at LIMIT 5`)).rows;
    const followups = (await db.query(`SELECT id, first_name, last_name, next_followup_at FROM contacts WHERE next_followup_at IS NOT NULL AND next_followup_at <= now() + interval '1 day' ORDER BY next_followup_at LIMIT 8`)).rows;
    const recentReq = (await db.query(`SELECT e.created_at, c.id, c.first_name, c.last_name, co.title, l.title AS landing FROM contact_events e JOIN contacts c ON c.id = e.contact_id
      LEFT JOIN courses co ON co.id = e.course_id LEFT JOIN landings l ON l.id = e.landing_id WHERE e.kind = 'price_request' ORDER BY e.created_at DESC LIMIT 6`)).rows;
    const recentContacts = (await db.query(`SELECT c.id, c.first_name, c.last_name, c.origin, c.created_at, st.label FROM contacts c LEFT JOIN crm_statuses st ON st.id = c.status_id ORDER BY c.created_at DESC LIMIT 6`)).rows;
    const pendingBank = (await db.query(`SELECT count(*)::int n FROM orders WHERE source = 'online' AND method = 'bonifico' AND status IN ('pending','partial')`)).rows[0].n;
    const todo = [];
    if (pendingBank) todo.push(html`<li>${pendingBank} ordini online in attesa di bonifico: <a href="/admin/vendite?metodo=bonifico&stato=pending">verifica gli incassi</a> (il corso si attiva quando registri il pagamento).</li>`);
    const courseGaps = (await db.query(`SELECT count(*)::int n FROM courses WHERE status = 'published' AND list_price_cents IS NULL`)).rows[0].n;
    if (courseGaps) todo.push(html`<li>${courseGaps} corsi pubblicati senza prezzo: <a href="/admin/corsi">completa i prezzi</a> (fino ad allora dopo lo sblocco si vede “prezzo in definizione”).</li>`);
    if (!ctx.settings.legal.privacy_html) todo.push(html`<li>Informativa privacy non inserita: <a href="/admin/impostazioni#legale">aggiungi il testo approvato</a>.</li>`);
    if (!ctx.settings.booking.enabled) todo.push(html`<li>Prenotazione consulenze disattivata: <a href="/admin/call">imposta disponibilità</a>.</li>`);
    if (!ctx.settings.academy.about) todo.push(html`<li>Presentazione Academy e biografia da inserire: <a href="/admin/impostazioni">Impostazioni</a>.</li>`);
    if (config.payments.simulation) todo.unshift(html`<li><strong>Simulatore di pagamento attivo</strong> (<code>PAYMENTS_SIMULATION=1</code>): usalo solo per prove. In produzione si disattiva da solo.</li>`);
    const tile = (n, label, href) => html`<a class="tile" href="${href}"><span class="tile-n">${n}</span><span>${label}</span></a>`;
    ctx.html(adminLayout(ctx, { title: 'Riepilogo', body: html`
      ${todo.length ? html`<div class="todo"><h2>Da completare</h2><ul>${todo}</ul></div>` : ''}
      <div class="tiles">
        ${tile(s.new_contacts, 'Nuovi contatti (7 gg)', '/admin/crm')}${tile(s.price_requests, 'Richieste prezzo (30 gg)', '/admin/crm')}
        ${tile(s.calls, `Consulenze in programma${s.calls_pending ? ` (${s.calls_pending} da confermare)` : ''}`, '/admin/call/calendario')}${tile(s.followups, 'Da ricontattare', '/admin/crm?ricontatto=1')}
        ${tile(s.deals, 'Trattative aperte', '/admin/crm')}${tile(s.students, 'Allieve', '/admin/allieve')}
        ${tile(s.published, 'Corsi pubblicati', '/admin/corsi')}${tile(s.sold, 'Ordini pagati', '/admin/vendite?stato=paid')}
        ${tile(euro(s.revenue_month), 'Incassi del mese', '/admin/vendite')}${tile(euro(s.revenue_total), 'Incassi totali registrati', '/admin/vendite')}
        ${tile(s.certs_pending, 'Attestati da approvare', '/admin/attestati')}
      </div>
      <div class="cols">
        <div><h2>Prossime consulenze</h2>${nextCalls.length ? html`<ul class="list plain">${nextCalls.map((c) => html`<li><a href="/admin/call/${c.id}">${dateIt(c.starts_at, true)}</a> – ${c.first_name} ${c.last_name}${c.status === 'pending' ? ' (da confermare)' : ''}</li>`)}</ul>` : html`<p class="small">Nessuna consulenza in programma.</p>`}
          <h2>Da ricontattare</h2>${followups.length ? html`<ul class="list plain">${followups.map((c) => html`<li><a href="/admin/crm/${c.id}">${c.first_name} ${c.last_name}</a> – ${dateIt(c.next_followup_at, true)}</li>`)}</ul>` : html`<p class="small">Nessun ricontatto in scadenza.</p>`}</div>
        <div><h2>Ultime richieste prezzo</h2>${recentReq.length ? html`<ul class="list plain">${recentReq.map((r) => html`<li><a href="/admin/crm/${r.id}">${r.first_name} ${r.last_name}</a> – ${r.title || '—'}${r.landing ? html` <span class="small">(pagina promozionale ${r.landing})</span>` : ''} <span class="small">${dateIt(r.created_at, true)}</span></li>`)}</ul>` : html`<p class="small">Nessuna richiesta.</p>`}
          <h2>Ultimi contatti</h2>${recentContacts.length ? html`<ul class="list plain">${recentContacts.map((r) => html`<li><a href="/admin/crm/${r.id}">${r.first_name} ${r.last_name}</a> – ${r.label || '—'} <span class="small">${r.origin} · ${dateIt(r.created_at)}</span></li>`)}</ul>` : html`<p class="small">Nessun contatto.</p>`}
          <h2>Richieste prezzo per corso (30 gg)</h2>${byCourse.length ? html`<ul class="list plain">${byCourse.map((r) => html`<li>${r.title}: ${r.n}</li>`)}</ul>` : html`<p class="small">Nessuna richiesta.</p>`}
          <h2>Pagine promozionali</h2>${landings.length ? html`<ul class="list plain">${landings.map((l) => html`<li><a href="/admin/landing/${l.id}">${l.title}</a>: ${l.views} visite, ${l.req} richieste</li>`)}</ul>` : html`<p class="small">Nessuna pagina promozionale pubblicata.</p>`}</div>
      </div>` }));
  });

  // ---- Statistiche per periodo ----
  router.get('/admin/statistiche', A, async (ctx) => {
    const { romeToUtc } = await import('../services/booking.js');
    const re = /^(\d{4})-(\d{2})-(\d{2})$/;
    const iso = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d);
    const dal = re.test(ctx.query.dal || '') ? ctx.query.dal : iso(new Date(Date.now() - 29 * 86400000));
    const al = re.test(ctx.query.al || '') ? ctx.query.al : iso(new Date());
    const [y1, m1, d1] = dal.split('-').map(Number); const [y2, m2, d2] = al.split('-').map(Number);
    const from = romeToUtc(y1, m1, d1, 0, 0); const to = new Date(romeToUtc(y2, m2, d2, 0, 0).getTime() + 86400000);
    const P = [from, to];
    const q = async (sql) => (await db.query(sql, P)).rows;
    const tot = (await q(`SELECT
      (SELECT count(*) FROM contacts WHERE created_at >= $1 AND created_at < $2)::int AS contacts,
      (SELECT count(*) FROM contact_events WHERE kind = 'price_request' AND created_at >= $1 AND created_at < $2)::int AS price_requests,
      (SELECT count(DISTINCT contact_id) FROM contact_events WHERE kind = 'price_request' AND created_at >= $1 AND created_at < $2)::int AS requesters,
      (SELECT count(*) FROM bookings WHERE created_at >= $1 AND created_at < $2)::int AS bookings,
      (SELECT count(*) FROM orders WHERE created_at >= $1 AND created_at < $2)::int AS orders,
      (SELECT count(*) FROM orders WHERE status = 'paid' AND NOT simulated AND created_at >= $1 AND created_at < $2)::int AS paid_orders,
      (SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END),0) FROM payments WHERE provider <> 'simulazione' AND recorded_at >= $1 AND recorded_at < $2)::int AS revenue,
      (SELECT count(DISTINCT e.contact_id) FROM contact_events e JOIN orders o ON o.contact_id = e.contact_id AND o.status = 'paid' AND NOT o.simulated
        WHERE e.kind = 'price_request' AND e.created_at >= $1 AND e.created_at < $2)::int AS converted`))[0];
    const byCourse = await q(`SELECT c.title,
      (SELECT count(*) FROM contact_events e WHERE e.course_id = c.id AND e.kind = 'price_request' AND e.created_at >= $1 AND e.created_at < $2)::int AS req,
      (SELECT count(*) FROM bookings b WHERE b.course_id = c.id AND b.created_at >= $1 AND b.created_at < $2)::int AS calls,
      (SELECT count(*) FROM orders o WHERE o.course_id = c.id AND o.status = 'paid' AND NOT o.simulated AND o.created_at >= $1 AND o.created_at < $2)::int AS sold,
      (SELECT COALESCE(sum(o.agreed_price_cents),0) FROM orders o WHERE o.course_id = c.id AND o.status = 'paid' AND NOT o.simulated AND o.created_at >= $1 AND o.created_at < $2)::int AS value
      FROM courses c ORDER BY c.position, c.id`);
    const byLanding = await q(`SELECT l.id, l.title, l.views, l.clicks,
      (SELECT count(*) FROM contact_events e WHERE e.landing_id = l.id AND e.kind = 'price_request' AND e.created_at >= $1 AND e.created_at < $2)::int AS req,
      (SELECT count(DISTINCT o.id) FROM orders o JOIN contact_events e ON e.contact_id = o.contact_id AND e.landing_id = l.id AND e.kind = 'price_request'
        WHERE o.status = 'paid' AND NOT o.simulated AND o.course_id = l.course_id AND o.created_at >= $1 AND o.created_at < $2)::int AS sales
      FROM landings l ORDER BY l.created_at DESC`);
    const byCampaign = await q(`SELECT campaign, count(*)::int AS n FROM contact_events WHERE campaign <> '' AND created_at >= $1 AND created_at < $2 GROUP BY campaign ORDER BY n DESC LIMIT 20`);
    const byOrigin = await q(`SELECT origin, count(*)::int AS n FROM contacts WHERE created_at >= $1 AND created_at < $2 GROUP BY origin ORDER BY n DESC`);
    const callStatus = await q(`SELECT status, count(*)::int AS n FROM bookings WHERE starts_at >= $1 AND starts_at < $2 GROUP BY status`);
    const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
    const CALL = { pending: 'Da confermare', confirmed: 'Confermate', cancelled: 'Annullate', done: 'Effettuate' };
    const table = (head, rows) => (rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>` : html`<p class="small">Nessun dato nel periodo.</p>`);
    ctx.html(adminLayout(ctx, { title: 'Statistiche', body: html`
      <form class="filters" method="get"><label class="inline-check">Dal <input type="date" name="dal" value="${dal}"></label><label class="inline-check">Al <input type="date" name="al" value="${al}"></label><button class="btn btn-small">Aggiorna</button></form>
      <div class="tiles">
        <div class="tile"><span class="tile-n">${tot.contacts}</span><span>Nuovi contatti</span></div>
        <div class="tile"><span class="tile-n">${tot.price_requests}</span><span>Richieste prezzo (${tot.requesters} persone)</span></div>
        <div class="tile"><span class="tile-n">${tot.bookings}</span><span>Consulenze prenotate</span></div>
        <div class="tile"><span class="tile-n">${tot.orders}</span><span>Ordini creati (${tot.paid_orders} pagati)</span></div>
        <div class="tile"><span class="tile-n">${euro(tot.revenue)}</span><span>Incassi netti registrati</span></div>
        <div class="tile"><span class="tile-n">${pct(tot.converted, tot.requesters)}</span><span>Conversione richiesta prezzo → ordine pagato</span></div>
      </div>
      <h2>Per corso</h2>${table(['Corso', 'Richieste prezzo', 'Consulenze', 'Ordini pagati', 'Valore ordini pagati'], byCourse.map((r) => [r.title, r.req, r.calls, r.sold, euro(r.value)]))}
      <h2>Pagine promozionali</h2>${table(['Pagina promozionale', 'Richieste nel periodo', 'Vendite nel periodo', 'Visite totali', 'Clic totali'], byLanding.map((r) => [r.title, r.req, r.sales, r.views, Object.values(r.clicks || {}).reduce((a, b) => a + b, 0)]))}
      <p class="help">Visite e clic delle pagine promozionali sono totali complessivi (non suddivisi per periodo). Meta e Google, se attivati, misurano solo chi ha dato il consenso.</p>
      <h2>Campagne (utm_campaign)</h2>${table(['Campagna', 'Richieste'], byCampaign.map((r) => [r.campaign, r.n]))}
      <h2>Origine nuovi contatti</h2>${table(['Origine', 'Contatti'], byOrigin.map((r) => [r.origin, r.n]))}
      <h2>Consulenze nel periodo</h2>${table(['Stato', 'Numero'], callStatus.map((r) => [CALL[r.status] || r.status, r.n]))}` }));
  });

  // ---- Impostazioni ----
  router.get('/admin/impostazioni', A, async (ctx) => {
    const st = ctx.settings; const a = st.academy; const pf = st.price_form; const pu = st.price_unlock;
    const statuses = (await db.query('SELECT * FROM crm_statuses ORDER BY position, id')).rows;
    const adminSessions = (await db.query(`SELECT count(*)::int n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.role = 'admin' AND s.expires_at > now()`)).rows[0].n;
    const fieldMode = (k, label) => select(`pf_${k}`, label, [['off', 'Non mostrare'], ['optional', 'Facoltativo'], ['required', 'Obbligatorio']], pf[k]);
    const integ = (ok, name, vars) => html`<li><strong>${name}</strong>: ${ok ? 'credenziali presenti nei Secrets' : html`non configurato (Secrets: <code>${vars}</code>)`}</li>`;
    ctx.html(adminLayout(ctx, { title: 'Impostazioni', body: html`
      <form method="post" action="/admin/impostazioni" class="form">${csrfField(ctx)}
      <fieldset><legend>Academy e contatti</legend><div class="grid2">
        ${input('name', 'Nome', a.name)}${input('teacher_name', 'Nome docente', a.teacher_name)}
        ${input('email', 'Email pubblica', a.email, { type: 'email' })}${input('phone', 'Telefono pubblico', a.phone)}
        ${input('whatsapp', 'Numero WhatsApp (con prefisso, es. 39333...)', a.whatsapp)}${input('instagram', 'Instagram (link completo)', a.instagram, { type: 'url' })}
        ${input('facebook', 'Facebook (link completo)', a.facebook, { type: 'url' })}${input('tiktok', 'TikTok (link completo)', a.tiktok, { type: 'url' })}</div>
        ${input('tagline', 'Frase di presentazione (pagina iniziale)', a.tagline)}${input('banner', 'Avviso nella pagina iniziale (testo breve, vuoto = nascosto)', a.banner)}
        ${textarea('about', 'Presentazione Academy', a.about, { rows: 6 })}${textarea('teacher_bio', 'Biografia ed esperienza della docente', a.teacher_bio, { rows: 6 })}
        ${textarea('training_text', 'Testo introduttivo della pagina “Formazione” (facoltativo)', a.training_text, { rows: 4 })}
        ${input('company_info', 'Dati aziendali nel piè di pagina (es. ragione sociale, P.IVA)', a.company_info)}</fieldset>
      <fieldset id="legale"><legend>Testi legali</legend><p class="help">Sono predisposte bozze da far verificare al consulente legale/privacy prima dell’uso commerciale. Puoi modificarle qui; se lasci un campo vuoto viene mostrata la bozza predefinita. Le copie delle condizioni già accettate dalle allieve non vengono riscritte.</p>
        ${textarea('privacy_html', 'Informativa sulla privacy', st.legal.privacy_html, { rows: 8 })}${textarea('terms_html', 'Condizioni di vendita', st.legal.terms_html, { rows: 8 })}${textarea('cookie_html', 'Informativa sui cookie', st.legal.cookie_html, { rows: 6 })}
        ${checkbox('withdrawal_button', 'Mostra nel piè di pagina il pulsante “Recedi dal contratto” (funzione di recesso online per i corsi venduti a distanza: verificare con il consulente)', st.legal.withdrawal_button !== false)}</fieldset>
      <fieldset><legend>Regole sblocco prezzi</legend><div class="grid2">
        ${select('unlock_scope', 'Lo sblocco vale per', [['course', 'Solo il corso richiesto'], ['all', 'Tutti i corsi']], pu.scope)}
        ${input('unlock_days', 'Durata sblocco in giorni (0 = senza scadenza)', pu.duration_days, { type: 'number', attrs: 'min="0" max="3650"' })}
        ${select('unlock_dedupe', 'Contatti già registrati', [['email_or_phone', 'Riconosci per email o telefono e aggiorna la scheda'], ['none', 'Crea sempre una nuova scheda']], pu.dedupe)}</div>
        <p class="help">Lo sblocco è legato al browser della persona (cookie tecnico) ed è verificato dal server. Il modulo va sempre inviato: il riconoscimento serve solo a non duplicare le schede CRM.</p>
        <h3>Campi del modulo (nome, cognome, email e cellulare sono sempre obbligatori)</h3><div class="grid2">
        ${fieldMode('city', 'Città')}${fieldMode('experience', 'Esperienza beauty')}${fieldMode('business', 'Attività')}${fieldMode('message', 'Messaggio')}</div></fieldset>
      <fieldset><legend>Avvisi email a Mariangela</legend><p class="help">Inviati all'email pubblica dell'Academy${config.emailEnabled ? '' : ' quando le email di servizio saranno attive'}.</p>
        ${checkbox('n_price_request', 'Nuova richiesta prezzo', st.notifications?.price_request !== false)}${checkbox('n_call', 'Nuova consulenza prenotata o annullata', st.notifications?.call !== false)}
        ${checkbox('n_info', 'Nuova richiesta di informazioni', st.notifications?.info !== false)}${checkbox('n_sale', 'Nuova vendita online', st.notifications?.sale !== false)}</fieldset>
      <fieldset><legend>Account allieve</legend>${checkbox('registration_open', 'Registrazione libera dal sito (se disattivata, gli account si creano su invito)', st.accounts.registration_open)}</fieldset>
      <fieldset><legend>Tracciamento (facoltativo)</legend><p class="help">Gli strumenti vengono caricati solo se configurati qui e solo dopo il consenso della visitatrice al banner cookie. Aggiorna l’informativa sui cookie prima di attivarli.</p>
        <div class="grid2">${input('meta_pixel_id', 'ID Pixel Meta', st.tracking.meta_pixel_id)}${input('google_tag_id', 'ID Google (G-... / AW-...)', st.tracking.google_tag_id)}</div></fieldset>
      <button class="btn">Salva impostazioni</button></form>
      <h2 id="pagamenti">Metodi di pagamento sul sito</h2>
      <form method="post" action="/admin/impostazioni/pagamenti" class="form">${csrfField(ctx)}
        <p class="help">Valgono per i corsi in modalità “Acquisto online”. Stripe e PayPal funzionano solo se configurati nei Secrets (vedi Integrazioni in fondo).</p>
        ${checkbox('pm_stripe', `Carta (Stripe)${config.payments.stripe ? '' : ' – non configurato'}`, st.payment_methods?.stripe !== false)}
        ${checkbox('pm_paypal', `PayPal${config.payments.paypal ? '' : ' – non configurato'}`, st.payment_methods?.paypal !== false)}
        ${checkbox('pm_bank', 'Bonifico bancario (il corso si attiva quando registri l\'incasso nell\'ordine)', st.payment_methods?.bank)}
        ${checkbox('pm_salon', 'Pagamento in salone (il corso resta bloccato fino alla conferma dell’incasso in Vendite)', st.payment_methods?.salon !== false)}
        <div class="grid2">${input('bank_holder', 'Intestatario del conto', st.bank?.holder)}${input('bank_iban', 'IBAN', st.bank?.iban)}
        ${input('bank_name', 'Banca (facoltativo)', st.bank?.bank_name)}${input('bank_instructions', 'Istruzioni aggiuntive (facoltativo)', st.bank?.instructions)}</div>
        <button class="btn btn-small">Salva metodi di pagamento</button></form>
      <h2>Copertina della pagina iniziale</h2>
      <form method="post" action="/admin/impostazioni/copertina" enctype="multipart/form-data" class="form">${csrfField(ctx)}
        <p class="help">${st.home?.poster_file_id ? 'È in uso una copertina caricata dal gestionale.' : 'È in uso la grafica predefinita del sito.'} Formato consigliato verticale (circa 1100×1400 px). I pulsanti “Scopri i corsi” e “Prenota una consulenza” restano sotto l'immagine.</p>
        ${st.home?.poster_file_id ? html`<img class="thumb" src="/file/${st.home.poster_file_id}" alt="Copertina attuale"> ${checkbox('remove_poster', 'Torna alla grafica predefinita', false)}` : ''}
        <div class="field"><label for="a-poster">Nuova copertina</label><input id="a-poster" type="file" name="poster" accept="image/*"></div>
        ${input('poster_alt', 'Descrizione della copertina (per accessibilità e Google)', st.home?.poster_alt)}
        <button class="btn btn-small">Salva copertina</button></form>
      <h2>Sicurezza accesso amministrativo</h2>
      <p class="help">La password del gestionale si cambia dai Secrets di Replit (ADMIN_PASSWORD) e poi con il comando di reimpostazione indicato nel README. Sessioni admin attive: <strong>${adminSessions}</strong>.</p>
      ${postButton(ctx, '/admin/impostazioni/esci-ovunque', 'Esci da tutti i dispositivi', { confirm: 'Chiudere tutte le sessioni del gestionale, compresa questa?' })}
      <h2>Foto e video dell'Academy</h2>
      <form method="post" action="/admin/impostazioni/media" enctype="multipart/form-data" class="form">${csrfField(ctx)}
        <div class="field"><label for="a-tp">Foto della docente</label>${st.academy.teacher_photo_file_id ? html`<img class="thumb" src="/file/${st.academy.teacher_photo_file_id}" alt="Foto attuale"> ${checkbox('remove_teacher_photo', 'Rimuovi e torna alla foto predefinita', false)}` : html`<img class="thumb" src="/static/img/mariangela-nevola-360.webp" alt="Foto predefinita"><span class="hint">Foto predefinita del sito. Caricane una nuova per sostituirla.</span>`}<input id="a-tp" type="file" name="teacher_photo" accept="image/*"></div>
        ${input('intro_video_url', 'Video introduttivo (YouTube o Vimeo)', st.academy.intro_video_url, { type: 'url' })}
        <h3>Galleria della pagina iniziale</h3><div class="thumbs">${(st.academy.home_gallery || []).map((g) => html`<label class="thumb-item"><img class="thumb" src="/file/${g.id}" alt=""><span><input type="checkbox" name="remove_gallery[]" value="${g.id}"> rimuovi</span></label>`)}</div>
        <div class="field"><label for="a-hg">Aggiungi foto (solo fotografie autorizzate)</label><input id="a-hg" type="file" name="gallery_new" accept="image/*"></div>
        <button class="btn btn-small">Salva foto e video</button></form>
      <h2>Modello dell'attestato</h2>
      <form method="post" action="/admin/impostazioni/attestato" class="form">${csrfField(ctx)}
        ${input('heading', 'Titolo', st.certificate?.heading)}${input('intro', 'Riga prima del nome', st.certificate?.intro)}
        ${input('middle', 'Riga prima del titolo del corso', st.certificate?.middle)}${input('footer', 'Nota a piè di pagina ({academy} = nome dell\'Academy)', st.certificate?.footer)}
        <p class="help">In fondo all'attestato resta sempre la frase “Non costituisce titolo, qualifica o certificazione ufficiale.” Evita formule che lo presentino come certificazione riconosciuta.</p>
        <button class="btn btn-small">Salva modello</button> <a class="btn btn-small btn-outline" href="/admin/impostazioni/attestato-prova.pdf" target="_blank">Anteprima PDF</a></form>
      <h2>Firma sull'attestato</h2>
      <p class="help">Facoltativa: immagine JPEG della firma su sfondo bianco. Compare sopra il nome della docente negli attestati PDF.</p>
      ${st.certificate?.signature_file_id ? html`<p><img class="thumb" src="/admin/impostazioni/firma.jpg" alt="Firma attuale"></p>${postButton(ctx, '/admin/impostazioni/firma/rimuovi', 'Rimuovi firma', { confirm: 'Rimuovere la firma dagli attestati?' })}` : html`<p class="small">Nessuna firma caricata.</p>`}
      <form method="post" action="/admin/impostazioni/firma" enctype="multipart/form-data" class="form inline-form">${csrfField(ctx)}
        <div class="field"><label for="a-sig">Immagine firma (JPEG)</label><input id="a-sig" type="file" name="signature" accept="image/jpeg" required></div><button class="btn btn-small">Carica</button></form>
      <h2>Stati commerciali CRM</h2>
      <form method="post" action="/admin/impostazioni/stati" class="form">${csrfField(ctx)}
        ${statuses.map((s) => html`<div class="grid3"><input type="number" class="narrow-input" name="pos_${s.id}" value="${s.position}" aria-label="Ordine"><input name="label_${s.id}" value="${s.label}" aria-label="Nome stato">
          <label class="inline-check"><input type="radio" name="default" value="${s.id}" ${s.is_default ? raw('checked') : ''}> iniziale</label></div>`)}
        ${input('new_label', 'Aggiungi stato', '')}<button class="btn btn-small">Salva stati</button></form>
      <h2>Integrazioni</h2><ul class="list plain">
        <li><strong>Email di servizio</strong>: ${config.emailEnabled ? 'attive (invio reale)' : config.smtpConfigured ? html`credenziali presenti ma invio spento (manca <code>EMAIL_SENDING_ENABLED=1</code>)` : html`non configurate (Secrets: <code>SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, EMAIL_SENDING_ENABLED</code>)`}</li>
        <li><strong>Stripe</strong>: ${config.payments.stripe ? `attivo${config.payments.stripe.testMode ? ' in MODALITÀ TEST (chiave sk_test_)' : ' (pagamenti reali)'}${config.payments.stripe.webhookSecret ? '' : ' – webhook non configurato: la conferma avviene al ritorno dal pagamento'}` : config.stripeConfigured ? html`chiave presente ma pagamenti spenti (manca <code>PAYMENTS_ENABLED=1</code>)` : html`non configurato (Secrets: <code>STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET</code>)`}</li>
        <li><strong>PayPal</strong>: ${config.payments.paypal ? `attivo${config.payments.paypal.testMode ? ' in SANDBOX (prova)' : ' (pagamenti reali)'}` : config.paypalConfigured ? html`credenziali presenti ma pagamenti spenti (manca <code>PAYMENTS_ENABLED=1</code>)` : html`non configurato (Secrets: <code>PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_ENV</code>)`}</li>
        <li><strong>Simulatore di pagamento</strong>: ${config.payments.simulation ? 'ATTIVO (solo prove)' : html`spento (<code>PAYMENTS_SIMULATION=1</code> per attivarlo; mai in produzione)`}</li></ul>
      <p class="help">Per vendere online un corso imposta nella sua scheda la modalità “Acquisto online”. I rimborsi si eseguono dal pannello Stripe/PayPal e si registrano qui nell'ordine.</p>` }));
  });

  router.post('/admin/impostazioni', A, async (ctx) => {
    const b = ctx.body; const u = (v) => (v ? safeUrl(v) : '');
    await saveSetting(db, 'academy', { ...ctx.settings.academy, name: str(b.name, 120) || 'Mary Beauty Expert Academy', teacher_name: str(b.teacher_name, 80), email: str(b.email, 200), phone: str(b.phone, 40),
      whatsapp: str(b.whatsapp, 20).replace(/\D/g, ''), instagram: u(b.instagram), facebook: u(b.facebook), tiktok: u(b.tiktok), tagline: str(b.tagline, 300), banner: str(b.banner, 300),
      about: str(b.about, 20000), teacher_bio: str(b.teacher_bio, 20000), training_text: str(b.training_text, 20000), company_info: str(b.company_info, 400) });
    await saveSetting(db, 'notifications', { price_request: b.n_price_request === '1', call: b.n_call === '1', info: b.n_info === '1', sale: b.n_sale === '1' });
    await saveSetting(db, 'legal', { privacy_html: str(b.privacy_html, 100000), terms_html: str(b.terms_html, 100000), cookie_html: str(b.cookie_html, 50000), withdrawal_button: b.withdrawal_button === '1' });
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

  router.post('/admin/impostazioni/pagamenti', A, async (ctx) => {
    const b = ctx.body;
    const iban = str(b.bank_iban, 40).replace(/\s/g, '').toUpperCase();
    if (b.pm_bank === '1' && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) { ctx.flashNext('Per attivare il bonifico inserisci un IBAN valido.', 'err'); return ctx.redirect('/admin/impostazioni#pagamenti'); }
    await saveSetting(db, 'payment_methods', { stripe: b.pm_stripe === '1', paypal: b.pm_paypal === '1', bank: b.pm_bank === '1', salon: b.pm_salon === '1' });
    await saveSetting(db, 'bank', { holder: str(b.bank_holder, 120), iban, bank_name: str(b.bank_name, 120), instructions: str(b.bank_instructions, 500) });
    ctx.flashNext('Metodi di pagamento salvati.'); ctx.redirect('/admin/impostazioni#pagamenti');
  });
  router.post('/admin/impostazioni/copertina', A, async (ctx) => {
    const h = { ...ctx.settings.home };
    if (ctx.body.remove_poster === '1') h.poster_file_id = null;
    if (ctx.files.poster) h.poster_file_id = await saveUpload(db, ctx.files.poster, { isPublic: true, kind: 'image', maxBytes: config.maxUploadBytes });
    h.poster_alt = str(ctx.body.poster_alt, 300);
    await saveSetting(db, 'home', h);
    ctx.flashNext('Copertina aggiornata.'); ctx.redirect('/admin/impostazioni');
  });
  router.post('/admin/impostazioni/esci-ovunque', A, async (ctx) => {
    await db.query(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')`);
    ctx.clearCookie('mb_session');
    ctx.redirect('/admin/accedi');
  });
  router.post('/admin/impostazioni/media', A, async (ctx) => {
    const a = { ...ctx.settings.academy }; const b = ctx.body; const maxBytes = config.maxUploadBytes;
    if (b.remove_teacher_photo === '1') a.teacher_photo_file_id = null;
    if (ctx.files.teacher_photo) a.teacher_photo_file_id = await saveUpload(db, ctx.files.teacher_photo, { isPublic: true, kind: 'image', maxBytes });
    a.intro_video_url = str(b.intro_video_url, 500);
    const rm = new Set((b.remove_gallery || []).map(Number));
    a.home_gallery = (a.home_gallery || []).filter((g) => !rm.has(g.id));
    if (ctx.files.gallery_new) a.home_gallery.push({ id: await saveUpload(db, ctx.files.gallery_new, { isPublic: true, kind: 'image', maxBytes }) });
    await saveSetting(db, 'academy', a);
    ctx.flashNext('Foto e video aggiornati.'); ctx.redirect('/admin/impostazioni');
  });
  router.post('/admin/impostazioni/attestato', A, async (ctx) => {
    const b = ctx.body; const d = (await import('../db/seed.js')).DEFAULT_SETTINGS.certificate;
    await saveSetting(db, 'certificate', { ...ctx.settings.certificate, heading: str(b.heading, 60) || d.heading, intro: str(b.intro, 80) || d.intro,
      middle: str(b.middle, 100) || d.middle, footer: str(b.footer, 160) || d.footer });
    ctx.flashNext('Modello attestato salvato.'); ctx.redirect('/admin/impostazioni');
  });
  router.get('/admin/impostazioni/attestato-prova.pdf', A, async (ctx) => {
    const { certificatePdf } = await import('../services/pdf.js');
    const sigId = ctx.settings.certificate?.signature_file_id;
    const sig = sigId ? (await db.query('SELECT data FROM files WHERE id = $1', [sigId])).rows[0]?.data : null;
    ctx.send(certificatePdf({ studentName: 'Nome Cognome (esempio)', courseTitle: 'Titolo del corso', dateText: dateIt(new Date()), code: 'MBE-ESEMPIO',
      academyName: ctx.settings.academy.name, teacherName: ctx.settings.academy.teacher_name || '', signatureJpeg: sig, texts: ctx.settings.certificate }),
    { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="attestato-anteprima.pdf"' });
  });
  router.post('/admin/impostazioni/firma', A, async (ctx) => {
    const f = ctx.files.signature;
    if (!f || !(f.data[0] === 0xff && f.data[1] === 0xd8)) { ctx.flashNext('Carica un\'immagine in formato JPEG.', 'err'); return ctx.redirect('/admin/impostazioni'); }
    const id = await saveUpload(db, f, { isPublic: false, kind: 'image', maxBytes: 2 * 1024 * 1024 });
    await saveSetting(db, 'certificate', { ...ctx.settings.certificate, signature_file_id: id });
    ctx.flashNext('Firma caricata.'); ctx.redirect('/admin/impostazioni');
  });
  router.post('/admin/impostazioni/firma/rimuovi', A, async (ctx) => {
    await saveSetting(db, 'certificate', { ...ctx.settings.certificate, signature_file_id: null });
    ctx.flashNext('Firma rimossa.'); ctx.redirect('/admin/impostazioni');
  });
  router.get('/admin/impostazioni/firma.jpg', A, async (ctx) => {
    const id = ctx.settings.certificate?.signature_file_id;
    const f = id ? (await db.query('SELECT data FROM files WHERE id = $1', [id])).rows[0] : null;
    if (!f) return ctx.send('Non trovato', { 'Content-Type': 'text/plain; charset=utf-8' }, 404);
    ctx.send(f.data, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' });
  });

  router.get('/admin/email', A, async (ctx) => {
    const rows = (await db.query('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 100')).rows;
    ctx.html(adminLayout(ctx, { title: 'Email di servizio', body: html`<p><a class="btn btn-small btn-outline" href="/admin/email/modelli">Anteprima dei modelli email</a></p><p class="help">${config.emailEnabled ? 'Invio email attivo. Registro degli ultimi messaggi.' : 'Invio email spento: qui trovi i messaggi che il sistema avrebbe inviato (nessuna email è partita). Contatta le persone manualmente se necessario.'} I messaggi con link personali non vengono salvati nel registro.</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Data</th><th>Destinatario</th><th>Oggetto</th><th>Stato</th><th>Testo</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${dateIt(r.created_at, true)}</td><td>${r.to_email}</td><td>${r.subject}</td><td>${({ not_sent: 'non inviata', pending: 'in invio', sent: 'inviata', failed: 'errore' })[r.status] || r.status}</td><td class="small">${r.body}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun messaggio.</p>`}` }));
  });

  registerCrmRoutes(router, deps);
  registerStudentAdminRoutes(router, deps);
  registerSalesRoutes(router, deps);
  registerCourseRoutes(router, deps);
  registerLandingRoutes(router, deps);
  registerGiftAdminRoutes(router, deps);
  void postButton;
}
