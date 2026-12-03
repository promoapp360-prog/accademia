import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, euro, dateIt, parseEuroToCents } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin } from '../../services/auth.js';
import { grantAccess } from '../../services/access.js';
import { recomputeOrder, confirmSalonPayment } from '../../services/orders.js';
import { confirmationText } from '../../services/course-contracts.js';
import { availableProviders } from '../../services/payments.js';
import { availableSlots, romeToUtc, isSlotConflict } from '../../services/booking.js';
import { saveSetting } from '../../services/settings.js';
import { sendTemplate, baseUrl } from '../../services/email.js';
import { redeemCode, discountedPrice, describeCode, DiscountError } from '../../services/discounts.js';
import { int, str, idParam, input, textarea, select, checkbox, money, postButton, dateTimeInput, toCsv } from './common.js';

export const ORDER_STATUS = { pending: 'In attesa di pagamento', partial: 'Pagato in parte', paid: 'Pagato', refunded: 'Rimborsato', cancelled: 'Annullato' };
const METHODS = [['salone', 'Pagamento in salone'], ['bonifico', 'Bonifico'], ['contanti', 'Contanti'], ['pos', 'POS / carta in sede'], ['link', 'Link di pagamento'], ['paypal', 'PayPal (registrato manualmente)'], ['stripe', 'Stripe (registrato manualmente)'], ['altro', 'Altro']];
const BOOKING_STATUS = { pending: 'Da confermare', confirmed: 'Confermata', cancelled: 'Annullata', done: 'Effettuata' };
const WEEKDAYS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

