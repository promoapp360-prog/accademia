import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, parseEuroToCents } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin } from '../../services/auth.js';
import { renderLanding, LANDING_TEMPLATES, LANDING_HEADINGS } from '../../views/landing.js';
import { PUBLIC_COURSE_COLS } from '../public.js';
import { int, str, idParam, input, textarea, select, checkbox, money, postButton, saveUpload, dateTimeInput } from './common.js';
import { slugify } from './courses.js';
import { romeLocalToDate } from './crm.js';
import { landingState, OFFLINE_MODES, LANDING_ACCENTS, LANDING_HEROES, LANDING_SECTIONS, SECTION_FLAGS, sectionOrder, sectionVisible } from '../../services/landings.js';
import { dateIt } from '../../views/html.js';

const STATUS = { draft: 'Bozza', published: 'Pubblicata', disabled: 'Disattivata' };
const HEADING_FIELDS = [['eyebrow', 'Riga sopra il titolo'], ['description_title', 'Titolo descrizione'], ['benefits_title', 'Titolo benefici'], ['program_title', 'Titolo programma'],
  ['results_title', 'Titolo risultati'], ['teacher_title', 'Titolo docente'], ['gallery_title', 'Titolo galleria'], ['reviews_title', 'Titolo recensioni'], ['faq_title', 'Titolo FAQ'],
  ['form_text', 'Testo sopra il modulo prezzo', true], ['info_title', 'Titolo modulo informazioni (pagina senza corso)'], ['info_text', 'Testo sopra il modulo informazioni', true],
  ['final_text', 'Testo della fascia finale', true]];

// Interruttore online/offline (anche dalla lista): con le date programmate mostra lo stato reale
function onlineSwitch(ctx, l, back) {
  const st = landingState(l);
  const on = l.status === 'published';
  const note = st.reason === 'scheduled' ? `Pubblicazione dal ${dateIt(l.online_from, true)}` : st.reason === 'expired' ? `Scaduta il ${dateIt(l.online_until, true)}` : on && l.online_until ? `Fino al ${dateIt(l.online_until, true)}` : '';
  return html`<form method="post" action="/admin/landing/${l.id}/stato" class="switch-form">${csrfField(ctx)}
    <input type="hidden" name="status" value="${on ? 'disabled' : 'published'}"><input type="hidden" name="back" value="${back}">
    <button class="lp-switch ${st.online ? 'is-on' : on ? 'is-wait' : 'is-off'}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? 'Clicca per disattivare' : 'Clicca per pubblicare'}">
      <span class="lp-switch-dot" aria-hidden="true"></span>${st.online ? 'Pubblicata' : on ? st.label : l.status === 'draft' ? 'Bozza · non pubblicata' : 'Disattivata'}</button>
    ${note ? html`<span class="small">${note}</span>` : ''}</form>`;
}

