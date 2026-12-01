// Gestionale: regali (corsi e gift card), registrazione dei bonifici, reinvio email, impostazioni; anteprima dei modelli email.
import { HttpError } from '../../http/core.js';
import { html, raw, euro, dateIt, esc, parseEuroToCents } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin } from '../../services/auth.js';
import { saveSetting } from '../../services/settings.js';
import { isEmail, normalizeEmail } from '../../services/auth.js';
import { templates, TEMPLATE_KEYS, TEMPLATE_LABELS, SAMPLE_DATA, baseUrl, sendTemplate } from '../../services/email.js';
import { activateGift, afterGiftPaid, deliverGift, giftSettings, fullName, deliverDateIt } from '../../services/gifts.js';
import { int, str, idParam, input, checkbox, postButton } from './common.js';

const STATUS = { pending: 'In attesa di pagamento', active: 'Attivo', used: 'Utilizzato', cancelled: 'Annullato' };
const STATUS_CLS = { pending: 'warn', active: 'ok', used: '', cancelled: '' };

export function registerGiftAdminRoutes(router, { db, config }) {
  const A = requireAdmin;

  router.get('/admin/regali', A, async (ctx) => {
    const st = Object.keys(STATUS).includes(ctx.query.stato) ? ctx.query.stato : null;
    const q = str(ctx.query.q, 100).toLowerCase();
    const params = []; const where = [];
    if (st) { params.push(st); where.push(`g.status = $${params.length}`); }
    if (q) { params.push(`%${q}%`); where.push(`lower(g.code || ' ' || g.buyer_first_name || ' ' || g.buyer_last_name || ' ' || g.buyer_email || ' ' || g.recipient_first_name || ' ' || g.recipient_last_name || ' ' || g.recipient_email) LIKE $${params.length}`); }
    if (ctx.query.simulati !== '1') where.push('NOT g.simulated');
    const rows = (await db.query(`SELECT g.*, c.title AS course_title FROM gifts g LEFT JOIN courses c ON c.id = g.course_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY g.created_at DESC LIMIT 500`, params)).rows;
    const paid = rows.filter((g) => ['active', 'used'].includes(g.status));
    const gs = giftSettings(ctx.settings);
    ctx.html(adminLayout(ctx, { title: 'Regali', body: html`
      <p class="help">Corsi regalati e gift card acquistate dalla pagina <a href="/regala" target="_blank">/regala</a>. Il regalo si attiva quando il pagamento è confermato (online) o quando registri il bonifico ricevuto; la destinataria riceve l’email con il codice, subito o nella data scelta.</p>
      <div class="btn-row"><a class="btn btn-small btn-outline" href="/regala" target="_blank">Apri la pagina Regala</a><a class="btn btn-small btn-outline" href="/admin/email/modelli">Anteprima delle email</a></div>
      <form class="filters" method="get"><input name="q" value="${ctx.query.q || ''}" placeholder="Cerca codice, nome o email" aria-label="Cerca">
        <select name="stato" aria-label="Stato"><option value="">Tutti gli stati</option>${Object.entries(STATUS).map(([k, l]) => html`<option value="${k}" ${st === k ? raw('selected') : ''}>${l}</option>`)}</select>
        ${config.payments.simulation ? html`<label class="inline-check"><input type="checkbox" name="simulati" value="1" ${ctx.query.simulati === '1' ? raw('checked') : ''}> Mostra simulati</label>` : ''}
        <button class="btn btn-small">Filtra</button></form>
      <p class="small">${rows.length} regali · pagati ${paid.length} per ${euro(paid.reduce((a, g) => a + (g.amount_cents || 0), 0))} · richieste con prezzo da definire ${rows.filter((g) => g.status === 'pending' && !g.amount_cents).length} · credito gift card ancora da usare ${euro(paid.filter((g) => g.kind === 'card').reduce((a, g) => a + g.balance_cents, 0))}</p>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Data</th><th>Regalo</th><th>Da</th><th>Per</th><th>Importo</th><th>Consegna</th><th>Stato</th></tr></thead><tbody>
        ${rows.map((g) => html`<tr><td><a href="/admin/regali/${g.id}">${g.id}</a></td><td>${dateIt(g.created_at)}</td>
          <td>${g.kind === 'course' ? g.course_title : 'Gift card'}<br><span class="small">${g.code}</span></td>
          <td>${fullName(g.buyer_first_name, g.buyer_last_name)}</td><td>${fullName(g.recipient_first_name, g.recipient_last_name)}<br><span class="small">${g.recipient_email}</span></td>
          <td>${g.amount_cents ? euro(g.amount_cents) : html`<span class="badge warn">Prezzo da definire</span>`}${g.kind === 'card' && g.status !== 'pending' ? html`<br><span class="small">residuo ${euro(g.balance_cents)}</span>` : ''}</td>
          <td>${g.sent_at ? `Inviato ${dateIt(g.sent_at)}` : g.deliver_on ? `Programmato ${deliverDateIt(g.deliver_on)}` : '—'}</td>
          <td><span class="badge ${STATUS_CLS[g.status]}">${STATUS[g.status]}</span>${g.simulated ? html` <span class="badge warn">SIMULATO</span>` : ''}${g.provider === 'bonifico' && g.status === 'pending' ? html`<br><span class="small">bonifico</span>` : ''}</td></tr>`)}
      </tbody></table></div>` : html`<p class="empty">Nessun regalo.</p>`}

      <h2>Impostazioni dei regali</h2>
      <form method="post" action="/admin/regali/impostazioni" class="form">${csrfField(ctx)}
        ${checkbox('enabled', 'Sezione “Regala” attiva sul sito (menu, piè di pagina e pagine dei corsi)', gs.enabled)}
        ${input('amounts', 'Importi proposti per la gift card (euro, separati da virgola)', gs.amounts.join(', '))}
        <div class="grid2">${input('min_euro', 'Importo libero minimo (euro)', gs.min, { type: 'number', attrs: 'min="1" step="1"' })}${input('max_euro', 'Importo libero massimo (euro)', gs.max, { type: 'number', attrs: 'min="1" step="1"' })}</div>
        ${input('validity_days', 'Validità del codice in giorni dal pagamento (0 = senza scadenza)', gs.validityDays, { type: 'number', attrs: 'min="0" step="1"', help: 'Verifica la durata con il consulente prima di pubblicarla nelle condizioni di vendita.' })}
        <p class="help">Sono regalabili i corsi pubblicati, con vendite aperte e prezzo definito. Il prezzo resta nascosto finché chi regala non inserisce i propri dati.</p>
        <button class="btn btn-small">Salva</button></form>` }));
  });

  router.post('/admin/regali/impostazioni', A, async (ctx) => {
    const b = ctx.body;
    const amounts = String(b.amounts || '').split(/[,;\s]+/).map((x) => Math.round(Number(x.replace(',', '.')))).filter((n) => Number.isFinite(n) && n > 0 && n <= 10000).slice(0, 8);
    const min = Math.max(1, int(b.min_euro) || 25); const max = Math.max(min, int(b.max_euro) || 1000);
    await saveSetting(db, 'gifts', { enabled: b.enabled === '1', amounts: amounts.length ? [...new Set(amounts)].sort((x, y) => x - y) : [50, 100, 150, 250], min_euro: min, max_euro: max, validity_days: Math.min(3650, int(b.validity_days) ?? 365) });
    ctx.flashNext('Impostazioni dei regali salvate.'); ctx.redirect('/admin/regali');
  });

  async function gift(ctx) {
    const g = (await db.query(`SELECT g.*, c.title AS course_title, u.email AS redeemed_email, u.first_name AS redeemed_first, u.last_name AS redeemed_last
      FROM gifts g LEFT JOIN courses c ON c.id = g.course_id LEFT JOIN users u ON u.id = g.redeemed_user_id WHERE g.id = $1`, [idParam(ctx)])).rows[0];
    if (!g) throw new HttpError(404, 'Regalo non trovato.');
    return g;
  }

  router.get('/admin/regali/:id', A, async (ctx) => {
    const g = await gift(ctx);
    const uses = (await db.query(`SELECT r.*, u.email, o.id AS order_id FROM gift_redemptions r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN orders o ON o.id = r.order_id WHERE r.gift_id = $1 ORDER BY r.created_at`, [g.id])).rows;
    const site = baseUrl(ctx, config);
    ctx.html(adminLayout(ctx, { title: `Regalo #${g.id}`, body: html`
      <p><a href="/admin/regali">← Tutti i regali</a></p>
      <p><span class="badge ${STATUS_CLS[g.status]}">${STATUS[g.status]}</span>${g.simulated ? html` <span class="badge warn">SIMULATO</span>` : ''}</p>
      <dl class="dl">
        <dt>Regalo</dt><dd>${g.kind === 'course' ? html`Corso: <strong>${g.course_title}</strong>` : html`Gift card da <strong>${euro(g.amount_cents)}</strong>`}</dd>
        <dt>Codice</dt><dd><input class="copy" readonly value="${g.code}" aria-label="Codice regalo"> ${g.status === 'pending' ? html`<span class="small">(valido solo dopo il pagamento)</span>` : ''}</dd>
        <dt>Importo</dt><dd>${g.amount_cents ? euro(g.amount_cents) : 'Da definire (corso su richiesta)'}${g.provider ? ` · ${g.provider}` : ''}${g.paid_at ? ` · il ${dateIt(g.paid_at, true)}` : ''}</dd>
        ${g.kind === 'card' && g.status !== 'pending' ? html`<dt>Credito residuo</dt><dd>${euro(g.balance_cents)}</dd>` : ''}
        <dt>Scadenza</dt><dd>${g.expires_at ? dateIt(g.expires_at) : g.status === 'pending' ? 'Calcolata al pagamento' : 'Nessuna'}</dd>
        <dt>Chi regala</dt><dd>${fullName(g.buyer_first_name, g.buyer_last_name)} · ${g.buyer_email} · ${g.buyer_phone}${g.buyer_contact_id ? html` · <a href="/admin/crm/${g.buyer_contact_id}">scheda CRM</a>` : ''}</dd>
        <dt>Destinataria</dt><dd>${fullName(g.recipient_first_name, g.recipient_last_name)} · ${g.recipient_email}</dd>
        <dt>Consegna</dt><dd>${g.sent_at ? `Email inviata il ${dateIt(g.sent_at, true)}` : g.deliver_on ? `Programmata per il ${deliverDateIt(g.deliver_on)}` : 'Subito dopo il pagamento'}</dd>
        ${g.message ? html`<dt>Messaggio</dt><dd>“${g.message}”</dd>` : ''}
        ${g.redeemed_at ? html`<dt>Riscattato</dt><dd>${dateIt(g.redeemed_at, true)}${g.redeemed_email ? ` da ${fullName(g.redeemed_first, g.redeemed_last)} (${g.redeemed_email})` : ''}</dd>` : ''}
        <dt>Riepilogo per chi regala</dt><dd><input class="copy" readonly value="${site}/regalo/${g.checkout_token}" aria-label="Link riepilogo"></dd>
        ${g.notes ? html`<dt>Note</dt><dd>${g.notes}</dd>` : ''}
      </dl>
      ${uses.length ? html`<h2>Utilizzi della gift card</h2><ul class="list">${uses.map((u) => html`<li>${dateIt(u.created_at, true)} · ${euro(u.amount_cents)} · ${u.email || '—'}${u.order_id ? html` · <a href="/admin/vendite/${u.order_id}">ordine #${u.order_id}</a>` : ''}</li>`)}</ul>` : ''}
      ${g.status === 'pending' ? html`<h2>${g.amount_cents ? 'Modifica il prezzo e reinvia il link di pagamento' : 'Fissa il prezzo e invia il link di pagamento'}</h2>
        <form method="post" action="/admin/regali/${g.id}/prezzo" class="form inline-form">${csrfField(ctx)}
          ${input('price', 'Prezzo del regalo (€)', g.amount_cents ? String(g.amount_cents / 100).replace('.', ',') : '', { required: true, attrs: 'inputmode="decimal"' })}
          <button class="btn btn-small">Salva e invia il link a chi regala</button></form>
        <p class="help">Chi regala riceve un’email con il link al riepilogo, dove può pagare con i metodi attivi. Dopo il pagamento il regalo parte da solo.</p>` : ''}
      <h2>Azioni</h2>
      <div class="btn-row">
        ${g.status === 'pending' && g.amount_cents ? postButton(ctx, `/admin/regali/${g.id}/pagato`, 'Registra pagamento ricevuto (bonifico) e attiva', { cls: 'btn btn-small', confirm: `Confermi di aver ricevuto ${euro(g.amount_cents)}? Il regalo verrà attivato e consegnato.` }) : ''}
        ${['active', 'used'].includes(g.status) ? postButton(ctx, `/admin/regali/${g.id}/reinvia`, g.sent_at ? 'Reinvia l’email alla destinataria' : 'Invia ora l’email alla destinataria', { confirm: 'Inviare di nuovo l’email con il codice alla destinataria?' }) : ''}
        <a class="btn btn-small btn-outline" href="/regalo/${g.checkout_token}/anteprima" target="_blank">Anteprima email</a>
        ${g.status === 'pending' || (g.status === 'active' && !g.redeemed_at) ? postButton(ctx, `/admin/regali/${g.id}/annulla`, 'Annulla il regalo', { confirm: 'Annullare il regalo? Il codice non sarà più utilizzabile. Eventuali rimborsi vanno eseguiti dal pannello Stripe/PayPal o con bonifico.' }) : ''}
      </div>
      ${['pending', 'active'].includes(g.status) && !g.redeemed_at ? html`<h2>Correggi l’email della destinataria</h2>
        <form method="post" action="/admin/regali/${g.id}/destinataria" class="form inline-form">${csrfField(ctx)}
          ${input('recipient_email', 'Email della destinataria', g.recipient_email, { type: 'email', required: true })}<button class="btn btn-small">Salva</button></form>` : ''}` }));
  });

  router.post('/admin/regali/:id/pagato', A, async (ctx) => {
    const g = await gift(ctx);
    if (g.status !== 'pending') { ctx.flashNext('Il regalo non è in attesa di pagamento.', 'err'); return ctx.redirect(`/admin/regali/${g.id}`); }
    const r = await activateGift(db, { giftId: g.id, provider: g.provider || 'bonifico', providerRef: `manuale-${g.id}`, amountCents: g.amount_cents, validityDays: giftSettings(ctx.settings).validityDays });
    if (r.activated) await afterGiftPaid(db, config, ctx.settings, { ...r.gift, simulated: false }, { siteBase: baseUrl(ctx, config) });
    ctx.flashNext(r.activated ? 'Pagamento registrato: regalo attivato.' : 'Il regalo era già attivo.'); ctx.redirect(`/admin/regali/${g.id}`);
  });
  router.post('/admin/regali/:id/prezzo', A, async (ctx) => {
    const g = await gift(ctx);
    if (g.status !== 'pending') { ctx.flashNext('Il regalo non è più in attesa di pagamento.', 'err'); return ctx.redirect(`/admin/regali/${g.id}`); }
    const cents = parseEuroToCents(ctx.body.price);
    if (!cents || Number.isNaN(cents) || cents <= 0) { ctx.flashNext('Inserisci un prezzo valido.', 'err'); return ctx.redirect(`/admin/regali/${g.id}`); }
    await db.query(`UPDATE gifts SET amount_cents = $2, provider = '', provider_session = '', updated_at = now() WHERE id = $1 AND status = 'pending'`, [g.id, cents]);
    const site = baseUrl(ctx, config);
    const r = await sendTemplate(db, config, ctx.settings, g.buyer_email, 'giftPaymentLink', { name: g.buyer_first_name, course: g.course_title || 'Gift card', to: fullName(g.recipient_first_name, g.recipient_last_name), amount: euro(cents), link: `${site}/regalo/${g.checkout_token}` });
    ctx.flashNext(r.sent ? `Prezzo salvato (${euro(cents)}) e link di pagamento inviato a ${g.buyer_email}.` : `Prezzo salvato (${euro(cents)}). Email non inviata: copia il link del riepilogo qui sotto e mandalo a chi regala.`, r.sent ? 'ok' : 'err');
    ctx.redirect(`/admin/regali/${g.id}`);
  });
  router.post('/admin/regali/:id/reinvia', A, async (ctx) => {
    const g = await gift(ctx);
    if (!['active', 'used'].includes(g.status)) throw new HttpError(400, 'Regalo non attivo.');
    const r = await deliverGift(db, config, ctx.settings, g, { force: true });
    ctx.flashNext(r.sent ? 'Email inviata alla destinataria.' : 'Email registrata ma non inviata (invio email spento o errore): trovi il codice qui sopra per comunicarlo manualmente.', r.sent ? 'ok' : 'err');
    ctx.redirect(`/admin/regali/${g.id}`);
  });
  router.post('/admin/regali/:id/annulla', A, async (ctx) => {
    const g = await gift(ctx);
    await db.query(`UPDATE gifts SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status IN ('pending','active') AND redeemed_at IS NULL`, [g.id]);
    ctx.flashNext('Regalo annullato.'); ctx.redirect(`/admin/regali/${g.id}`);
  });
  router.post('/admin/regali/:id/destinataria', A, async (ctx) => {
    const g = await gift(ctx);
    const email = normalizeEmail(ctx.body.recipient_email);
    if (!isEmail(email)) { ctx.flashNext('Email non valida.', 'err'); return ctx.redirect(`/admin/regali/${g.id}`); }
    await db.query(`UPDATE gifts SET recipient_email = $2, updated_at = now(), notes = notes || $3 WHERE id = $1 AND redeemed_at IS NULL`, [g.id, email, `\nEmail destinataria corretta da ${g.recipient_email} a ${email} il ${dateIt(new Date(), true)}.`]);
    ctx.flashNext('Email aggiornata. Se il regalo è già stato inviato, usa “Reinvia l’email”.'); ctx.redirect(`/admin/regali/${g.id}`);
  });

  // ---- Anteprima dei modelli email ----
  router.get('/admin/email/modelli', A, async (ctx) => {
    ctx.html(adminLayout(ctx, { title: 'Modelli delle email', body: html`
      <p class="help">Anteprima di tutte le email automatiche con dati di esempio. Ogni email viene inviata in versione grafica e in versione solo testo, con il logo incorporato. ${config.emailEnabled ? 'Invio email attivo.' : 'Invio email spento: per attivarlo servono i dati SMTP dell’account del cliente e EMAIL_SENDING_ENABLED=1 nei Secrets.'}</p>
      <ul class="list plain">${TEMPLATE_KEYS.map((k) => html`<li><a href="/admin/email/modelli/${k}" target="_blank">${TEMPLATE_LABELS[k] || k}</a> <span class="small">— ${templates[k](ctx.settings, SAMPLE_DATA[k] || {}).subject}</span></li>`)}</ul>` }));
  });
  router.get('/admin/email/modelli/:key', A, async (ctx) => {
    const k = ctx.params.key;
    if (!TEMPLATE_KEYS.includes(k)) throw new HttpError(404, 'Modello non trovato.');
    const t = templates[k](ctx.settings, SAMPLE_DATA[k] || {}, { logoSrc: '/static/img/logo-192.jpg' });
    if (ctx.query.testo === '1') return ctx.send(`Oggetto: ${t.subject}\n\n${t.body}`, { 'Content-Type': 'text/plain; charset=utf-8' });
    ctx.send(t.html.replace('<body ', `<body data-subject="${esc(t.subject)}" `), { 'Content-Type': 'text/html; charset=utf-8' });
  });
}