export function registerSalesRoutes(router, { db, config }) {
  const A = requireAdmin;

  router.get('/admin/vendite', A, async (ctx) => {
    const q = ctx.query; const where = []; const params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    const st = Object.keys(ORDER_STATUS).includes(q.stato) ? q.stato : null;
    if (st) add('o.status = ?', st);
    if (int(q.corso)) add('o.course_id = ?', int(q.corso));
    if (METHODS.some(([v]) => v === q.metodo) || ['simulazione'].includes(q.metodo)) add('o.method = ?', q.metodo);
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.dal || '')) { const [y, m, d] = q.dal.split('-').map(Number); add('o.created_at >= ?', romeToUtc(y, m, d, 0, 0)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.al || '')) { const [y, m, d] = q.al.split('-').map(Number); add('o.created_at < ?', new Date(romeToUtc(y, m, d, 0, 0).getTime() + 86400000)); }
    if (str(q.q, 100)) add(`(lower(COALESCE(ct.first_name,'') || ' ' || COALESCE(ct.last_name,'') || ' ' || COALESCE(ct.email,'') || ' ' || COALESCE(u.email,'')) LIKE ?)`, `%${str(q.q, 100).toLowerCase()}%`);
    if (q.simulati !== '1') where.push('NOT o.simulated');
    const rows = (await db.query(`SELECT o.*, c.title, ct.first_name, ct.last_name, u.email AS user_email,
        COALESCE((SELECT sum(CASE WHEN kind='payment' THEN amount_cents ELSE -amount_cents END) FROM payments p WHERE p.order_id = o.id),0)::int AS received
      FROM orders o JOIN courses c ON c.id = o.course_id LEFT JOIN contacts ct ON ct.id = o.contact_id LEFT JOIN users u ON u.id = o.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.created_at DESC LIMIT 500`, params)).rows;
    if (q.export === '1') {
      for (const r of rows) { r.cliente = `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.user_email; r.listino = r.list_price_cents === null ? '' : (r.list_price_cents / 100).toFixed(2); r.prezzo = (r.agreed_price_cents / 100).toFixed(2); r.incassato = (r.received / 100).toFixed(2); r.residuo = (Math.max(0, r.agreed_price_cents - r.received) / 100).toFixed(2); r.stato = ORDER_STATUS[r.status]; }
      return ctx.send(toCsv(rows, [['id', 'Ordine'], ['created_at', 'Data'], ['cliente', 'Cliente'], ['title', 'Corso'], ['listino', 'Listino'], ['prezzo', 'Prezzo concordato'], ['discount_note', 'Sconto'], ['incassato', 'Incassato'], ['residuo', 'Residuo'], ['method', 'Metodo'], ['stato', 'Stato']]),
        { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ordini.csv"' });
    }
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const tot = rows.reduce((a, o) => ({ agreed: a.agreed + (o.status === 'cancelled' ? 0 : o.agreed_price_cents), received: a.received + o.received }), { agreed: 0, received: 0 });
    const exportQs = new URLSearchParams({ ...q, export: '1' });
    const sel = (name, label, opts, val) => html`<select name="${name}" aria-label="${label}"><option value="">${label}</option>${opts.map(([v, l]) => html`<option value="${v}" ${String(v) === String(val ?? '') ? raw('selected') : ''}>${l}</option>`)}</select>`;
    ctx.html(adminLayout(ctx, { title: 'Vendite', body: html`
      <p class="help">Registro interno di ordini e incassi. Non è un sistema di fatturazione elettronica.
      ${config.payments.stripe || config.payments.paypal ? ' Pagamenti online attivi: gli ordini pagati online attivano il corso in automatico.' : ' Pagamenti online non configurati: gli incassi si registrano manualmente.'}
      ${config.payments.simulation ? html` <strong>Simulatore di pagamento attivo</strong>: gli ordini simulati sono marcati e non contano negli incassi.` : ''}</p>
      <div class="btn-row"><a class="btn btn-small" href="/admin/vendite/nuovo">+ Nuovo ordine</a><a class="btn btn-small btn-outline" href="?${exportQs}">Esporta CSV (con i filtri)</a></div>
      <form class="filters" method="get"><input name="q" value="${q.q || ''}" placeholder="Cerca cliente o email" aria-label="Cerca">
        ${sel('stato', 'Tutti gli stati', Object.entries(ORDER_STATUS), st)}${sel('corso', 'Tutti i corsi', courses.map((c) => [c.id, c.title]), q.corso)}
        ${sel('metodo', 'Tutti i metodi', [...METHODS, ...(config.payments.simulation ? [['simulazione', 'Simulazione']] : [])], q.metodo)}
        <label class="inline-check">Dal <input type="date" name="dal" value="${q.dal || ''}"></label><label class="inline-check">Al <input type="date" name="al" value="${q.al || ''}"></label>
        ${config.payments.simulation ? html`<label class="inline-check"><input type="checkbox" name="simulati" value="1" ${q.simulati === '1' ? raw('checked') : ''}> Mostra simulati</label>` : ''}
        <button class="btn btn-small">Filtra</button></form>
      <p class="small">${rows.length} ordini · concordato ${euro(tot.agreed)} · incassato ${euro(tot.received)} · residuo ${euro(Math.max(0, tot.agreed - tot.received))}</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Data</th><th>Cliente</th><th>Corso</th><th>Concordato</th><th>Incassato</th><th>Residuo</th><th>Metodo</th><th>Stato</th></tr></thead><tbody>
      ${rows.map((o) => html`<tr><td><a href="/admin/vendite/${o.id}">${o.id}</a></td><td>${dateIt(o.created_at)}</td><td>${o.first_name ? `${o.first_name} ${o.last_name}` : o.user_email || '—'}</td><td>${o.title}</td>
        <td>${euro(o.agreed_price_cents)}</td><td>${euro(o.received)}</td><td>${euro(Math.max(0, o.agreed_price_cents - o.received))}</td><td>${o.method}</td><td>${ORDER_STATUS[o.status]}${o.access_granted_at ? ' · accesso attivo' : ''}${o.simulated ? html` <span class="badge warn">SIMULATO</span>` : ''}${o.source === 'online' ? html` <span class="badge">online</span>` : ''}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun ordine con questi filtri.</p>`}` }));
  });

  router.get('/admin/vendite/nuovo', A, async (ctx) => {
    const courses = (await db.query('SELECT id, title, list_price_cents FROM courses ORDER BY position')).rows;
    const contactId = int(ctx.query.contatto);
    const contact = contactId ? (await db.query('SELECT id, first_name, last_name, agreed_price_cents FROM contacts WHERE id = $1', [contactId])).rows[0] : null;
    const contacts = contact ? [contact] : (await db.query('SELECT id, first_name, last_name, email FROM contacts ORDER BY created_at DESC LIMIT 500')).rows;
    ctx.html(adminLayout(ctx, { title: 'Nuovo ordine', body: html`<form method="post" action="/admin/vendite/nuovo" class="form">${csrfField(ctx)}
      ${select('contact_id', 'Contatto', contacts.map((c) => [c.id, `${c.first_name} ${c.last_name}${c.email ? ` (${c.email})` : ''}`]), contactId)}
      ${select('course_id', 'Corso', courses.map((c) => [c.id, `${c.title}${c.list_price_cents !== null ? ` – listino ${euro(c.list_price_cents)}` : ''}`]), '')}
      <div class="grid2">${money('agreed_price', 'Prezzo concordato', contact?.agreed_price_cents)}${input('discount_note', 'Sconto / offerta applicata', '')}
      ${input('discount_code', 'Codice sconto (facoltativo)', '', { help: 'Se lasci vuoto il prezzo concordato, viene calcolato dal listino con lo sconto.' })}${select('method', 'Metodo di pagamento', METHODS, 'bonifico')}${input('payment_link', 'Link di pagamento individuale (facoltativo)', '', { type: 'url', help: 'Link generato dal tuo account di pagamento, da inviare all\'allieva.' })}</div>
      ${textarea('notes', 'Note', '')}<button class="btn">Crea ordine</button></form>` }));
  });
  router.post('/admin/vendite/nuovo', A, async (ctx) => {
    const b = ctx.body; const courseId = int(b.course_id); const contactId = int(b.contact_id);
    const back = '/admin/vendite/nuovo' + (contactId ? `?contatto=${contactId}` : '');
    let price = parseEuroToCents(b.agreed_price);
    const codeText = str(b.discount_code, 40);
    const course = (await db.query('SELECT id, list_price_cents FROM courses WHERE id = $1', [courseId])).rows[0];
    if (!course || Number.isNaN(price) || (price === null && !codeText)) { ctx.flashNext('Seleziona il corso e indica un prezzo concordato valido (o un codice sconto da applicare al listino).', 'err'); return ctx.redirect(back); }
    const link = str(b.payment_link, 500);
    if (link && !/^https:\/\//.test(link)) { ctx.flashNext('Il link di pagamento deve iniziare con https://', 'err'); return ctx.redirect(back); }
    const contact = contactId ? (await db.query('SELECT id, user_id FROM contacts WHERE id = $1', [contactId])).rows[0] : null;
    let id;
    try {
      id = await db.tx(async (c) => {
        let codeId = null; let note = str(b.discount_note, 300);
        if (codeText) {
          const code = await redeemCode(c, codeText, courseId);
          codeId = code.id;
          if (price === null) {
            if (course.list_price_cents === null) throw new DiscountError('Il corso non ha un prezzo di listino: indica il prezzo concordato.');
            price = discountedPrice(code, course.list_price_cents);
          }
          note = [`Codice ${code.code.toUpperCase()} (${describeCode(code)})`, note].filter(Boolean).join(' – ');
        }
        const r = await c.query(`INSERT INTO orders(contact_id, user_id, course_id, list_price_cents, agreed_price_cents, discount_note, method, payment_link, notes, discount_code_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [contact?.id || null, contact?.user_id || null, courseId, course.list_price_cents, price, note,
          METHODS.some(([v]) => v === b.method) ? b.method : 'altro', link, str(b.notes, 2000), codeId]);
        if (contact) await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, message) VALUES ($1,'order',$2,$3)`, [contact.id, courseId, `Ordine #${r.rows[0].id} creato`]);
        return r.rows[0].id;
      });
    } catch (e) {
      if (e instanceof DiscountError) { ctx.flashNext(e.message, 'err'); return ctx.redirect(back); }
      throw e;
    }
    ctx.redirect(`/admin/vendite/${id}`);
  });

  // ---- Codici sconto ----
  router.get('/admin/sconti', A, async (ctx) => {
    const rows = (await db.query(`SELECT d.*, c.title FROM discount_codes d LEFT JOIN courses c ON c.id = d.course_id ORDER BY d.created_at DESC`)).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Codici sconto', body: html`
      <p class="help">I codici si applicano agli ordini registrati in “Vendite” (il pagamento online non è ancora attivo). Lo sconto si calcola sul prezzo di listino del corso.</p>
      <form method="post" action="/admin/sconti" class="form">${csrfField(ctx)}<div class="grid2">
        ${input('code', 'Codice (lettere e numeri)', '', { required: true })}${select('kind', 'Tipo', [['percent', 'Percentuale'], ['fixed', 'Importo fisso in euro']], 'percent')}
        ${input('value', 'Valore (es. 10 per 10%, oppure 50,00 €)', '', { required: true })}${select('course_id', 'Valido per', [['', 'Tutti i corsi'], ...courses.map((c) => [c.id, c.title])], '')}
        ${input('valid_from', 'Valido dal', '', { type: 'date' })}${input('valid_until', 'Valido fino al', '', { type: 'date' })}
        ${input('max_uses', 'Utilizzi massimi (vuoto = illimitati)', '', { type: 'number', attrs: 'min="1"' })}${input('note', 'Nota interna', '')}</div>
        <button class="btn btn-small">Crea codice</button></form>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Codice</th><th>Sconto</th><th>Corso</th><th>Validità</th><th>Utilizzi</th><th>Stato</th></tr></thead><tbody>
      ${rows.map((d) => html`<tr><td><strong>${d.code.toUpperCase()}</strong>${d.note ? html`<br><span class="small">${d.note}</span>` : ''}</td><td>${describeCode(d)}</td><td>${d.title || 'tutti'}</td>
        <td>${d.valid_from ? dateIt(d.valid_from) : '—'} → ${d.valid_until ? dateIt(d.valid_until) : '—'}</td><td>${d.uses}${d.max_uses ? ` / ${d.max_uses}` : ''}</td>
        <td>${d.active ? 'attivo' : 'disattivato'} ${postButton(ctx, `/admin/sconti/${d.id}/stato`, d.active ? 'Disattiva' : 'Riattiva')}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessun codice sconto.</p>`}` }));
  });
  router.post('/admin/sconti', A, async (ctx) => {
    const b = ctx.body; const code = str(b.code, 40).toUpperCase();
    const kind = b.kind === 'fixed' ? 'fixed' : 'percent';
    const value = kind === 'percent' ? int(b.value) : parseEuroToCents(b.value);
    const dateOf = (v, end) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? romeToUtc(+m[1], +m[2], +m[3], end ? 23 : 0, end ? 59 : 0) : null; };
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) { ctx.flashNext('Codice non valido: usa da 3 a 40 lettere, numeri, - o _.', 'err'); return ctx.redirect('/admin/sconti'); }
    if (!value || Number.isNaN(value) || (kind === 'percent' && value > 100)) { ctx.flashNext('Valore dello sconto non valido.', 'err'); return ctx.redirect('/admin/sconti'); }
    try {
      await db.query(`INSERT INTO discount_codes(code, kind, value, course_id, valid_from, valid_until, max_uses, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [code, kind, value, int(b.course_id), dateOf(b.valid_from, false), dateOf(b.valid_until, true), int(b.max_uses) || null, str(b.note, 200)]);
    } catch (e) {
      if (e.code === '23505') { ctx.flashNext('Esiste già un codice con questo nome.', 'err'); return ctx.redirect('/admin/sconti'); }
      throw e;
    }
    ctx.flashNext('Codice sconto creato.'); ctx.redirect('/admin/sconti');
  });
  router.post('/admin/sconti/:id/stato', A, async (ctx) => {
    await db.query('UPDATE discount_codes SET active = NOT active WHERE id = $1', [idParam(ctx)]);
    ctx.redirect('/admin/sconti');
  });

  router.get('/admin/vendite/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const o = (await db.query(`SELECT o.*, c.title, c.access_days, ct.first_name, ct.last_name, ct.email AS contact_email, u.email AS user_email
      FROM orders o JOIN courses c ON c.id = o.course_id LEFT JOIN contacts ct ON ct.id = o.contact_id LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`, [id])).rows[0];
    if (!o) throw new HttpError(404, 'Ordine non trovato.');
    const pays = (await db.query('SELECT * FROM payments WHERE order_id = $1 ORDER BY recorded_at', [id])).rows;
    const received = pays.reduce((s, p) => s + (p.kind === 'payment' ? p.amount_cents : -p.amount_cents), 0);
    ctx.html(adminLayout(ctx, { title: `Ordine #${o.id}`, body: html`<p><a href="/admin/vendite">${uiIcon('arrow-left')} Vendite</a></p>
      <dl class="dl"><dt>Corso</dt><dd>${o.title}</dd><dt>Cliente</dt><dd>${o.contact_id ? html`<a href="/admin/crm/${o.contact_id}">${o.first_name} ${o.last_name}</a>` : '—'}</dd>
      <dt>Account allieva</dt><dd>${o.user_id ? html`<a href="/admin/allieve/${o.user_id}">${o.user_email}</a>` : 'non collegato (crealo dalla scheda CRM)'}</dd>
      <dt>Listino</dt><dd>${o.list_price_cents !== null ? euro(o.list_price_cents) : '—'}</dd><dt>Concordato</dt><dd>${euro(o.agreed_price_cents)}${o.discount_note ? ` (${o.discount_note})` : ''}</dd>
      <dt>Incassato</dt><dd>${euro(received)}</dd><dt>Residuo</dt><dd>${euro(Math.max(0, o.agreed_price_cents - received))}</dd>
      <dt>Metodo</dt><dd>${o.method}</dd><dt>Stato</dt><dd>${ORDER_STATUS[o.status]}</dd>${o.payment_link ? html`<dt>Link pagamento</dt><dd><input class="copy" readonly value="${o.payment_link}"></dd>` : ''}
      <dt>Accesso</dt><dd>${o.access_granted_at ? `attivato il ${dateIt(o.access_granted_at, true)}` : 'non attivo'}</dd>
      ${o.provider ? html`<dt>Gestione pagamento</dt><dd>${o.provider === 'salone' ? 'Pagamento in salone' : o.provider}${o.simulated ? html` <span class="badge warn">SIMULATO – nessun incasso reale</span>` : ''}</dd>` : ''}</dl>
      ${o.status !== 'paid' && o.status !== 'cancelled' ? html`<h2>Link di pagamento sul sito</h2>
        ${availableProviders(config, ctx.settings).length
    ? (o.checkout_token ? html`<p><input class="copy" readonly value="${baseUrl(ctx, config)}/paga/${o.checkout_token}" aria-label="Link di pagamento"></p><p class="help">Invia questo link all’allieva: dopo l’accesso al suo account potrà scegliere come pagare il residuo. Per il pagamento in salone devi confermare qui il saldo ricevuto prima dello sblocco.</p>`
      : postButton(ctx, `/admin/vendite/${id}/link-sito`, 'Genera link di pagamento', { cls: 'btn btn-small' }))
    : html`<p class="help">Disponibile quando i pagamenti online sono configurati (vedi Impostazioni → Integrazioni).</p>`}` : ''}
      ${o.notes ? html`<p>${o.notes}</p>` : ''}
      ${(o.provider === 'salone' || o.method === 'salone') && ['pending', 'partial'].includes(o.status) && o.user_id ? html`<section class="edit-box"><h2>Conferma pagamento in salone</h2>
        <p>Conferma solo dopo aver ricevuto il saldo di <strong>${euro(Math.max(0, o.agreed_price_cents - received))}</strong>. Verranno registrati l’incasso residuo e l’accesso al corso.</p>
        ${postButton(ctx, `/admin/vendite/${id}/conferma-salone`, 'Conferma pagamento e sblocca corso', { cls: 'btn', confirm: 'Confermi di aver ricevuto tutto il saldo? Verranno registrati l’incasso e l’attivazione del corso.' })}</section>` : ''}
      <p><a href="/admin/vendite/${id}/documenti">Conferme contrattuali e avvio dei contenuti</a></p>
      ${!o.access_granted_at && o.status === 'paid' && o.user_id ? postButton(ctx, `/admin/vendite/${id}/attiva`, 'Attiva accesso al corso', { cls: 'btn', confirm: 'Attivare l\'accesso al corso per questa allieva?' }) : ''}
      ${!o.access_granted_at && o.status !== 'paid' ? html`<p class="help">L'accesso si attiva solo a pagamento confermato (stato “Pagato”). Per un'assegnazione gratuita usa la scheda dell'allieva.</p>` : ''}
      ${o.status !== 'cancelled' ? html`<details class="edit-box"><summary>Modifica ordine</summary>
        <form method="post" action="/admin/vendite/${id}/modifica" class="form">${csrfField(ctx)}<div class="grid2">
          ${money('agreed_price', 'Prezzo concordato', o.agreed_price_cents)}${input('discount_note', 'Sconto / offerta applicata', o.discount_note)}
          ${select('method', 'Metodo di pagamento', METHODS.some(([v]) => v === o.method) ? METHODS : [[o.method, o.method], ...METHODS], o.method)}${input('payment_link', 'Link di pagamento esterno (facoltativo)', o.payment_link, { type: 'url' })}</div>
          ${textarea('notes', 'Note', o.notes)}<button class="btn btn-small">Salva modifiche</button></form></details>` : ''}
      <h2>Movimenti</h2>${pays.length ? html`<ul class="list plain">${pays.map((p) => html`<li>${dateIt(p.recorded_at, true)} – ${p.kind === 'payment' ? 'Incasso' : 'Rimborso'} ${euro(p.amount_cents)} ${p.method ? `(${p.method})` : ''} ${p.note}</li>`)}</ul>` : html`<p class="small">Nessun movimento registrato.</p>`}
      <form method="post" action="/admin/vendite/${id}/movimento" class="form inline-form">${csrfField(ctx)}
        ${select('kind', 'Tipo', [['payment', 'Incasso ricevuto'], ['refund', 'Rimborso effettuato']], 'payment')}${money('amount', 'Importo *', null, ' ')}
        ${select('method', 'Metodo', METHODS, o.method)}${input('note', 'Nota', '')}<button class="btn btn-small">Registra</button></form>
      ${o.status !== 'cancelled' ? postButton(ctx, `/admin/vendite/${id}/annulla`, 'Annulla ordine', { cls: 'btn btn-small btn-danger', confirm: 'Annullare l\'ordine? Gli accessi già attivati non vengono revocati automaticamente.' }) : ''}` }));
  });

  router.post('/admin/vendite/:id/conferma-salone', A, async (ctx) => {
    const id = idParam(ctx);
    const result = await confirmSalonPayment(db, id, ctx.user.id);
    if (!result.duplicate && result.status === 'paid') {
      const o = (await db.query('SELECT o.agreed_price_cents, c.title, u.email, u.first_name FROM orders o JOIN courses c ON c.id = o.course_id JOIN users u ON u.id = o.user_id WHERE o.id = $1', [id])).rows[0];
      await sendTemplate(db, config, ctx.settings, o.email, 'purchase', { name: o.first_name, course: o.title,
        amount: euro(o.agreed_price_cents), simulated: false, method: 'Pagamento in salone', site: baseUrl(ctx, config) });
    }
    ctx.flashNext(result.duplicate ? 'Saldo già confermato: nessun nuovo incasso registrato.' : 'Pagamento in salone confermato: saldo registrato e corso sbloccato.');
    ctx.redirect(`/admin/vendite/${id}`);
  });
  router.get('/admin/vendite/:id/documenti', A, async (ctx) => {
    const id = idParam(ctx);
    if (!(await db.query('SELECT id FROM orders WHERE id = $1', [id])).rows[0]) throw new HttpError(404, 'Ordine non trovato.');
    const contract = (await db.query('SELECT snapshot, accepted_at FROM order_documents WHERE order_id = $1', [id])).rows[0];
    const consent = (await db.query('SELECT * FROM digital_access_consents WHERE order_id = $1', [id])).rows[0];
    ctx.html(adminLayout(ctx, { title: `Conferme ordine ${id}`, body: html`<p><a href="/admin/vendite/${id}">Torna all’ordine</a></p>
      <h1>Conferme e avvio dei contenuti</h1>
      <p>${contract ? `Condizioni accettate il ${dateIt(contract.accepted_at, true)}.` : 'Nessuna copia delle condizioni registrata: ordine precedente o inserito manualmente.'}</p>
      <p>${consent ? `Consenso espresso registrato il ${dateIt(consent.accepted_at, true)}. Conferma fornita per il download.` : 'Nessun consenso all’avvio anticipato registrato. Non presumere una rinuncia al recesso.'}</p>
      <p>${consent?.started_at ? `Avvio dei contenuti richiesto il ${dateIt(consent.started_at, true)} (${consent.first_resource}). Non certifica la visione integrale di un video.` : 'Nessun avvio anticipato registrato.'}</p>
      ${contract ? html`<details><summary>Copia delle condizioni accettate</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${confirmationText(contract.snapshot)}</pre></details>` : ''}
      ${consent ? html`<details><summary>Dichiarazioni e conferma fornita</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${confirmationText(consent.snapshot)}\nSHA-256: ${consent.snapshot_hash}</pre></details>` : ''}` }));
  });
  router.post('/admin/vendite/:id/link-sito', A, async (ctx) => {
    const id = idParam(ctx);
    const { randomToken } = await import('../../http/core.js');
    await db.query(`UPDATE orders SET checkout_token = COALESCE(checkout_token, $2) WHERE id = $1 AND status NOT IN ('paid','cancelled')`, [id, randomToken(32)]);
    ctx.flashNext('Link di pagamento generato.'); ctx.redirect(`/admin/vendite/${id}`);
  });
  router.post('/admin/vendite/:id/modifica', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const price = parseEuroToCents(b.agreed_price);
    if (price === null || Number.isNaN(price)) { ctx.flashNext('Prezzo concordato non valido.', 'err'); return ctx.redirect(`/admin/vendite/${id}`); }
    const link = str(b.payment_link, 500);
    if (link && !/^https:\/\//.test(link)) { ctx.flashNext('Il link di pagamento deve iniziare con https://', 'err'); return ctx.redirect(`/admin/vendite/${id}`); }
    const r = await db.query(`UPDATE orders SET agreed_price_cents = $2, discount_note = $3, method = $4, payment_link = $5, notes = $6, updated_at = now() WHERE id = $1 AND status <> 'cancelled'`,
      [id, price, str(b.discount_note, 300), str(b.method, 40) || 'altro', link, str(b.notes, 2000)]);
    if (!r.rowCount) throw new HttpError(404, 'Ordine non trovato o annullato.');
    await recomputeOrder(db, id);
    const o = (await db.query('SELECT contact_id FROM orders WHERE id = $1', [id])).rows[0];
    if (o.contact_id) await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'order',$2)`, [o.contact_id, `Ordine #${id} modificato (prezzo concordato ${euro(price)})`]);
    ctx.flashNext('Ordine aggiornato.'); ctx.redirect(`/admin/vendite/${id}`);
  });
  router.post('/admin/vendite/:id/movimento', A, async (ctx) => {
    const id = idParam(ctx); const amount = parseEuroToCents(ctx.body.amount);
    if (!amount || Number.isNaN(amount)) { ctx.flashNext('Importo non valido.', 'err'); return ctx.redirect(`/admin/vendite/${id}`); }
    await db.query('INSERT INTO payments(order_id, kind, amount_cents, method, note) VALUES ($1,$2,$3,$4,$5)',
      [id, ctx.body.kind === 'refund' ? 'refund' : 'payment', amount, str(ctx.body.method, 40), str(ctx.body.note, 300)]);
    const status = await recomputeOrder(db, id);
    let msg = 'Movimento registrato.';
    const o = (await db.query('SELECT o.*, c.title, c.access_days, u.email, u.first_name FROM orders o JOIN courses c ON c.id = o.course_id LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1', [id])).rows[0];
    // ordini nati online (es. bonifico): l'allieva si aspetta l'attivazione automatica a pagamento ricevuto
    if (status === 'paid' && o.source === 'online' && o.user_id && !o.access_granted_at) {
      await db.tx(async (c) => {
        await grantAccess(c, { userId: o.user_id, courseId: o.course_id, source: 'purchase', orderId: id, accessDays: o.access_days });
        await c.query('UPDATE orders SET access_granted_at = now() WHERE id = $1', [id]);
      });
      await sendTemplate(db, config, ctx.settings, o.email, 'purchase', { name: o.first_name, course: o.title, amount: euro(o.agreed_price_cents), simulated: false, method: o.method || '', site: baseUrl(ctx, config) });
      msg = 'Pagamento registrato: ordine saldato e corso attivato per l\'allieva.';
    }
    ctx.flashNext(msg);
    ctx.redirect(`/admin/vendite/${id}`);
  });
  router.post('/admin/vendite/:id/attiva', A, async (ctx) => {
    const id = idParam(ctx);
    await db.tx(async (c) => {
      const o = (await c.query('SELECT o.*, co.access_days FROM orders o JOIN courses co ON co.id = o.course_id WHERE o.id = $1 FOR UPDATE OF o', [id])).rows[0];
      if (!o || o.status !== 'paid' || !o.user_id || o.access_granted_at) throw new HttpError(400, 'L\'accesso si può attivare solo per ordini pagati e collegati a un account allieva.');
      await grantAccess(c, { userId: o.user_id, courseId: o.course_id, source: 'purchase', orderId: o.id, accessDays: o.access_days });
      await c.query('UPDATE orders SET access_granted_at = now() WHERE id = $1', [id]);
    });
    ctx.flashNext('Accesso attivato.');
    ctx.redirect(`/admin/vendite/${id}`);
  });
  router.post('/admin/vendite/:id/annulla', A, async (ctx) => {
    const id = idParam(ctx);
    await db.query(`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
    ctx.redirect(`/admin/vendite/${id}`);
  });

  // ---- Call ----
  // Calendario settimanale delle call: Mariangela apre e chiude orari, giornate e prenotazioni online
  router.get('/admin/call/calendario', A, async (ctx) => {
    const { romeParts, daySchedule } = await import('../../services/booking.js');
    const b = ctx.settings.booking;
    const base = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.da || '') ? ctx.query.da : romeParts(new Date()).iso;
    const [y, m, d] = base.split('-').map(Number);
    const ref = romeToUtc(y, m, d, 12, 0);
    const wd = romeParts(ref).weekday; const shift = wd === 0 ? 6 : wd - 1;
    const monday = new Date(ref.getTime() - shift * 86400000);
    const days = Array.from({ length: 7 }, (_, i) => romeParts(new Date(monday.getTime() + i * 86400000)));
    const from = romeToUtc(days[0].y, days[0].m, days[0].d, 0, 0); const to = romeToUtc(days[6].y, days[6].m, days[6].d, 23, 59);
    const bookings = (await db.query(`SELECT b.*, c.first_name, c.last_name, c.phone FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.starts_at >= $1 AND b.starts_at <= $2 ORDER BY b.starts_at`, [from, to])).rows;
    const schedules = await Promise.all(days.map((p) => daySchedule(db, b, p.iso)));
    const today = romeParts(new Date()).iso;
    const t = (dt) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(dt));
    const dayLabel = (p) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' }).format(romeToUtc(p.y, p.m, p.d, 12, 0));
    const isoShift = (n) => romeParts(new Date(monday.getTime() + n * 86400000)).iso;
    const back = { back: base };
    const minutes = Number(b.slot_minutes) || 30;
    const rulesCount = (await db.query('SELECT count(*)::int n FROM availability_rules')).rows[0].n;
    ctx.html(adminLayout(ctx, { title: 'Calendario consulenze', body: html`
      <div class="call-status ${b.enabled ? 'is-open' : 'is-closed'}">
        <p><strong>${b.enabled ? 'Prenotazioni online aperte' : 'Prenotazioni online chiuse'}</strong> ${b.enabled ? `Le persone vedono gli orari liberi e prenotano da sole (consulenze da ${minutes} minuti).` : 'Il pulsante “Prenota una consulenza” mostra il modulo “Ti richiamiamo noi”.'}</p>
        ${postButton(ctx, '/admin/call/apertura', b.enabled ? 'Chiudi le prenotazioni' : 'Apri le prenotazioni', { cls: b.enabled ? 'btn btn-small btn-outline' : 'btn btn-small', hidden: back })}
      </div>
      ${!rulesCount ? html`<p class="flash flash-err">Non hai ancora orari settimanali. Aggiungili da <a href="/admin/call#orari">Orari e impostazioni</a> oppure apri orari per singole giornate qui sotto.</p>` : ''}
      <div class="btn-row"><a class="btn btn-small btn-outline" href="?da=${isoShift(-7)}">${uiIcon('chevron-left')} Settimana precedente</a><a class="btn btn-small btn-outline" href="?">Questa settimana</a><a class="btn btn-small btn-outline" href="?da=${isoShift(7)}">Settimana successiva ${uiIcon('chevron-right')}</a>
        <a class="btn btn-small" href="/admin/call/nuova">Fissa una consulenza</a><a class="btn btn-small btn-outline" href="/admin/call">Elenco, orari e impostazioni</a></div>
      <div class="admin-week">${days.map((p, i) => {
    const sc = schedules[i];
    const inSlots = new Set(sc.slots.filter((x) => x.bookingId).map((x) => x.bookingId));
    const extraBookings = bookings.filter((r) => !inSlots.has(r.id) && romeParts(new Date(r.starts_at)).iso === p.iso);
    const bookingOf = (id) => bookings.find((r) => r.id === id);
    const isPast = p.iso < today;
    return html`<section class="aw-day ${p.iso === today ? 'is-today' : ''} ${isPast ? 'is-past' : ''}">
      <header><h2>${dayLabel(p)}</h2>${sc.closed ? html`<span class="badge warn">Giornata chiusa</span>` : ''}</header>
      <ul class="aw-slots">
        ${sc.slots.map((x) => {
    if (x.state === 'booked') {
      const r = bookingOf(x.bookingId);
      return html`<li class="aw-slot is-booked ${r ? r.status : ''}"><a href="/admin/call/${x.bookingId}"><span class="aw-time">${t(x.start)}</span> ${r?.first_name ? `${r.first_name} ${r.last_name}` : 'Prenotata'}</a>
          ${r && r.status === 'pending' ? postButton(ctx, `/admin/call/${x.bookingId}/stato`, 'Conferma', { cls: 'btn btn-small', hidden: { status: 'confirmed', ...back } }) : ''}</li>`;
    }
    if (x.state === 'blocked') return html`<li class="aw-slot is-blocked"><span class="aw-time">${t(x.start)}</span> Chiuso ${postButton(ctx, `/admin/call/sblocca/${x.blockId}`, 'Riapri', { hidden: back })}</li>`;
    if (x.state === 'past') return '';
    return html`<li class="aw-slot is-free"><span class="aw-time">${t(x.start)}</span> Libero ${postButton(ctx, '/admin/call/blocca', 'Chiudi', { hidden: { start: x.start.toISOString(), end: x.end.toISOString(), ...back } })}</li>`;
  })}
        ${extraBookings.map((r) => html`<li class="aw-slot is-booked ${r.status}"><a href="/admin/call/${r.id}"><span class="aw-time">${t(r.starts_at)}</span> ${r.first_name ? `${r.first_name} ${r.last_name}` : 'Consulenza'}</a></li>`)}
        ${!sc.slots.some((x) => x.state !== 'past') && !extraBookings.length ? html`<li class="aw-empty">${isPast || sc.slots.length ? 'Nessun orario ancora disponibile' : 'Nessun orario'}</li>` : ''}
      </ul>
      ${isPast ? '' : html`<div class="aw-actions">
        ${postButton(ctx, '/admin/call/giorno', sc.closed ? 'Riapri giornata' : 'Chiudi giornata', { hidden: { day: p.iso, action: sc.closed ? 'riapri' : 'chiudi', ...back }, confirm: sc.closed ? '' : 'Chiudere la giornata? Le consulenze già prenotate restano valide.' })}
        <details><summary>Aggiungi orari</summary><form method="post" action="/admin/call/extra" class="aw-extra">${csrfField(ctx)}
          <input type="hidden" name="day" value="${p.iso}"><input type="hidden" name="back" value="${base}">
          <label>Dalle <input type="time" name="start_time" required></label><label>Alle <input type="time" name="end_time" required></label><button class="btn btn-small">Apri</button></form>
          ${sc.extras.map((e) => html`<p class="small">Straordinario ${e.start_time}–${e.end_time} ${postButton(ctx, `/admin/call/extra/${e.id}/elimina`, 'Rimuovi', { hidden: back })}</p>`)}</details>
      </div>`}</section>`;
  })}</div>
      <p class="help">Libero: prenotabile online. Chiuso: non visibile alle persone. Le consulenze già prenotate non vengono mai cancellate chiudendo un orario o una giornata.</p>` }));
  });
  const backTo = (ctx) => `/admin/call/calendario${/^\d{4}-\d{2}-\d{2}$/.test(ctx.body.back || '') ? `?da=${ctx.body.back}` : ''}`;
  router.post('/admin/call/apertura', A, async (ctx) => {
    await saveSetting(db, 'booking', { ...ctx.settings.booking, enabled: !ctx.settings.booking.enabled });
    ctx.flashNext(ctx.settings.booking.enabled ? 'Prenotazioni online chiuse.' : 'Prenotazioni online aperte.'); ctx.redirect(backTo(ctx));
  });
  router.post('/admin/call/blocca', A, async (ctx) => {
    const st = new Date(ctx.body.start); const en = new Date(ctx.body.end);
    if (Number.isNaN(st.getTime()) || Number.isNaN(en.getTime()) || en <= st) throw new HttpError(400, 'Orario non valido.');
    await db.query('INSERT INTO slot_blocks(starts_at, ends_at) VALUES ($1,$2)', [st, en]);
    ctx.redirect(backTo(ctx));
  });
  router.post('/admin/call/sblocca/:id', A, async (ctx) => { await db.query('DELETE FROM slot_blocks WHERE id = $1', [idParam(ctx)]); ctx.redirect(backTo(ctx)); });
  router.post('/admin/call/giorno', A, async (ctx) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ctx.body.day || '')) throw new HttpError(400, 'Giorno non valido.');
    if (ctx.body.action === 'riapri') {
      await db.query('DELETE FROM blackout_days WHERE day = $1', [ctx.body.day]);
      const [y, m, d] = ctx.body.day.split('-').map(Number);
      await db.query('DELETE FROM slot_blocks WHERE starts_at >= $1 AND starts_at < $2', [romeToUtc(y, m, d, 0, 0), romeToUtc(y, m, d, 23, 59)]);
    } else await db.query(`INSERT INTO blackout_days(day, reason) VALUES ($1,'') ON CONFLICT (day) DO NOTHING`, [ctx.body.day]);
    ctx.redirect(backTo(ctx));
  });
  router.post('/admin/call/extra', A, async (ctx) => {
    const re = /^\d{2}:\d{2}$/; const { day, start_time: st, end_time: en } = ctx.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !re.test(st || '') || !re.test(en || '') || st >= en) { ctx.flashNext('Indica un orario valido (inizio prima della fine).', 'err'); return ctx.redirect(backTo(ctx)); }
    await db.query('INSERT INTO availability_extra(day, start_time, end_time) VALUES ($1,$2,$3)', [day, st, en]);
    ctx.flashNext('Orari aperti.'); ctx.redirect(backTo(ctx));
  });
  router.post('/admin/call/extra/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM availability_extra WHERE id = $1', [idParam(ctx)]); ctx.redirect(backTo(ctx)); });
  router.post('/admin/call/:id/stato', A, async (ctx) => {
    const id = idParam(ctx); const status = ['confirmed', 'cancelled', 'done'].includes(ctx.body.status) ? ctx.body.status : null;
    if (!status) throw new HttpError(400, 'Stato non valido.');
    const r = (await db.query(`UPDATE bookings b SET status = $2 FROM contacts c WHERE b.id = $1 AND c.id = b.contact_id RETURNING b.starts_at, c.email, c.first_name`, [id, status])).rows[0]
      || (await db.query('UPDATE bookings SET status = $2 WHERE id = $1 RETURNING starts_at', [id, status])).rows[0];
    if (r?.email && status !== 'done') await sendTemplate(db, config, ctx.settings, r.email, 'callUpdated', { name: r.first_name, when: dateIt(r.starts_at, true), status, site: baseUrl(ctx, config) });
    ctx.flashNext(status === 'confirmed' ? 'Consulenza confermata.' : status === 'cancelled' ? 'Consulenza annullata.' : 'Consulenza segnata come effettuata.');
    ctx.redirect(backTo(ctx));
  });

  // Call fissata direttamente da Mariangela (anche fuori dalle disponibilità online, mai sovrapposta)
  router.get('/admin/call/nuova', A, async (ctx) => {
    const cid = int(ctx.query.contatto);
    const contacts = cid ? (await db.query('SELECT id, first_name, last_name, email FROM contacts WHERE id = $1', [cid])).rows : (await db.query('SELECT id, first_name, last_name, email FROM contacts ORDER BY created_at DESC LIMIT 500')).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const b = ctx.settings.booking;
    ctx.html(adminLayout(ctx, { title: 'Fissa una consulenza', body: html`<p><a href="/admin/call/calendario">${uiIcon('arrow-left')} Calendario</a></p>
      ${contacts.length ? html`<form method="post" action="/admin/call/nuova" class="form">${csrfField(ctx)}
        ${select('contact_id', 'Contatto', contacts.map((c) => [c.id, `${c.first_name} ${c.last_name}${c.email ? ` (${c.email})` : ''}`]), cid)}
        ${select('course_id', 'Corso di interesse', [['', '—'], ...courses.map((c) => [c.id, c.title])], '')}
        <div class="grid2">${input('starts_at', 'Data e ora (ora italiana)', '', { type: 'datetime-local', required: true })}${input('minutes', 'Durata (minuti)', b.slot_minutes || 30, { type: 'number', attrs: 'min="10" max="240"' })}</div>
        ${input('mode', 'Modalità o link videochiamata', 'telefono')}${textarea('notes', 'Note', '')}
        ${checkbox('notify', 'Invia email di conferma al contatto (se le email sono attive)', true)}
        <button class="btn">Fissa la consulenza</button></form>` : html`<p class="empty">Nessun contatto: crealo prima nel CRM.</p>`}` }));
  });
  router.post('/admin/call/nuova', A, async (ctx) => {
    const b = ctx.body; const cid = int(b.contact_id);
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(b.starts_at || '');
    const minutes = Math.min(240, Math.max(10, int(b.minutes) || 30));
    const contact = cid ? (await db.query('SELECT id, first_name, email FROM contacts WHERE id = $1', [cid])).rows[0] : null;
    if (!contact || !m) { ctx.flashNext('Seleziona il contatto e indica data e ora.', 'err'); return ctx.redirect('/admin/call/nuova' + (cid ? `?contatto=${cid}` : '')); }
    const start = romeToUtc(+m[1], +m[2], +m[3], +m[4], +m[5]); const end = new Date(start.getTime() + minutes * 60000);
    let id;
    try {
      id = (await db.query(`INSERT INTO bookings(contact_id, course_id, starts_at, ends_at, status, mode, notes) VALUES ($1,$2,$3,$4,'confirmed',$5,$6) RETURNING id`,
        [cid, int(b.course_id), start, end, str(b.mode, 300) || 'telefono', str(b.notes, 3000)])).rows[0].id;
    } catch (e) {
      if (isSlotConflict(e)) { ctx.flashNext('In quell\'orario c\'è già un\'altra consulenza.', 'err'); return ctx.redirect(`/admin/call/nuova?contatto=${cid}`); }
      throw e;
    }
    await db.query(`INSERT INTO contact_events(contact_id, kind, course_id, message, data) VALUES ($1,'call_booked',$2,'Call fissata dal gestionale',$3)`, [cid, int(b.course_id), { booking_id: id }]);
    if (b.notify === '1' && contact.email) await sendTemplate(db, config, ctx.settings, contact.email, 'callRequested', { name: contact.first_name, when: dateIt(start, true), confirmed: true });
    ctx.flashNext('Consulenza fissata.'); ctx.redirect(`/admin/call/${id}`);
  });

  router.get('/admin/call', A, async (ctx) => {
    const b = ctx.settings.booking;
    const past = ctx.query.passate === '1';
    const rows = (await db.query(`SELECT b.*, c.first_name, c.last_name, c.phone, co.title FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id LEFT JOIN courses co ON co.id = b.course_id
      WHERE ${past ? 'b.starts_at < now()' : 'b.starts_at >= now() - interval \'2 hours\''} ORDER BY b.starts_at ${past ? 'DESC' : 'ASC'} LIMIT 200`)).rows;
    const rules = (await db.query('SELECT * FROM availability_rules ORDER BY weekday, start_time')).rows;
    const blackout = (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, reason FROM blackout_days WHERE day >= current_date ORDER BY day`)).rows;
    const free = b.enabled ? (await availableSlots(db, b)).reduce((n, d) => n + d.slots.length, 0) : 0;
    ctx.html(adminLayout(ctx, { title: 'Consulenze gratuite', body: html`
      <p>${b.enabled ? `Prenotazioni online attive · ${free} orari liberi nei prossimi ${b.days_ahead} giorni.` : 'Prenotazioni online disattivate: attivale dopo aver impostato le disponibilità.'}</p>
      <div class="btn-row"><a class="btn btn-small" href="/admin/call/calendario">Calendario settimanale</a><a class="btn btn-small btn-outline" href="/admin/call/nuova">+ Fissa una consulenza</a></div>
      <p><a href="?">Prossime</a> · <a href="?passate=1">Passate</a></p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Quando</th><th>Contatto</th><th>Corso</th><th>Modalità</th><th>Stato</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td><a href="/admin/call/${r.id}">${dateIt(r.starts_at, true)}</a></td><td>${r.contact_id ? html`<a href="/admin/crm/${r.contact_id}">${r.first_name} ${r.last_name}</a><br><span class="small">${r.phone}</span>` : '—'}</td>
        <td>${r.title || '—'}</td><td>${r.mode}</td><td>${BOOKING_STATUS[r.status]}</td></tr>`)}</tbody></table></div>` : html`<p class="empty">Nessuna consulenza.</p>`}
      <h2>Impostazioni prenotazione</h2>
      <form method="post" action="/admin/call/impostazioni" class="form">${csrfField(ctx)}
        ${checkbox('enabled', 'Prenotazione online attiva', b.enabled)}
        <div class="grid2">${input('slot_minutes', 'Durata consulenza (minuti)', b.slot_minutes, { type: 'number', attrs: 'min="10" max="240"' })}
        ${input('buffer_minutes', 'Pausa tra le consulenze (minuti)', b.buffer_minutes, { type: 'number', attrs: 'min="0" max="120"' })}
        ${input('days_ahead', 'Giorni prenotabili in avanti', b.days_ahead, { type: 'number', attrs: 'min="1" max="90"' })}
        ${input('min_notice_hours', 'Preavviso minimo (ore)', b.min_notice_hours, { type: 'number', attrs: 'min="0" max="336"' })}
        ${select('confirmation', 'Conferma', [['manual', 'Manuale (da confermare in gestionale)'], ['auto', 'Automatica']], b.confirmation)}</div>
        <fieldset><legend>Modalità offerte</legend>${checkbox('mode_telefono', 'Telefono', (b.modes || []).includes('telefono'))}${checkbox('mode_video', 'Videochiamata (link inviato da Mariangela)', (b.modes || []).includes('video'))}</fieldset>
        <div class="grid2">${input('reminder_hours', 'Promemoria email: ore prima della consulenza (0 = nessuno)', b.reminder_hours || 0, { type: 'number', attrs: 'min="0" max="72"', help: config.emailEnabled ? 'Inviato per le consulenze confermate.' : 'Richiede le email di servizio attive.' })}
        ${input('cancel_hours', 'Annullamento online consentito fino a ore prima (0 = non consentito)', b.cancel_hours || 0, { type: 'number', attrs: 'min="0" max="336"', help: 'Il link per annullare viene incluso nell\'email di conferma.' })}</div>
        <button class="btn btn-small">Salva impostazioni</button></form>
      <h2 id="orari">Orari settimanali ricorrenti (ora italiana)</h2>
      <p class="help">Valgono per tutte le settimane. Per aprire o chiudere singoli orari o giornate usa il <a href="/admin/call/calendario">calendario</a>.</p>
      ${rules.length ? html`<ul class="list plain">${rules.map((r) => html`<li>${WEEKDAYS[r.weekday]} ${r.start_time}–${r.end_time} ${postButton(ctx, `/admin/call/fasce/${r.id}/elimina`, 'Rimuovi')}</li>`)}</ul>` : html`<p class="empty">Nessuna fascia oraria impostata.</p>`}
      <form method="post" action="/admin/call/fasce" class="form inline-form">${csrfField(ctx)}${select('weekday', 'Giorno', WEEKDAYS.map((d, i) => [i, d]), 1)}
        ${input('start_time', 'Dalle', '09:30', { type: 'time' })}${input('end_time', 'Alle', '12:30', { type: 'time' })}<button class="btn btn-small">Aggiungi fascia</button></form>
      <h2>Giorni non disponibili</h2>
      ${blackout.length ? html`<ul class="list plain">${blackout.map((d) => html`<li>${d.day} ${d.reason} ${postButton(ctx, '/admin/call/chiusure/elimina', 'Rimuovi', { hidden: { day: d.day } })}</li>`)}</ul>` : ''}
      <form method="post" action="/admin/call/chiusure" class="form inline-form">${csrfField(ctx)}${input('day', 'Giorno', '', { type: 'date' })}${input('reason', 'Motivo (interno)', '')}<button class="btn btn-small">Aggiungi</button></form>` }));
  });

  router.post('/admin/call/impostazioni', A, async (ctx) => {
    const b = ctx.body; const n = (v, min, max, d) => { const x = int(v); return x === null ? d : Math.min(max, Math.max(min, x)); };
    const modes = [b.mode_telefono === '1' && 'telefono', b.mode_video === '1' && 'video'].filter(Boolean);
    await saveSetting(db, 'booking', { enabled: b.enabled === '1', slot_minutes: n(b.slot_minutes, 10, 240, 30), buffer_minutes: n(b.buffer_minutes, 0, 120, 0),
      days_ahead: n(b.days_ahead, 1, 90, 21), min_notice_hours: n(b.min_notice_hours, 0, 336, 24), confirmation: b.confirmation === 'auto' ? 'auto' : 'manual', modes: modes.length ? modes : ['telefono'],
      reminder_hours: n(b.reminder_hours, 0, 72, 0), cancel_hours: n(b.cancel_hours, 0, 336, 0) });
    ctx.flashNext('Impostazioni salvate.'); ctx.redirect('/admin/call');
  });
  router.post('/admin/call/fasce', A, async (ctx) => {
    const re = /^\d{2}:\d{2}$/; const { start_time: s, end_time: e } = ctx.body; const wd = int(ctx.body.weekday);
    if (wd === null || wd > 6 || !re.test(s) || !re.test(e) || s >= e) { ctx.flashNext('Fascia oraria non valida.', 'err'); return ctx.redirect('/admin/call'); }
    await db.query('INSERT INTO availability_rules(weekday, start_time, end_time) VALUES ($1,$2,$3)', [wd, s, e]);
    ctx.redirect('/admin/call');
  });
  router.post('/admin/call/fasce/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM availability_rules WHERE id = $1', [idParam(ctx)]); ctx.redirect('/admin/call'); });
  router.post('/admin/call/chiusure', A, async (ctx) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(ctx.body.day || '')) await db.query('INSERT INTO blackout_days(day, reason) VALUES ($1,$2) ON CONFLICT (day) DO UPDATE SET reason = EXCLUDED.reason', [ctx.body.day, str(ctx.body.reason, 200)]);
    ctx.redirect('/admin/call');
  });
  router.post('/admin/call/chiusure/elimina', A, async (ctx) => { await db.query('DELETE FROM blackout_days WHERE day = $1', [ctx.body.day]); ctx.redirect('/admin/call'); });

  router.get('/admin/call/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const r = (await db.query(`SELECT b.*, c.first_name, c.last_name, c.phone, c.email FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.id = $1`, [id])).rows[0];
    if (!r) throw new HttpError(404, 'Consulenza non trovata.');
    ctx.html(adminLayout(ctx, { title: `Consulenza del ${dateIt(r.starts_at, true)}`, body: html`<p><a href="/admin/call">${uiIcon('arrow-left')} Consulenze</a></p>
      <p>${r.contact_id ? html`<a href="/admin/crm/${r.contact_id}">${r.first_name} ${r.last_name}</a> · ${r.phone} · ${r.email}` : 'Contatto eliminato'}</p>
      <form method="post" action="/admin/call/${id}" class="form">${csrfField(ctx)}
        ${select('status', 'Stato', Object.entries(BOOKING_STATUS), r.status)}
        ${input('starts_at', 'Riprogramma (data e ora italiana)', dateTimeInput(r.starts_at), { type: 'datetime-local', help: 'La durata resta invariata. Il sistema impedisce sovrapposizioni con altre consulenze.' })}
        ${input('mode', 'Modalità / link videochiamata', r.mode)}
        ${textarea('notes', 'Note', r.notes)}${textarea('outcome', 'Esito', r.outcome)}<button class="btn">Salva</button></form>` }));
  });
  router.post('/admin/call/:id', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const cur = (await db.query('SELECT b.starts_at, b.ends_at, b.contact_id, b.status, c.email, c.first_name FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.id = $1', [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Consulenza non trovata.');
    let start = new Date(cur.starts_at); let end = new Date(cur.ends_at);
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(b.starts_at || '');
    if (m) { const ns = romeToUtc(+m[1], +m[2], +m[3], +m[4], +m[5]); end = new Date(ns.getTime() + (end - start)); start = ns; }
    const status = Object.keys(BOOKING_STATUS).includes(b.status) ? b.status : 'pending';
    try {
      await db.query('UPDATE bookings SET status=$2, starts_at=$3, ends_at=$4, mode=$5, notes=$6, outcome=$7 WHERE id=$1', [id, status, start, end, str(b.mode, 300), str(b.notes, 3000), str(b.outcome, 3000)]);
    } catch (e) {
      if (isSlotConflict(e)) { ctx.flashNext('L\'orario scelto si sovrappone a un\'altra call.', 'err'); return ctx.redirect(`/admin/call/${id}`); }
      throw e;
    }
    const moved = start.getTime() !== new Date(cur.starts_at).getTime();
    if (cur.email && ((status !== cur.status && ['confirmed', 'cancelled'].includes(status)) || (moved && status === 'confirmed'))) {
      await sendTemplate(db, config, ctx.settings, cur.email, 'callUpdated', { name: cur.first_name, when: dateIt(start, true), status, site: baseUrl(ctx, config) });
    }
    if (status === 'done' && cur.contact_id) {
      // Solo nota nello storico: lo stato commerciale resta una scelta di Mariangela
      await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'note',$2)`, [cur.contact_id, `Call effettuata${b.outcome ? ': ' + str(b.outcome, 500) : ''}`]);
    }
    ctx.flashNext('Consulenza aggiornata.'); ctx.redirect(`/admin/call/${id}`);
  });
  void romeToUtc;
}