export function registerLandingRoutes(router, { db, config }) {
  const A = requireAdmin;

  async function uniqueSlug(base, exceptId = 0) {
    let s = slugify(base); let i = 2;
    while ((await db.query('SELECT 1 FROM landings WHERE slug = $1 AND id <> $2', [s, exceptId])).rows.length) s = `${slugify(base)}-${i++}`;
    return s;
  }

  router.get('/admin/landing', A, async (ctx) => {
    const rows = (await db.query(`SELECT l.id, l.slug, l.title, l.template, l.status, l.online_from, l.online_until, l.views, l.unique_views, l.clicks, c.title AS course,
      (SELECT count(*) FROM contact_events e WHERE e.landing_id = l.id AND e.kind = 'price_request')::int AS requests,
      (SELECT count(DISTINCT o.id) FROM orders o JOIN contact_events e ON e.contact_id = o.contact_id AND e.landing_id = l.id AND e.kind = 'price_request'
        WHERE o.status = 'paid' AND NOT o.simulated AND o.course_id = l.course_id)::int AS sales
      FROM landings l LEFT JOIN courses c ON c.id = l.course_id ORDER BY l.created_at DESC`)).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Pagine promozionali', body: html`
      <h2>Crea nuova pagina promozionale</h2>
      <form method="post" action="/admin/landing/nuova" class="form">${csrfField(ctx)}<div class="grid2">${input('title', 'Titolo', '', { required: true })}
        ${select('course_id', 'Corso collegato', [['', 'Nessuno'], ...courses.map((c) => [c.id, c.title])], '')}</div>
        <fieldset><legend>Modello</legend>${Object.entries(LANDING_TEMPLATES).map(([k, v], i) => html`<div class="check"><input type="radio" id="t-${k}" name="template" value="${k}" ${i === 0 ? raw('checked') : ''}><label for="t-${k}">${v}</label></div>`)}</fieldset>
        <button class="btn btn-small">Crea bozza</button></form>
      <h2>Le tue pagine promozionali</h2>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Titolo</th><th>Corso</th><th>Stato</th><th>Visite</th><th>Clic</th><th>Richieste prezzo</th><th>Vendite</th><th>Conversione</th></tr></thead><tbody>
      ${rows.map((l) => html`<tr><td><a href="/admin/landing/${l.id}">${l.title}</a><br><span class="small">/l/${l.slug}</span></td><td>${l.course || '—'}</td><td>${onlineSwitch(ctx, l, '/admin/landing')}</td>
        <td>${l.views}<br><span class="small">${l.unique_views} uniche</span></td><td class="small">${Object.values(l.clicks || {}).reduce((a, b) => a + b, 0)}${Object.keys(l.clicks || {}).length ? html`<br>${Object.entries(l.clicks).map(([k, v]) => `${k} ${v}`).join(' · ')}` : ''}</td><td>${l.requests}</td><td>${l.sales}</td><td>${l.unique_views ? `${((l.requests / l.unique_views) * 100).toFixed(1)}%` : '—'}</td></tr>`)}</tbody></table></div>
        <p class="help">Le visite contano tutte le aperture; le uniche contano una persona al giorno per pagina promozionale. La conversione è calcolata sulle visitatrici uniche. Le richieste prezzo sono i moduli inviati dalla pagina promozionale; le vendite sono ordini pagati (non simulati) del corso collegato da persone che hanno chiesto il prezzo dalla pagina promozionale.</p>` : html`<p class="empty">Nessuna pagina promozionale.</p>`}` }));
  });

  router.post('/admin/landing/nuova', A, async (ctx) => {
    const title = str(ctx.body.title, 150); if (!title) return ctx.redirect('/admin/landing');
    const tpl = LANDING_TEMPLATES[ctx.body.template] ? ctx.body.template : 'elegante';
    const r = await db.query(`INSERT INTO landings(slug, template, course_id, title, content) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [await uniqueSlug(title), tpl, int(ctx.body.course_id), title, { show_call: true, show_whatsapp: true, show_reviews: true, show_teacher: true, show_form: true, sticky_cta: true, offline_mode: 'messaggio' }]);
    ctx.redirect(`/admin/landing/${r.rows[0].id}`);
  });

  router.get('/admin/landing/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Pagina promozionale non trovata.');
    const k = l.content || {};
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const faq = [...(k.faq || []), {}, {}, {}];
    const videos = [...(k.video_url ? [{ url: k.video_url, title: '' }] : []), ...(k.videos || [])];
    while (videos.length < Math.min(6, videos.length + 2)) videos.push({ url: '', title: '' });
    const blocks = [...(k.blocks || []).slice(0, 9), {}];
    const targets = [['', '— scegli —'], ['prezzo_collegato', 'Prezzo del corso collegato'], ['modulo', 'Modulo dati in questa pagina'], ['call', 'Prenotazione consulenza gratuita'], ['whatsapp', 'WhatsApp'], ['catalogo', 'Catalogo corsi'],
      ...courses.flatMap((c) => [[`corso:${c.id}`, `Pagina corso: ${c.title}`], [`prezzo:${c.id}`, `Prezzo corso: ${c.title}`]]), ['url', 'Link esterno (https)']];
    const base = config.publicBaseUrl || `${ctx.req.headers['x-forwarded-proto'] || 'http'}://${ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host}`;
    const byCampaign = (await db.query(`SELECT COALESCE(NULLIF(e.campaign,''),'(senza campagna)') AS campaign, count(*) FILTER (WHERE e.kind = 'price_request')::int AS req,
        count(*) FILTER (WHERE e.kind = 'info_request')::int AS info,
        (SELECT count(DISTINCT o.id) FROM orders o WHERE o.contact_id = ANY(array_agg(e.contact_id)) AND o.status = 'paid' AND NOT o.simulated AND o.course_id = $2)::int AS sales
      FROM contact_events e WHERE e.landing_id = $1 GROUP BY 1 ORDER BY 2 DESC`, [id, l.course_id])).rows;
    const camp = String(ctx.query.campagna || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 60);
    const link = `${base}/l/${l.slug}`;
    ctx.html(adminLayout(ctx, { title: l.title, body: html`<p><a href="/admin/landing">${uiIcon('arrow-left')} Pagine promozionali</a></p>
      ${(() => { const st = landingState(l); return html`<section class="lp-admin-status ${st.online ? 'is-on' : 'is-off'}">
        <div><p class="lp-admin-state">${onlineSwitch(ctx, l, `/admin/landing/${id}`)}</p>
          <p class="small">${st.online ? 'Chi apre il link vede la pagina promozionale.' : l.status === 'draft' ? 'Bozza: il link non è ancora attivo. Prepara la pagina, guarda l’anteprima e poi pubblicala.' : `Chi apre il link adesso: ${OFFLINE_MODES[k.offline_mode] ? OFFLINE_MODES[k.offline_mode].toLowerCase() : OFFLINE_MODES.messaggio.toLowerCase()}.`}</p></div>
        <div class="btn-row"><a class="btn btn-small btn-outline" href="/admin/landing/${id}/anteprima" target="_blank">Anteprima</a>${st.online ? html`<a class="btn btn-small btn-outline" href="${link}" target="_blank">Apri la pagina</a>` : ''}</div>
      </section>`; })()}
      <p class="small">${l.views} visite · ${l.unique_views} visitatrici uniche · clic: ${Object.entries(l.clicks || {}).map(([a, v]) => `${a} ${v}`).join(', ') || 'nessuno'}</p>
      <section class="lp-share" aria-labelledby="share-h"><h2 id="share-h">Condividi il link</h2>
        <p class="copy-row"><input class="copy" id="lp-link" readonly value="${link}" aria-label="Link della pagina promozionale"><button type="button" class="btn btn-small" data-copy="lp-link">Copia link</button></p>
        <div class="lp-share-btns">
          <a class="btn btn-small btn-outline" href="https://wa.me/?text=${encodeURIComponent(`${k.share_title || l.title}\n${link}?utm_campaign=whatsapp`)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="btn btn-small btn-outline" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link + '?utm_campaign=facebook')}" target="_blank" rel="noopener">Facebook</a>
          <a class="btn btn-small btn-outline" href="https://t.me/share/url?url=${encodeURIComponent(link + '?utm_campaign=telegram')}&text=${encodeURIComponent(k.share_title || l.title)}" target="_blank" rel="noopener">Telegram</a>
          <a class="btn btn-small btn-outline" href="mailto:?subject=${encodeURIComponent(k.share_title || l.title)}&body=${encodeURIComponent(`${k.share_text || k.subtitle || ''}\n\n${link}?utm_campaign=email`)}">Email</a>
          <button type="button" class="btn btn-small btn-outline" data-share-url="${link}?utm_campaign=condivisione" data-share-title="${k.share_title || l.title}" hidden>Condividi…</button>
        </div>
        ${landingState(l).online ? '' : html`<p class="help warn-text">Attenzione: la pagina promozionale ora non è attiva. Puoi già condividere il link, ma la pagina si vedrà solo quando sarà pubblicata.</p>`}
        <div class="lp-share-preview" aria-label="Anteprima del link su WhatsApp e social">
          ${k.share_image_id || l.cover_file_id ? html`<img src="/file/${k.share_image_id || l.cover_file_id}" alt="">` : html`<img src="/static/img/logo-512.jpg" alt="">`}
          <div><strong>${k.share_title || l.title}</strong><span>${k.share_text || k.subtitle || ''}</span><span class="small">${link.replace(/^https?:\/\//, '').split('/')[0]}</span></div>
        </div>
        <p class="help">Così appare il link quando lo invii su WhatsApp o lo pubblichi sui social. Titolo, testo e immagine si cambiano più sotto, in “Anteprima quando condividi il link”. Ogni pulsante aggiunge al link il nome del canale, così nel CRM vedi da dove arrivano le richieste.</p>
      <details class="edit-box" ${camp ? raw('open') : ''}><summary>Link separati per campagna (es. una promo su più canali)</summary>
        <form method="get" class="form inline-form"><div class="field"><label for="a-camp">Nome campagna</label><input id="a-camp" name="campagna" value="${camp}" placeholder="es. instagram-dicembre"></div><button class="btn btn-small">Crea link</button></form>
        ${camp ? html`${[['', 'Generico'], ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['google', 'Google Ads'], ['whatsapp', 'WhatsApp'], ['email', 'Email']].map(([src, label], i) => html`
          <p class="copy-row"><span class="small">${label}</span> <input class="copy" id="camp-${i}" readonly value="${link}?utm_campaign=${encodeURIComponent(camp + (src ? '-' + src : ''))}"><button type="button" class="btn btn-small btn-outline" data-copy="camp-${i}">Copia</button></p>`)}
          <p class="help">Ogni richiesta arrivata da questi link viene registrata nel CRM con il nome della campagna.</p>` : html`<p class="help">Scrivi un nome (es. “promo-natale”) per ottenere un link diverso per ogni canale e vedere quale porta più richieste.</p>`}</details>
      ${byCampaign.length ? html`<h2>Risultati per campagna</h2><div class="table-wrap"><table class="table"><thead><tr><th>Campagna</th><th>Richieste prezzo</th><th>Richieste informazioni</th><th>Vendite</th></tr></thead><tbody>
        ${byCampaign.map((r) => html`<tr><td>${r.campaign}</td><td>${r.req}</td><td>${r.info}</td><td>${r.sales}</td></tr>`)}</tbody></table></div>` : ''}
      </section>
      <div class="btn-row">${postButton(ctx, `/admin/landing/${id}/duplica`, 'Duplica')}${postButton(ctx, `/admin/landing/${id}/elimina`, 'Elimina', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare la pagina promozionale?' })}</div>
      <form method="post" action="/admin/landing/${id}" enctype="multipart/form-data" class="form">${csrfField(ctx)}
        <div class="grid2">${input('title', 'Titolo', l.title, { required: true })}${input('slug', 'Indirizzo (slug)', l.slug)}
        ${select('template', 'Modello', Object.entries(LANDING_TEMPLATES), l.template)}${select('course_id', 'Corso collegato', [['', 'Nessuno'], ...courses.map((c) => [c.id, c.title])], l.course_id)}</div>
        ${input('subtitle', 'Sottotitolo', k.subtitle)}
        <fieldset class="lp-opts"><legend>Pubblicazione</legend>
          <p class="help">L'interruttore in alto pubblica o disattiva la pagina promozionale subito. Se vuoi, imposta anche le date: fuori da queste date la pagina si spegne da sola, anche se l'interruttore è su “Pubblicata”.</p>
          <div class="grid2">${input('online_from', 'Pubblicazione dal (facoltativo)', dateTimeInput(l.online_from), { type: 'datetime-local' })}${input('online_until', 'Pubblicazione fino al (facoltativo)', dateTimeInput(l.online_until), { type: 'datetime-local' })}</div>
          ${select('offline_mode', 'Quando non è attiva, chi apre il link…', Object.entries(OFFLINE_MODES), k.offline_mode || 'messaggio')}
          <div class="grid2">${input('offline_title', 'Titolo del messaggio a pagina disattivata', k.offline_title, { attrs: 'placeholder="Questa offerta non è più attiva"' })}${input('offline_text', 'Testo del messaggio a pagina disattivata', k.offline_text, { attrs: 'placeholder="Scopri i corsi dell’Academy oppure prenota una consulenza gratuita…"' })}</div>
          ${checkbox('noindex', 'Non mostrare questa pagina promozionale su Google (consigliato per offerte riservate e pubblicità)', k.noindex === true)}
        </fieldset>
        <fieldset class="lp-opts"><legend>Aspetto</legend>
          <div class="grid2">${select('accent', 'Colore principale', Object.entries(LANDING_ACCENTS), k.accent || 'rosa')}${select('hero', 'Apertura della pagina (serve una copertina)', Object.entries(LANDING_HEROES), k.hero || 'centrato')}</div>
          ${checkbox('minimal', 'Pagina senza menu del sito (consigliata per le pubblicità: la visitatrice resta concentrata sull’offerta)', k.minimal === true)}
          ${checkbox('sticky_cta', 'Pulsante principale sempre visibile in basso da telefono', k.sticky_cta !== false)}
        </fieldset>
        <fieldset class="lp-opts"><legend>Struttura della pagina</legend>
          <p class="help">Scegli quali sezioni mostrare e in che ordine (numero più basso = più in alto). Una sezione compare solo se ha contenuto.</p>
          <div class="table-wrap"><table class="table lp-struct"><thead><tr><th>Sezione</th><th>Mostra</th><th>Ordine</th></tr></thead><tbody>
          ${sectionOrder(k).map((key, i) => { const label = LANDING_SECTIONS.find(([x]) => x === key)[1]; const name = SECTION_FLAGS[key] || `show_sec_${key}`; return html`<tr><td>${label}</td>
            <td><input type="checkbox" name="${name}" value="1" aria-label="Mostra ${label}" ${sectionVisible(k, key) ? raw('checked') : ''}></td>
            <td><input type="number" name="ord_${key}" value="${i + 1}" min="1" max="99" class="input-narrow" aria-label="Ordine di ${label}"></td></tr>`; })}
          </tbody></table></div>
        </fieldset>
        <fieldset class="lp-opts"><legend>Anteprima quando condividi il link</legend>
          <p class="help">È quello che si vede su WhatsApp, Facebook e Telegram quando invii il link. Se lasci vuoto si usano titolo, sottotitolo e copertina.</p>
          ${input('share_title', 'Titolo dell’anteprima', k.share_title, { attrs: `placeholder="${l.title}"` })}${input('share_text', 'Testo dell’anteprima', k.share_text, { attrs: 'placeholder="Una frase che invogli ad aprire"' })}
          <div class="field"><label for="a-shimg">Immagine dell’anteprima (consigliata orizzontale, 1200×630)</label>${k.share_image_id ? html`<img class="thumb" src="/file/${k.share_image_id}" alt=""> ${checkbox('remove_share_image', 'Rimuovi', false)}` : ''}<input id="a-shimg" type="file" name="share_image" accept="image/*"></div>
        </fieldset>
        <div class="field"><label for="a-cover">Copertina</label>${l.cover_file_id ? html`<img class="thumb" src="/file/${l.cover_file_id}" alt=""> ${checkbox('remove_cover', 'Rimuovi', false)}` : ''}<input id="a-cover" type="file" name="cover" accept="image/*"></div>
        <fieldset><legend>Video</legend><p class="help">Link YouTube (anche non in elenco) o Vimeo. Lascia vuoto per non mostrare.</p>
          ${input('videos_title', 'Titolo della sezione video', k.videos_title, { attrs: `placeholder="${LANDING_HEADINGS.videos_title}"` })}
          ${videos.map((v, i) => html`<div class="grid2">${input(`video_url_${i}`, `Video ${i + 1}`, v.url, { type: 'url' })}${input(`video_title_${i}`, 'Titolo del video (facoltativo)', v.title)}</div>`)}
          <input type="hidden" name="videos_count" value="${videos.length}"></fieldset>
        ${textarea('description', 'Descrizione', k.description, { rows: 5 })}${textarea('benefits', 'Benefici (uno per riga)', k.benefits)}
        ${textarea('program', 'Programma (una voce per riga)', k.program)}${textarea('results', 'Risultati attesi (uno per riga)', k.results)}
        ${textarea('teacher_text', 'Testo docente (vuoto = biografia dalle impostazioni)', k.teacher_text)}
        <h3>Galleria</h3><div class="thumbs">${(k.gallery || []).map((g) => html`<label class="thumb-item"><img class="thumb" src="/file/${g.id}" alt=""><span><input type="checkbox" name="remove_gallery[]" value="${g.id}"> rimuovi</span></label>`)}</div>
        <div class="field"><label for="a-g">Aggiungi immagine</label><input id="a-g" type="file" name="gallery_new" accept="image/*"></div>
        <div class="grid2"><div class="field"><label for="a-b1">Foto prima (autorizzata)</label><input id="a-b1" type="file" name="ba_before" accept="image/*"></div><div class="field"><label for="a-b2">Foto dopo</label><input id="a-b2" type="file" name="ba_after" accept="image/*"></div></div>
        ${(k.before_after || []).length ? html`<div class="thumbs">${(k.before_after || []).map((p, i) => html`<div class="thumb-item"><img class="thumb" src="/file/${p.before}" alt="Prima"><img class="thumb" src="/file/${p.after}" alt="Dopo"><span><input type="checkbox" name="remove_ba[]" value="${i}"> rimuovi</span></div>`)}</div>` : ''}
        <h3>FAQ</h3>${faq.map((f, i) => html`<div class="grid2">${input(`faq_q_${i}`, `Domanda ${i + 1}`, f.q || '')}${input(`faq_a_${i}`, 'Risposta', f.a || '')}</div>`)}<input type="hidden" name="faq_count" value="${faq.length}">
        <fieldset id="sezioni"><legend>Sezioni personalizzate</legend>
          <p class="help">Ogni sezione può avere titolo, testo, un'immagine, un video e un pulsante che porta dove vuoi: alla pagina o al prezzo di un corso, alla consulenza, a WhatsApp, al modulo della pagina o a un link esterno. Le sezioni vuote non compaiono. L'ordine segue il numero.</p>
          ${blocks.map((bl, i) => html`<div class="block-editor"><h3>Sezione ${i + 1}${bl.title ? ` – ${bl.title}` : ''}</h3>
            <div class="grid2">${input(`bl_title_${i}`, 'Titolo', bl.title)}${input(`bl_pos_${i}`, 'Ordine', bl.pos ?? i + 1, { type: 'number' })}</div>
            ${textarea(`bl_text_${i}`, 'Testo', bl.text, { rows: 4 })}
            <div class="grid2"><div class="field"><label for="a-blimg-${i}">Immagine</label>${bl.image_id ? html`<img class="thumb" src="/file/${bl.image_id}" alt=""> ${checkbox(`bl_rmimg_${i}`, 'Rimuovi immagine', false)}` : ''}<input id="a-blimg-${i}" type="file" name="bl_image_${i}" accept="image/*"></div>
            ${select(`bl_layout_${i}`, 'Posizione immagine', [['img-left', 'Immagine a sinistra'], ['img-right', 'Immagine a destra'], ['full', 'Immagine grande sopra il testo']], bl.layout || 'img-left')}</div>
            ${input(`bl_video_${i}`, 'Video (YouTube/Vimeo, facoltativo)', bl.video_url, { type: 'url' })}
            <div class="grid2">${input(`bl_btn_${i}`, 'Testo del pulsante (vuoto = nessun pulsante)', bl.btn_label)}${select(`bl_target_${i}`, 'Il pulsante porta a', targets, bl.btn_target || '')}</div>
            ${input(`bl_url_${i}`, 'Link esterno (solo se hai scelto “Link esterno”, deve iniziare con https://)', bl.btn_url, { type: 'url' })}
            ${i < blocks.length - 1 ? checkbox(`bl_del_${i}`, 'Elimina questa sezione', false) : ''}</div>`)}
          <input type="hidden" name="blocks_count" value="${blocks.length}"></fieldset>
        <fieldset><legend>Corsi in vetrina</legend><p class="help">Scegli i corsi da mostrare con i pulsanti “Programma e dettagli” e “Vedi il prezzo”. Il prezzo resta riservato fino all’invio del modulo. Sono visibili solo i corsi pubblicati.</p>
          ${input('courses_title', 'Titolo della sezione', k.courses_title, { attrs: `placeholder="${LANDING_HEADINGS.courses_title}"` })}
          ${courses.map((c) => checkbox(`sc_${c.id}`, c.title, (k.courses || []).map(Number).includes(Number(c.id))))}</fieldset>
        <details class="edit-box"><summary>Titoli e testi delle sezioni (facoltativi)</summary>
          <p class="help">Lascia vuoto per usare il testo suggerito, indicato in grigio dentro ogni campo.</p>
          ${HEADING_FIELDS.map(([key, label, long]) => html`<div class="field"><label for="a-${key}">${label}</label>${long
    ? html`<textarea id="a-${key}" name="${key}" rows="2" placeholder="${LANDING_HEADINGS[key]}">${k[key] || ''}</textarea>`
    : html`<input id="a-${key}" name="${key}" value="${k[key] || ''}" placeholder="${LANDING_HEADINGS[key]}">`}</div>`)}
        </details>
        <h3>Pulsanti e contatti</h3>
        ${select('cta_target', 'Il pulsante principale porta a', [['prezzo', 'Sblocco del prezzo del corso collegato (consigliato)'], ['corso', 'Pagina del corso collegato']], k.cta_target || 'prezzo')}<div class="grid2">${input('cta_label', 'Testo del pulsante principale', k.cta_label, { attrs: 'placeholder="Vedi il prezzo"' })}${input('final_title', 'Titolo della fascia finale', k.final_title, { attrs: `placeholder="${LANDING_HEADINGS.final_title}"` })}</div>
        ${input('form_title', 'Titolo del modulo', k.form_title, { attrs: `placeholder="${LANDING_HEADINGS.form_title}"` })}
        <div class="grid2">${input('call_label', 'Testo pulsante consulenza', k.call_label, { attrs: 'placeholder="Prenota una consulenza gratuita"' })}${input('whatsapp_label', 'Testo pulsante WhatsApp', k.whatsapp_label, { attrs: 'placeholder="Scrivici su WhatsApp"' })}</div>
        <p class="help">Senza corso collegato (es. trattamenti del centro benessere) il modulo diventa “Richiedi informazioni” e le richieste arrivano nel CRM con questa pagina promozionale come provenienza.</p>
        ${checkbox('show_call', 'Pulsante “Prenota una consulenza gratuita”', k.show_call !== false)}${checkbox('show_whatsapp', 'Pulsante WhatsApp (numero da Impostazioni)', k.show_whatsapp)}
        <fieldset><legend>Prezzo promozionale riservato</legend><p class="help">Visibile solo dopo l'invio del modulo dalla pagina promozionale. Se vuoto vale il prezzo del corso.</p>
          <div class="grid2">${money('promo_price', 'Prezzo promozionale', l.promo_price_cents)}${input('promo_ends_at', 'Scadenza offerta', dateTimeInput(l.promo_ends_at), { type: 'datetime-local' })}</div>
          ${checkbox('show_deadline', 'Mostra nella pagina la data di scadenza dell\'offerta (solo la data, mai il prezzo)', k.show_deadline)}</fieldset>
        <button class="btn">Salva</button></form>` }));
  });

  router.post('/admin/landing/:id', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Pagina promozionale non trovata.');
    const promo = parseEuroToCents(b.promo_price);
    if (Number.isNaN(promo)) { ctx.flashNext('Prezzo non valido.', 'err'); return ctx.redirect(`/admin/landing/${id}`); }
    const maxBytes = config.maxUploadBytes; const k = l.content || {};
    let cover = b.remove_cover === '1' ? null : l.cover_file_id;
    if (ctx.files.cover) cover = await saveUpload(db, ctx.files.cover, { isPublic: true, kind: 'image', maxBytes });
    const rm = new Set((b.remove_gallery || []).map(Number));
    const gallery = (k.gallery || []).filter((g) => !rm.has(g.id));
    if (ctx.files.gallery_new) gallery.push({ id: await saveUpload(db, ctx.files.gallery_new, { isPublic: true, kind: 'image', maxBytes }) });
    const rmBa = new Set((b.remove_ba || []).map(Number));
    let ba = (k.before_after || []).filter((_, i) => !rmBa.has(i));
    if (ctx.files.ba_before && ctx.files.ba_after) ba = [...ba, { before: await saveUpload(db, ctx.files.ba_before, { isPublic: true, kind: 'image', maxBytes }), after: await saveUpload(db, ctx.files.ba_after, { isPublic: true, kind: 'image', maxBytes }) }];
    const faq = [];
    for (let i = 0; i < Math.min(50, int(b.faq_count) || 0); i++) { const q = str(b[`faq_q_${i}`], 300); const a = str(b[`faq_a_${i}`], 2000); if (q && a) faq.push({ q, a }); }
    const videos = [];
    for (let i = 0; i < Math.min(8, int(b.videos_count) || 0); i++) { const u = str(b[`video_url_${i}`], 500); if (u) videos.push({ url: u, title: str(b[`video_title_${i}`], 150) }); }
    const oldBlocks = k.blocks || []; const blocks = [];
    const validTarget = (t) => ['', 'prezzo_collegato', 'modulo', 'call', 'whatsapp', 'catalogo', 'url'].includes(t) || /^(corso|prezzo):\d+$/.test(t);
    for (let i = 0; i < Math.min(10, int(b.blocks_count) || 0); i++) {
      if (b[`bl_del_${i}`] === '1') continue;
      let image = b[`bl_rmimg_${i}`] === '1' ? null : (oldBlocks[i]?.image_id || null);
      if (ctx.files[`bl_image_${i}`]) image = await saveUpload(db, ctx.files[`bl_image_${i}`], { isPublic: true, kind: 'image', maxBytes });
      const target = validTarget(String(b[`bl_target_${i}`] || '')) ? String(b[`bl_target_${i}`] || '') : '';
      const url = str(b[`bl_url_${i}`], 500);
      if (target === 'url' && !/^https:\/\//.test(url)) { ctx.flashNext(`Sezione ${i + 1}: il link esterno deve iniziare con https://`, 'err'); return ctx.redirect(`/admin/landing/${id}#sezioni`); }
      const blk = { title: str(b[`bl_title_${i}`], 150), text: str(b[`bl_text_${i}`], 10000), image_id: image, layout: ['img-left', 'img-right', 'full'].includes(b[`bl_layout_${i}`]) ? b[`bl_layout_${i}`] : 'img-left',
        video_url: str(b[`bl_video_${i}`], 500), btn_label: str(b[`bl_btn_${i}`], 60), btn_target: target, btn_url: target === 'url' ? url : '', pos: int(b[`bl_pos_${i}`]) ?? i + 1 };
      if (blk.title || blk.text || blk.image_id || blk.video_url) blocks.push(blk);
    }
    blocks.sort((x, y) => x.pos - y.pos).forEach((x, i) => { x.pos = i + 1; });
    let shareImg = b.remove_share_image === '1' ? null : (k.share_image_id || null);
    if (ctx.files.share_image) shareImg = await saveUpload(db, ctx.files.share_image, { isPublic: true, kind: 'image', maxBytes });
    const defaultOrder = LANDING_SECTIONS.map(([x]) => x);
    const hasStruct = b.ord_description !== undefined; // il modulo completo invia sempre la tabella della struttura
    const order = !hasStruct ? sectionOrder(k) : [...defaultOrder].sort((x, y) => ((int(b[`ord_${x}`]) ?? 99) - (int(b[`ord_${y}`]) ?? 99)) || (defaultOrder.indexOf(x) - defaultOrder.indexOf(y)));
    const hidden = !hasStruct ? (k.hidden || []) : defaultOrder.filter((x) => !SECTION_FLAGS[x] && b[`show_sec_${x}`] !== '1');
    const options = { order, hidden, accent: LANDING_ACCENTS[b.accent] ? b.accent : (k.accent || 'rosa'), hero: LANDING_HEROES[b.hero] ? b.hero : (k.hero || 'centrato'), minimal: b.minimal === '1', sticky_cta: hasStruct ? b.sticky_cta === '1' : k.sticky_cta !== false,
      noindex: b.noindex === '1', offline_mode: OFFLINE_MODES[b.offline_mode] ? b.offline_mode : (k.offline_mode || 'messaggio'), offline_title: str(b.offline_title, 150), offline_text: str(b.offline_text, 1000),
      share_title: str(b.share_title, 150), share_text: str(b.share_text, 300), share_image_id: shareImg };
    const showcase = Object.keys(b).map((x) => /^sc_(\d+)$/.exec(x)).filter(Boolean).map((m) => Number(m[1]));
    const content = { ...options, subtitle: str(b.subtitle, 300), video_url: '', videos, videos_title: str(b.videos_title, 150), blocks, courses: showcase, courses_title: str(b.courses_title, 150),
      cta_target: b.cta_target === 'corso' ? 'corso' : 'prezzo',
      ...Object.fromEntries(HEADING_FIELDS.map(([key, , long]) => [key, str(b[key], long ? 600 : 120)])), description: str(b.description, 20000), benefits: str(b.benefits, 5000), program: str(b.program, 10000),
      results: str(b.results, 5000), show_teacher: b.show_teacher === '1', teacher_text: str(b.teacher_text, 5000), gallery, before_after: ba, faq,
      show_form: b.show_form === '1', form_title: str(b.form_title, 80), call_label: str(b.call_label, 60), whatsapp_label: str(b.whatsapp_label, 60), show_deadline: b.show_deadline === '1', cta_label: str(b.cta_label, 60), final_title: str(b.final_title, 150), show_call: b.show_call === '1', show_whatsapp: b.show_whatsapp === '1', show_reviews: b.show_reviews === '1' };
    const from = b.online_from ? await romeLocalToDate(b.online_from) : null; const until = b.online_until ? await romeLocalToDate(b.online_until) : null;
    if (from && until && until <= from) { ctx.flashNext('La data di fine deve essere successiva a quella di inizio.', 'err'); return ctx.redirect(`/admin/landing/${id}`); }
    await db.query('UPDATE landings SET online_from = $2, online_until = $3 WHERE id = $1', [id, from, until]);
    await db.query(`UPDATE landings SET title=$2, slug=$3, template=$4, course_id=$5, content=$6, cover_file_id=$7, promo_price_cents=$8, promo_ends_at=$9, updated_at=now() WHERE id=$1`,
      [id, str(b.title, 150) || l.title, await uniqueSlug(str(b.slug, 80) || b.title, id), LANDING_TEMPLATES[b.template] ? b.template : l.template, int(b.course_id), content, cover, promo,
        b.promo_ends_at ? await romeLocalToDate(b.promo_ends_at) : null]);
    ctx.flashNext('Pagina promozionale salvata.'); ctx.redirect(`/admin/landing/${id}`);
  });

  router.get('/admin/landing/:id/anteprima', A, async (ctx) => {
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [idParam(ctx)])).rows[0];
    if (!l) throw new HttpError(404, 'Pagina promozionale non trovata.');
    const course = l.course_id ? (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1`, [l.course_id])).rows[0] : null;
    ctx.html(await renderLanding(ctx, db, l, course, { preview: true }));
  });
  router.post('/admin/landing/:id/stato', A, async (ctx) => {
    const s = STATUS[ctx.body.status] ? ctx.body.status : 'draft';
    await db.query('UPDATE landings SET status = $2, updated_at = now() WHERE id = $1', [idParam(ctx), s]);
    const back = String(ctx.body.back || '') === '/admin/landing' ? '/admin/landing' : `/admin/landing/${idParam(ctx)}`;
    ctx.flashNext(s === 'published' ? 'Pagina promozionale pubblicata: il link è attivo.' : 'Pagina promozionale disattivata: chi apre il link vede il messaggio o la pagina che hai scelto.'); ctx.redirect(back);
  });
  router.post('/admin/landing/:id/duplica', A, async (ctx) => {
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [idParam(ctx)])).rows[0];
    if (!l) throw new HttpError(404, 'Pagina promozionale non trovata.');
    const r = await db.query(`INSERT INTO landings(slug, template, course_id, title, content, cover_file_id, promo_price_cents, promo_ends_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [await uniqueSlug(l.slug + '-copia'), l.template, l.course_id, l.title + ' (copia)', l.content, l.cover_file_id, l.promo_price_cents, l.promo_ends_at]);
    ctx.flashNext('Pagina promozionale duplicata come bozza.'); ctx.redirect(`/admin/landing/${r.rows[0].id}`);
  });
  router.post('/admin/landing/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM landings WHERE id = $1', [idParam(ctx)]); ctx.redirect('/admin/landing'); });
}
