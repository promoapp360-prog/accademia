import { HttpError } from '../../http/core.js';
import { html, raw, parseEuroToCents } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin } from '../../services/auth.js';
import { renderLanding, LANDING_TEMPLATES } from '../../views/landing.js';
import { PUBLIC_COURSE_COLS } from '../public.js';
import { int, str, idParam, input, textarea, select, checkbox, money, postButton, saveUpload, dateTimeInput } from './common.js';
import { slugify } from './courses.js';
import { romeLocalToDate } from './crm.js';

const STATUS = { draft: 'Bozza', published: 'Pubblicata', disabled: 'Disattivata' };

export function registerLandingRoutes(router, { db, config }) {
  const A = requireAdmin;

  async function uniqueSlug(base, exceptId = 0) {
    let s = slugify(base); let i = 2;
    while ((await db.query('SELECT 1 FROM landings WHERE slug = $1 AND id <> $2', [s, exceptId])).rows.length) s = `${slugify(base)}-${i++}`;
    return s;
  }

  router.get('/admin/landing', A, async (ctx) => {
    const rows = (await db.query(`SELECT l.id, l.slug, l.title, l.template, l.status, l.views, l.clicks, c.title AS course,
      (SELECT count(*) FROM contact_events e WHERE e.landing_id = l.id AND e.kind = 'price_request')::int AS requests,
      (SELECT count(DISTINCT o.id) FROM orders o JOIN contact_events e ON e.contact_id = o.contact_id AND e.landing_id = l.id AND e.kind = 'price_request'
        WHERE o.status = 'paid' AND NOT o.simulated AND o.course_id = l.course_id)::int AS sales
      FROM landings l LEFT JOIN courses c ON c.id = l.course_id ORDER BY l.created_at DESC`)).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Landing page', body: html`
      <h2>Crea nuova landing</h2>
      <form method="post" action="/admin/landing/nuova" class="form">${csrfField(ctx)}<div class="grid2">${input('title', 'Titolo', '', { required: true })}
        ${select('course_id', 'Corso collegato', [['', 'Nessuno'], ...courses.map((c) => [c.id, c.title])], '')}</div>
        <fieldset><legend>Modello</legend>${Object.entries(LANDING_TEMPLATES).map(([k, v], i) => html`<div class="check"><input type="radio" id="t-${k}" name="template" value="${k}" ${i === 0 ? raw('checked') : ''}><label for="t-${k}">${v}</label></div>`)}</fieldset>
        <button class="btn btn-small">Crea bozza</button></form>
      <h2>Le tue landing</h2>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Titolo</th><th>Corso</th><th>Stato</th><th>Visite</th><th>Clic</th><th>Richieste prezzo</th><th>Vendite</th><th>Conversione</th></tr></thead><tbody>
      ${rows.map((l) => html`<tr><td><a href="/admin/landing/${l.id}">${l.title}</a><br><span class="small">/l/${l.slug}</span></td><td>${l.course || '—'}</td><td>${STATUS[l.status]}</td>
        <td>${l.views}</td><td class="small">${Object.values(l.clicks || {}).reduce((a, b) => a + b, 0)}${Object.keys(l.clicks || {}).length ? html`<br>${Object.entries(l.clicks).map(([k, v]) => `${k} ${v}`).join(' · ')}` : ''}</td><td>${l.requests}</td><td>${l.sales}</td><td>${l.views ? `${((l.requests / l.views) * 100).toFixed(1)}%` : '—'}</td></tr>`)}</tbody></table></div>
        <p class="help">Le visite contano le aperture della pagina (anche ripetute). Le richieste prezzo sono i moduli inviati dalla landing; le vendite sono ordini pagati (non simulati) del corso collegato da persone che hanno chiesto il prezzo dalla landing.</p>` : html`<p class="empty">Nessuna landing.</p>`}` }));
  });

  router.post('/admin/landing/nuova', A, async (ctx) => {
    const title = str(ctx.body.title, 150); if (!title) return ctx.redirect('/admin/landing');
    const tpl = LANDING_TEMPLATES[ctx.body.template] ? ctx.body.template : 'elegante';
    const r = await db.query(`INSERT INTO landings(slug, template, course_id, title, content) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [await uniqueSlug(title), tpl, int(ctx.body.course_id), title, { show_call: true, show_whatsapp: true, show_reviews: true, show_teacher: true, show_form: true }]);
    ctx.redirect(`/admin/landing/${r.rows[0].id}`);
  });

  router.get('/admin/landing/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Landing non trovata.');
    const k = l.content || {};
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    const faq = [...(k.faq || []), {}, {}, {}];
    const base = config.publicBaseUrl || '';
    ctx.html(adminLayout(ctx, { title: l.title, body: html`<p><a href="/admin/landing">← Landing</a></p>
      <p>Stato: <strong>${STATUS[l.status]}</strong> · Link: <input class="copy" readonly value="${base}/l/${l.slug}" aria-label="Link della landing"> · <a href="/admin/landing/${id}/anteprima" target="_blank">Anteprima ↗</a></p>
      <p class="help">Per le campagne aggiungi al link <code>?utm_campaign=nome-campagna</code>: la campagna verrà registrata nel CRM con il contatto.</p>
      <div class="btn-row">${l.status !== 'published' ? postButton(ctx, `/admin/landing/${id}/stato`, 'Pubblica', { cls: 'btn btn-small', hidden: { status: 'published' } }) : postButton(ctx, `/admin/landing/${id}/stato`, 'Disattiva', { hidden: { status: 'disabled' } })}
        ${postButton(ctx, `/admin/landing/${id}/duplica`, 'Duplica')}${postButton(ctx, `/admin/landing/${id}/elimina`, 'Elimina', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare la landing?' })}</div>
      <form method="post" action="/admin/landing/${id}" enctype="multipart/form-data" class="form">${csrfField(ctx)}
        <div class="grid2">${input('title', 'Titolo', l.title, { required: true })}${input('slug', 'Indirizzo (slug)', l.slug)}
        ${select('template', 'Modello', Object.entries(LANDING_TEMPLATES), l.template)}${select('course_id', 'Corso collegato', [['', 'Nessuno'], ...courses.map((c) => [c.id, c.title])], l.course_id)}</div>
        ${input('subtitle', 'Sottotitolo', k.subtitle)}
        <div class="field"><label for="a-cover">Copertina</label>${l.cover_file_id ? html`<img class="thumb" src="/file/${l.cover_file_id}" alt=""> ${checkbox('remove_cover', 'Rimuovi', false)}` : ''}<input id="a-cover" type="file" name="cover" accept="image/*"></div>
        ${input('video_url', 'Video (YouTube/Vimeo)', k.video_url, { type: 'url' })}
        ${textarea('description', 'Descrizione', k.description, { rows: 5 })}${textarea('benefits', 'Benefici (uno per riga)', k.benefits)}
        ${textarea('program', 'Programma (una voce per riga)', k.program)}${textarea('results', 'Risultati attesi (uno per riga)', k.results)}
        ${checkbox('show_teacher', 'Mostra presentazione docente', k.show_teacher)}${textarea('teacher_text', 'Testo docente (vuoto = biografia dalle impostazioni)', k.teacher_text)}
        <h3>Galleria</h3><div class="thumbs">${(k.gallery || []).map((g) => html`<label class="thumb-item"><img class="thumb" src="/file/${g.id}" alt=""><span><input type="checkbox" name="remove_gallery[]" value="${g.id}"> rimuovi</span></label>`)}</div>
        <div class="field"><label for="a-g">Aggiungi immagine</label><input id="a-g" type="file" name="gallery_new" accept="image/*"></div>
        <div class="grid2"><div class="field"><label for="a-b1">Foto prima (autorizzata)</label><input id="a-b1" type="file" name="ba_before" accept="image/*"></div><div class="field"><label for="a-b2">Foto dopo</label><input id="a-b2" type="file" name="ba_after" accept="image/*"></div></div>
        ${(k.before_after || []).length ? html`<p class="small">${(k.before_after || []).length} coppie prima/dopo presenti ${checkbox('clear_ba', 'rimuovi tutte', false)}</p>` : ''}
        <h3>FAQ</h3>${faq.map((f, i) => html`<div class="grid2">${input(`faq_q_${i}`, `Domanda ${i + 1}`, f.q || '')}${input(`faq_a_${i}`, 'Risposta', f.a || '')}</div>`)}<input type="hidden" name="faq_count" value="${faq.length}">
        <h3>Pulsanti e contatti</h3><div class="grid2">${input('cta_label', 'Testo pulsante prezzo', k.cta_label || 'Scopri il prezzo')}${input('final_title', 'Titolo fascia finale (modello Essenziale)', k.final_title)}</div>
        ${checkbox('show_form', 'Mostra il modulo “Scopri il prezzo” direttamente nella pagina', k.show_form)}${input('form_title', 'Titolo del modulo', k.form_title || 'Scopri il prezzo')}
        ${checkbox('show_call', 'Pulsante “Prenota una call gratuita”', k.show_call !== false)}${checkbox('show_whatsapp', 'Pulsante WhatsApp (numero da Impostazioni)', k.show_whatsapp)}${checkbox('show_reviews', 'Mostra recensioni autorizzate del corso', k.show_reviews)}
        <fieldset><legend>Prezzo promozionale riservato</legend><p class="help">Visibile solo dopo l'invio del modulo dalla landing. Se vuoto vale il prezzo del corso.</p>
          <div class="grid2">${money('promo_price', 'Prezzo promozionale', l.promo_price_cents)}${input('promo_ends_at', 'Scadenza offerta', dateTimeInput(l.promo_ends_at), { type: 'datetime-local' })}</div></fieldset>
        <button class="btn">Salva</button></form>` }));
  });

  router.post('/admin/landing/:id', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Landing non trovata.');
    const promo = parseEuroToCents(b.promo_price);
    if (Number.isNaN(promo)) { ctx.flashNext('Prezzo non valido.', 'err'); return ctx.redirect(`/admin/landing/${id}`); }
    const maxBytes = config.maxUploadBytes; const k = l.content || {};
    let cover = b.remove_cover === '1' ? null : l.cover_file_id;
    if (ctx.files.cover) cover = await saveUpload(db, ctx.files.cover, { isPublic: true, kind: 'image', maxBytes });
    const rm = new Set((b.remove_gallery || []).map(Number));
    const gallery = (k.gallery || []).filter((g) => !rm.has(g.id));
    if (ctx.files.gallery_new) gallery.push({ id: await saveUpload(db, ctx.files.gallery_new, { isPublic: true, kind: 'image', maxBytes }) });
    let ba = b.clear_ba === '1' ? [] : (k.before_after || []);
    if (ctx.files.ba_before && ctx.files.ba_after) ba = [...ba, { before: await saveUpload(db, ctx.files.ba_before, { isPublic: true, kind: 'image', maxBytes }), after: await saveUpload(db, ctx.files.ba_after, { isPublic: true, kind: 'image', maxBytes }) }];
    const faq = [];
    for (let i = 0; i < Math.min(50, int(b.faq_count) || 0); i++) { const q = str(b[`faq_q_${i}`], 300); const a = str(b[`faq_a_${i}`], 2000); if (q && a) faq.push({ q, a }); }
    const content = { subtitle: str(b.subtitle, 300), video_url: str(b.video_url, 500), description: str(b.description, 20000), benefits: str(b.benefits, 5000), program: str(b.program, 10000),
      results: str(b.results, 5000), show_teacher: b.show_teacher === '1', teacher_text: str(b.teacher_text, 5000), gallery, before_after: ba, faq,
      show_form: b.show_form === '1', form_title: str(b.form_title, 80), cta_label: str(b.cta_label, 60), final_title: str(b.final_title, 150), show_call: b.show_call === '1', show_whatsapp: b.show_whatsapp === '1', show_reviews: b.show_reviews === '1' };
    await db.query(`UPDATE landings SET title=$2, slug=$3, template=$4, course_id=$5, content=$6, cover_file_id=$7, promo_price_cents=$8, promo_ends_at=$9, updated_at=now() WHERE id=$1`,
      [id, str(b.title, 150) || l.title, await uniqueSlug(str(b.slug, 80) || b.title, id), LANDING_TEMPLATES[b.template] ? b.template : l.template, int(b.course_id), content, cover, promo,
        b.promo_ends_at ? await romeLocalToDate(b.promo_ends_at) : null]);
    ctx.flashNext('Landing salvata.'); ctx.redirect(`/admin/landing/${id}`);
  });

  router.get('/admin/landing/:id/anteprima', A, async (ctx) => {
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [idParam(ctx)])).rows[0];
    if (!l) throw new HttpError(404, 'Landing non trovata.');
    const course = l.course_id ? (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1`, [l.course_id])).rows[0] : null;
    ctx.html(await renderLanding(ctx, db, l, course, { preview: true }));
  });
  router.post('/admin/landing/:id/stato', A, async (ctx) => {
    const s = STATUS[ctx.body.status] ? ctx.body.status : 'draft';
    await db.query('UPDATE landings SET status = $2, updated_at = now() WHERE id = $1', [idParam(ctx), s]);
    ctx.flashNext(s === 'published' ? 'Landing pubblicata.' : 'Landing disattivata.'); ctx.redirect(`/admin/landing/${idParam(ctx)}`);
  });
  router.post('/admin/landing/:id/duplica', A, async (ctx) => {
    const l = (await db.query('SELECT * FROM landings WHERE id = $1', [idParam(ctx)])).rows[0];
    if (!l) throw new HttpError(404, 'Landing non trovata.');
    const r = await db.query(`INSERT INTO landings(slug, template, course_id, title, content, cover_file_id, promo_price_cents, promo_ends_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [await uniqueSlug(l.slug + '-copia'), l.template, l.course_id, l.title + ' (copia)', l.content, l.cover_file_id, l.promo_price_cents, l.promo_ends_at]);
    ctx.flashNext('Landing duplicata come bozza.'); ctx.redirect(`/admin/landing/${r.rows[0].id}`);
  });
  router.post('/admin/landing/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM landings WHERE id = $1', [idParam(ctx)]); ctx.redirect('/admin/landing'); });
}
