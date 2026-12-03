import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, euro, dateIt, parseEuroToCents, videoEmbed, videoBlock } from '../../views/html.js';
import { adminLayout, csrfField } from '../../views/layout.js';
import { requireAdmin } from '../../services/auth.js';
import { int, str, idParam, input, textarea, select, checkbox, money, postButton, saveUpload, dateTimeInput } from './common.js';
import { romeLocalToDate } from './crm.js';

const STATUS = [['draft', 'Bozza'], ['published', 'Pubblicato'], ['archived', 'Archiviato']];
const SALE_MODES = [['contact', 'Contatto personale dopo lo sblocco'], ['offer_link', 'Offerta individuale / link di pagamento'], ['online', 'Acquisto online (Stripe/PayPal o simulatore, se configurati)']];
const CERT_MODES = [['manual', 'Manuale (approvazione in gestionale)'], ['auto', 'Automatico al completamento'], ['disabled', 'Nessun attestato']];

export function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'pagina';
}

export function registerCourseRoutes(router, { db, config }) {
  const A = requireAdmin;
  const maxBytes = config.maxUploadBytes;

  router.get('/admin/corsi', A, async (ctx) => {
    const rows = (await db.query(`SELECT c.*, cat.name AS category,
      (SELECT count(*) FROM enrollments e WHERE e.course_id = c.id AND e.revoked_at IS NULL)::int AS students,
      (SELECT count(*) FROM orders o WHERE o.course_id = c.id AND o.status = 'paid')::int AS sold
      FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id ORDER BY c.position, c.id`)).rows;
    const cats = (await db.query('SELECT * FROM categories ORDER BY position, id')).rows;
    ctx.html(adminLayout(ctx, { title: 'Corsi', body: html`
      <form method="post" action="/admin/corsi/nuovo" class="form inline-form">${csrfField(ctx)}${input('title', 'Nuovo corso', '', { required: true })}
        ${checkbox('is_bundle', 'È un pacchetto (include altri corsi)', false)}<button class="btn btn-small">Crea bozza</button></form>
      <form method="post" action="/admin/corsi/ordine">${csrfField(ctx)}
      <div class="table-wrap"><table class="table"><thead><tr><th>Ordine</th><th>Corso</th><th>Stato</th><th>Vendite</th><th>Prezzo listino</th><th>Allieve</th><th></th></tr></thead><tbody>
      ${rows.map((c) => html`<tr><td><input type="number" name="pos_${c.id}" value="${c.position}" class="narrow-input" aria-label="Posizione"></td>
        <td><a href="/admin/corsi/${c.id}">${c.title}</a>${c.is_bundle ? ' (pacchetto)' : ''}${c.category ? html`<br><span class="small">${c.category}</span>` : ''}</td>
        <td>${STATUS.find(([v]) => v === c.status)[1]}</td><td>${c.sales_open ? 'aperte' : 'sospese'} · venduti ${c.sold}</td><td>${c.list_price_cents !== null ? euro(c.list_price_cents) : html`<span class="badge warn">da definire</span>`}</td>
        <td>${c.students}</td><td class="actions"><a class="btn btn-small btn-outline" href="/admin/corsi/${c.id}/contenuti">Moduli e lezioni</a>
          <button class="btn btn-small btn-outline" form="qa-${c.id}" name="action" value="${c.status === 'published' ? 'draft' : 'publish'}">${c.status === 'published' ? 'Riporta in bozza' : 'Pubblica'}</button>
          <button class="btn btn-small btn-outline" form="qa-${c.id}" name="action" value="${c.sales_open ? 'suspend' : 'reopen'}">${c.sales_open ? 'Sospendi vendite' : 'Riapri vendite'}</button></td></tr>`)}</tbody></table></div>
      <button class="btn btn-small btn-outline">Salva ordine</button></form>
      ${rows.map((c) => html`<form id="qa-${c.id}" method="post" action="/admin/corsi/${c.id}/rapido" hidden>${csrfField(ctx)}</form>`)}
      <h2>Categorie</h2>
      ${cats.length ? html`<form method="post" action="/admin/categorie/salva" class="form">${csrfField(ctx)}${cats.map((c) => html`<div class="grid3"><input type="number" class="narrow-input" name="pos_${c.id}" value="${c.position}" aria-label="Ordine"><input name="name_${c.id}" value="${c.name}" aria-label="Nome categoria">
        <button class="btn btn-small btn-danger" form="delcat-${c.id}">Elimina</button></div>`)}<button class="btn btn-small btn-outline">Salva categorie</button></form>
        ${cats.map((c) => html`<form id="delcat-${c.id}" method="post" action="/admin/categorie/${c.id}/elimina" data-confirm="Eliminare la categoria? I corsi restano senza categoria." hidden>${csrfField(ctx)}</form>`)}` : html`<p class="small">Nessuna categoria. Le categorie raggruppano i corsi nel catalogo pubblico.</p>`}
      <form method="post" action="/admin/categorie" class="form inline-form">${csrfField(ctx)}${input('name', 'Nuova categoria', '')}<button class="btn btn-small">Aggiungi</button></form>` }));
  });

  router.post('/admin/categorie', A, async (ctx) => { const n = str(ctx.body.name, 80); if (n) await db.query('INSERT INTO categories(name) VALUES ($1)', [n]); ctx.redirect('/admin/corsi'); });
  router.post('/admin/categorie/salva', A, async (ctx) => {
    for (const [k, v] of Object.entries(ctx.body)) {
      const m = /^name_(\d+)$/.exec(k);
      if (m && str(v, 80)) await db.query('UPDATE categories SET name = $2, position = COALESCE($3, position) WHERE id = $1', [+m[1], str(v, 80), int(ctx.body[`pos_${m[1]}`])]);
    }
    ctx.flashNext('Categorie aggiornate.'); ctx.redirect('/admin/corsi');
  });
  router.post('/admin/corsi/:id/rapido', A, async (ctx) => {
    const id = idParam(ctx); const a = ctx.body.action;
    const sql = { publish: `status = 'published'`, draft: `status = 'draft'`, suspend: 'sales_open = false', reopen: 'sales_open = true' }[a];
    if (!sql) throw new HttpError(400, 'Azione non valida.');
    await db.query(`UPDATE courses SET ${sql}, updated_at = now() WHERE id = $1`, [id]);
    ctx.flashNext({ publish: 'Corso pubblicato.', draft: 'Corso riportato in bozza.', suspend: 'Vendite sospese (gli accessi esistenti restano attivi).', reopen: 'Vendite riaperte.' }[a]);
    ctx.redirect('/admin/corsi');
  });
  router.post('/admin/categorie/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM categories WHERE id = $1', [idParam(ctx)]); ctx.redirect('/admin/corsi'); });

  router.post('/admin/corsi/ordine', A, async (ctx) => {
    for (const [k, v] of Object.entries(ctx.body)) { const m = /^pos_(\d+)$/.exec(k); if (m && int(v) !== null) await db.query('UPDATE courses SET position = $1 WHERE id = $2', [int(v), +m[1]]); }
    ctx.flashNext('Ordine aggiornato.'); ctx.redirect('/admin/corsi');
  });

  async function uniqueSlug(base, table = 'courses', exceptId = 0) {
    let s = slugify(base); let i = 2;
    while ((await db.query(`SELECT 1 FROM ${table} WHERE slug = $1 AND id <> $2`, [s, exceptId])).rows.length) s = `${slugify(base)}-${i++}`;
    return s;
  }
  router.post('/admin/corsi/nuovo', A, async (ctx) => {
    const title = str(ctx.body.title, 150); if (!title) return ctx.redirect('/admin/corsi');
    const pos = (await db.query('SELECT COALESCE(max(position),0)+1 AS p FROM courses')).rows[0].p;
    const r = await db.query(`INSERT INTO courses(slug, title, is_bundle, position) VALUES ($1,$2,$3,$4) RETURNING id`, [await uniqueSlug(title), title, ctx.body.is_bundle === '1', pos]);
    ctx.redirect(`/admin/corsi/${r.rows[0].id}`);
  });

  router.get('/admin/corsi/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const c = (await db.query('SELECT * FROM courses WHERE id = $1', [id])).rows[0];
    if (!c) throw new HttpError(404, 'Corso non trovato.');
    const cats = (await db.query('SELECT id, name FROM categories ORDER BY position, id')).rows;
    const others = (await db.query('SELECT id, title FROM courses WHERE id <> $1 AND NOT is_bundle ORDER BY position', [id])).rows;
    const included = new Set((await db.query('SELECT course_id FROM bundle_items WHERE bundle_id = $1', [id])).rows.map((r) => r.course_id));
    const faq = [...(c.faq || []), {}, {}, {}];
    const reviews = (await db.query('SELECT * FROM reviews WHERE course_id = $1 ORDER BY created_at DESC', [id])).rows;
    ctx.html(adminLayout(ctx, { title: c.title, body: html`<p><a href="/admin/corsi">${uiIcon('arrow-left')} Corsi</a> · ${c.status === 'published' ? html`<a href="/corsi/${c.slug}" target="_blank">Vedi pagina pubblica ${uiIcon('external-link', { size: 16 })}</a>` : 'non pubblicato'} · <a href="/admin/corsi/${id}/contenuti">Moduli e lezioni</a></p>
      <div class="btn-row">${postButton(ctx, `/admin/corsi/${id}/duplica`, 'Duplica corso')}${postButton(ctx, `/admin/corsi/${id}/elimina`, 'Elimina', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare il corso? Operazione possibile solo se non ci sono ordini collegati. Accessi, moduli e lezioni del corso verranno eliminati.' })}</div>
      <form method="post" action="/admin/corsi/${id}" enctype="multipart/form-data" class="form">${csrfField(ctx)}
      <fieldset><legend>Pubblicazione</legend><div class="grid2">
        ${select('status', 'Stato', STATUS, c.status)}${select('category_id', 'Categoria', [['', '—'], ...cats.map((x) => [x.id, x.name])], c.category_id)}</div>
        ${checkbox('sales_open', 'Vendite aperte (se sospese, gli accessi esistenti restano attivi)', c.sales_open)}${checkbox('featured', 'In evidenza in homepage', c.featured)}</fieldset>
      <fieldset><legend>Scheda pubblica</legend>
        ${input('title', 'Titolo', c.title, { required: true })}${input('slug', 'Indirizzo pagina (slug)', c.slug, { help: `/corsi/${c.slug}` })}
        ${input('subtitle', 'Sottotitolo', c.subtitle)}
        ${input('badge', 'Etichetta sulla card (facoltativa, es. “Più completo”, “Novità”)', c.badge)}
        <div class="field"><label for="a-cover">Copertina</label>${c.cover_file_id ? html`<img class="thumb" src="/file/${c.cover_file_id}" alt="Copertina attuale"> ${checkbox('remove_cover', 'Rimuovi copertina', false)}` : ''}<input id="a-cover" type="file" name="cover" accept="image/*"></div>
        ${textarea('description', 'Descrizione', c.description, { rows: 6 })}
        ${textarea('program', 'Programma (una voce per riga)', c.program, { rows: 6 })}
        ${textarea('duration', 'Durata', c.duration, { rows: 2 })}${textarea('objectives', 'Obiettivi (una voce per riga)', c.objectives)}
        ${textarea('audience', 'A chi è rivolto (una voce per riga)', c.audience)}${textarea('requirements', 'Requisiti (una voce per riga)', c.requirements)}
        ${textarea('materials', 'Materiali inclusi (una voce per riga)', c.materials)}${textarea('certificate_info', 'Attestato (testo pubblico)', c.certificate_info, { help: 'Non presentarlo come certificazione ufficiale se non verificata.' })}
        <h3>Galleria</h3><div class="thumbs">${(c.gallery || []).map((g) => html`<label class="thumb-item"><img class="thumb" src="/file/${g.id}" alt=""><span><input type="checkbox" name="remove_gallery[]" value="${g.id}"> rimuovi</span></label>`)}</div>
        <div class="field"><label for="a-gallery">Aggiungi immagine alla galleria</label><input id="a-gallery" type="file" name="gallery_new" accept="image/*"></div>
        <h3>Prima / dopo (solo foto autorizzate)</h3><div class="thumbs">${(c.before_after || []).map((p, i) => html`<div class="thumb-item"><img class="thumb" src="/file/${p.before}" alt="Prima"><img class="thumb" src="/file/${p.after}" alt="Dopo"><span>${p.caption || ''} <input type="checkbox" name="remove_ba[]" value="${i}"> rimuovi</span></div>`)}</div>
        <div class="grid2"><div class="field"><label for="a-ba1">Foto prima</label><input id="a-ba1" type="file" name="ba_before" accept="image/*"></div><div class="field"><label for="a-ba2">Foto dopo</label><input id="a-ba2" type="file" name="ba_after" accept="image/*"></div></div>
        ${input('ba_caption', 'Didascalia prima/dopo', '')}
        <h3>FAQ</h3>${faq.map((f, i) => html`<div class="grid2">${input(`faq_q_${i}`, `Domanda ${i + 1}`, f.q || '')}${input(`faq_a_${i}`, 'Risposta', f.a || '')}</div>`)}
        <input type="hidden" name="faq_count" value="${faq.length}">
      </fieldset>
      <fieldset><legend>Video riservato alle allieve</legend>
        ${input('video_url', 'Link YouTube o Vimeo', c.video_url, { type: 'url', help: 'Il video appare nell’area protetta del corso, dopo l’accesso dell’allieva. Incolla qui il link, anche YouTube Shorts o non in elenco, e salva. Per tornare senza video, svuota il campo. Nota: chi possiede il link di un video YouTube non in elenco può comunque condividerlo.' })}
        ${c.video_url && videoEmbed(c.video_url) ? html`<details><summary>Anteprima del video salvato</summary>${videoBlock(c.video_url, `Anteprima: ${c.title}`)}</details>` : ''}
      </fieldset>
      ${c.is_bundle ? html`<fieldset><legend>Corsi inclusi nel pacchetto</legend>${others.map((o) => checkbox(`inc_${o.id}`, o.title, included.has(o.id)))}<p class="help">L'accesso al pacchetto abilita tutti i corsi inclusi.</p></fieldset>` : ''}
      <fieldset><legend>Prezzi riservati e vendita</legend>
        <p class="help">Questi dati non compaiono nelle pagine pubbliche: sono visibili solo dopo l’invio del modulo “Vedi il prezzo”.</p>
        <div class="grid2">${money('list_price', 'Prezzo di listino', c.list_price_cents)}${money('offer_price', 'Prezzo in offerta', c.offer_price_cents)}
        ${input('offer_ends_at', 'Fine offerta', dateTimeInput(c.offer_ends_at), { type: 'datetime-local' })}${input('price_note', 'Nota al prezzo (es. rateizzazione)', c.price_note)}
        ${select('sale_mode', 'Modalità dopo lo sblocco', SALE_MODES, c.sale_mode)}
        ${input('access_days', 'Durata accesso in giorni (vuoto = senza scadenza)', c.access_days ?? '', { type: 'number', attrs: 'min="1"' })}
        ${select('certificate_mode', 'Rilascio attestato', CERT_MODES, c.certificate_mode)}</div>
        ${checkbox('sequential', 'Lezioni in ordine progressivo (ogni lezione si apre dopo aver completato la precedente)', c.sequential)}</fieldset>
      <button class="btn">Salva corso</button></form>
      <h2 id="recensioni">Recensioni di questo corso</h2>
      ${reviews.length ? html`<ul class="list plain">${reviews.map((r) => html`<li><strong>${r.author}</strong> – ${r.authorized ? '' : html`<span class="badge warn">non autorizzata</span> `}${r.published ? 'pubblicata' : 'non pubblicata'}<br>${r.body}<br>
        ${postButton(ctx, `/admin/recensioni/${r.id}/pubblica`, r.published ? 'Nascondi' : 'Pubblica', { hidden: { back: `/admin/corsi/${id}#recensioni` } })} ${postButton(ctx, `/admin/recensioni/${r.id}/elimina`, 'Elimina', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare la recensione?', hidden: { back: `/admin/corsi/${id}#recensioni` } })}</li>`)}</ul>` : html`<p class="small">Nessuna recensione per questo corso.</p>`}
      <form method="post" action="/admin/recensioni" class="form">${csrfField(ctx)}<input type="hidden" name="course_id" value="${id}"><input type="hidden" name="back" value="/admin/corsi/${id}#recensioni">
        ${input('author', 'Autrice', '', { required: true })}${textarea('body', 'Testo', '', { rows: 3 })}
        ${checkbox('authorized', 'Ho l\'autorizzazione alla pubblicazione', false)}${checkbox('published', 'Pubblica', false)}<button class="btn btn-small">Aggiungi recensione</button></form>
      <p class="small">Ultima modifica: ${dateIt(c.updated_at, true)}</p>` }));
  });

  router.post('/admin/corsi/:id', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const c = (await db.query('SELECT * FROM courses WHERE id = $1', [id])).rows[0];
    if (!c) throw new HttpError(404, 'Corso non trovato.');
    if (str(b.video_url, 500) && !videoEmbed(str(b.video_url, 500))) {
      ctx.flashNext('Link video non valido. Incolla un link YouTube o Vimeo, oppure lascia il campo vuoto per mostrare la foto.', 'err');
      return ctx.redirect(`/admin/corsi/${id}`);
    }
    const list = parseEuroToCents(b.list_price); const offer = parseEuroToCents(b.offer_price);
    if (Number.isNaN(list) || Number.isNaN(offer)) { ctx.flashNext('Prezzo non valido: usa il formato 450,00.', 'err'); return ctx.redirect(`/admin/corsi/${id}`); }
    let cover = c.cover_file_id;
    if (b.remove_cover === '1') cover = null;
    if (ctx.files.cover) cover = await saveUpload(db, ctx.files.cover, { isPublic: true, kind: 'image', maxBytes });
    const removeG = new Set((b.remove_gallery || []).map(Number));
    const gallery = (c.gallery || []).filter((g) => !removeG.has(g.id));
    if (ctx.files.gallery_new) gallery.push({ id: await saveUpload(db, ctx.files.gallery_new, { isPublic: true, kind: 'image', maxBytes }) });
    const removeBa = new Set((b.remove_ba || []).map(Number));
    const ba = (c.before_after || []).filter((_, i) => !removeBa.has(i));
    if (ctx.files.ba_before && ctx.files.ba_after) {
      ba.push({ before: await saveUpload(db, ctx.files.ba_before, { isPublic: true, kind: 'image', maxBytes }), after: await saveUpload(db, ctx.files.ba_after, { isPublic: true, kind: 'image', maxBytes }), caption: str(b.ba_caption, 200) });
    }
    const faq = [];
    for (let i = 0; i < Math.min(50, int(b.faq_count) || 0); i++) { const q = str(b[`faq_q_${i}`], 300); const a = str(b[`faq_a_${i}`], 2000); if (q && a) faq.push({ q, a }); }
    const slug = await uniqueSlug(str(b.slug, 80) || str(b.title, 150), 'courses', id);
    const accessDays = int(b.access_days);
    await db.query(`UPDATE courses SET title=$2, slug=$3, subtitle=$4, status=$5, category_id=$6, sales_open=$7, featured=$8, cover_file_id=$9, video_url=$10,
      description=$11, program=$12, duration=$13, objectives=$14, audience=$15, requirements=$16, materials=$17, certificate_info=$18, faq=$19, gallery=$20, before_after=$21,
      list_price_cents=$22, offer_price_cents=$23, offer_ends_at=$24, price_note=$25, sale_mode=$26, access_days=$27, certificate_mode=$28, badge=$29, updated_at=now() WHERE id=$1`,
    [id, str(b.title, 150) || c.title, slug, str(b.subtitle, 300), STATUS.some(([v]) => v === b.status) ? b.status : 'draft', int(b.category_id), b.sales_open === '1', b.featured === '1',
      cover, str(b.video_url, 500), str(b.description, 20000), str(b.program, 20000), str(b.duration, 2000), str(b.objectives, 10000), str(b.audience, 10000),
      str(b.requirements, 10000), str(b.materials, 10000), str(b.certificate_info, 5000), faq, gallery, ba, list, offer,
      b.offer_ends_at ? await romeLocalToDate(b.offer_ends_at) : null, str(b.price_note, 300), SALE_MODES.some(([v]) => v === b.sale_mode) ? b.sale_mode : 'contact',
      accessDays && accessDays > 0 ? accessDays : null, CERT_MODES.some(([v]) => v === b.certificate_mode) ? b.certificate_mode : 'manual', str(b.badge, 40)]);
    await db.query('UPDATE courses SET sequential = $2 WHERE id = $1', [id, b.sequential === '1']);
    if (c.is_bundle) {
      await db.tx(async (t) => {
        await t.query('DELETE FROM bundle_items WHERE bundle_id = $1', [id]);
        for (const k of Object.keys(b)) { const m = /^inc_(\d+)$/.exec(k); if (m) await t.query('INSERT INTO bundle_items(bundle_id, course_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, +m[1]]); }
      });
    }
    ctx.flashNext('Corso salvato.'); ctx.redirect(`/admin/corsi/${id}`);
  });

  router.post('/admin/corsi/:id/duplica', A, async (ctx) => {
    const id = idParam(ctx);
    const c = (await db.query('SELECT * FROM courses WHERE id = $1', [id])).rows[0];
    if (!c) throw new HttpError(404, 'Corso non trovato.');
    const newId = await db.tx(async (t) => {
      const r = await t.query(`INSERT INTO courses(slug, title, subtitle, category_id, is_bundle, status, sales_open, position, cover_file_id, video_url, description, program, duration,
        objectives, audience, requirements, materials, certificate_info, faq, gallery, before_after, list_price_cents, offer_price_cents, offer_ends_at, price_note, sale_mode, access_days, certificate_mode, sequential)
        SELECT $2, title || ' (copia)', subtitle, category_id, is_bundle, 'draft', sales_open, position + 1, cover_file_id, video_url, description, program, duration,
        objectives, audience, requirements, materials, certificate_info, faq, gallery, before_after, list_price_cents, offer_price_cents, offer_ends_at, price_note, sale_mode, access_days, certificate_mode, sequential
        FROM courses WHERE id = $1 RETURNING id`, [id, await uniqueSlug(c.slug + '-copia')]);
      const nid = r.rows[0].id;
      await t.query('INSERT INTO bundle_items(bundle_id, course_id) SELECT $2, course_id FROM bundle_items WHERE bundle_id = $1', [id, nid]);
      for (const m of (await t.query('SELECT * FROM modules WHERE course_id = $1', [id])).rows) {
        const nm = (await t.query('INSERT INTO modules(course_id, title, position) VALUES ($1,$2,$3) RETURNING id', [nid, m.title, m.position])).rows[0].id;
        for (const l of (await t.query('SELECT * FROM lessons WHERE module_id = $1', [m.id])).rows) {
          const nl = (await t.query('INSERT INTO lessons(module_id, title, position, video_url, body, published) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [nm, l.title, l.position, l.video_url, l.body, l.published])).rows[0].id;
          await t.query('INSERT INTO lesson_files(lesson_id, file_id, title, position) SELECT $2, file_id, title, position FROM lesson_files WHERE lesson_id = $1', [l.id, nl]);
        }
      }
      return nid;
    });
    ctx.flashNext('Corso duplicato come bozza.'); ctx.redirect(`/admin/corsi/${newId}`);
  });

  router.post('/admin/corsi/:id/elimina', A, async (ctx) => {
    const id = idParam(ctx);
    if ((await db.query('SELECT 1 FROM orders WHERE course_id = $1 LIMIT 1', [id])).rows.length) {
      ctx.flashNext('Il corso ha ordini collegati: archivialo invece di eliminarlo.', 'err'); return ctx.redirect(`/admin/corsi/${id}`);
    }
    await db.query('DELETE FROM courses WHERE id = $1', [id]);
    ctx.flashNext('Corso eliminato.'); ctx.redirect('/admin/corsi');
  });

  // ---- Moduli e lezioni ----
  router.get('/admin/corsi/:id/contenuti', A, async (ctx) => {
    const id = idParam(ctx);
    const c = (await db.query('SELECT id, title, is_bundle FROM courses WHERE id = $1', [id])).rows[0];
    if (!c) throw new HttpError(404, 'Corso non trovato.');
    const mods = (await db.query('SELECT * FROM modules WHERE course_id = $1 ORDER BY position, id', [id])).rows;
    const lessons = (await db.query('SELECT l.* FROM lessons l JOIN modules m ON m.id = l.module_id WHERE m.course_id = $1 ORDER BY l.position, l.id', [id])).rows;
    ctx.html(adminLayout(ctx, { title: `Contenuti – ${c.title}`, body: html`<p><a href="/admin/corsi/${id}">${uiIcon('arrow-left')} Scheda corso</a></p>
      ${c.is_bundle ? html`<p class="help">Questo è un pacchetto: le allieve vedono i moduli e le lezioni dei singoli corsi inclusi. Inserisci i contenuti nei corsi singoli.</p>` : ''}
      <form method="post" action="/admin/corsi/${id}/moduli" class="form inline-form">${csrfField(ctx)}${input('title', 'Nuovo modulo', '', { required: true })}<button class="btn btn-small">Aggiungi modulo</button></form>
      ${mods.length ? '' : html`<p class="empty">Nessun modulo. Crea il primo modulo, poi aggiungi le lezioni.</p>`}
      ${mods.map((m) => html`<section class="module-admin"><form method="post" action="/admin/moduli/${m.id}" class="form inline-form">${csrfField(ctx)}
          ${input('position', 'Ordine', m.position, { type: 'number', attrs: 'class="narrow-input"' })}${input('title', 'Titolo modulo', m.title)}<button class="btn btn-small btn-outline">Salva</button></form>
        ${postButton(ctx, `/admin/moduli/${m.id}/elimina`, 'Elimina modulo', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare il modulo e tutte le sue lezioni?' })}
        <ol class="lessons">${lessons.filter((l) => l.module_id === m.id).map((l) => html`<li><a href="/admin/lezioni/${l.id}">${l.title}</a> ${l.published ? '' : html`<span class="badge">bozza</span>`} <span class="small">(ordine ${l.position})</span></li>`)}</ol>
        <form method="post" action="/admin/moduli/${m.id}/lezioni" class="form inline-form">${csrfField(ctx)}${input('title', 'Nuova lezione', '', { required: true })}<button class="btn btn-small">Aggiungi lezione</button></form></section>`)}` }));
  });
  router.post('/admin/corsi/:id/moduli', A, async (ctx) => {
    const id = idParam(ctx); const t = str(ctx.body.title, 200);
    if (t) await db.query('INSERT INTO modules(course_id, title, position) VALUES ($1,$2,(SELECT COALESCE(max(position),0)+1 FROM modules WHERE course_id = $1))', [id, t]);
    ctx.redirect(`/admin/corsi/${id}/contenuti`);
  });
  const moduleCourse = async (mid) => { const r = (await db.query('SELECT course_id FROM modules WHERE id = $1', [mid])).rows[0]; if (!r) throw new HttpError(404, 'Modulo non trovato.'); return r.course_id; };
  router.post('/admin/moduli/:id', A, async (ctx) => {
    const id = idParam(ctx); const cid = await moduleCourse(id);
    await db.query('UPDATE modules SET title = COALESCE(NULLIF($2,\'\'), title), position = COALESCE($3, position) WHERE id = $1', [id, str(ctx.body.title, 200), int(ctx.body.position)]);
    ctx.redirect(`/admin/corsi/${cid}/contenuti`);
  });
  router.post('/admin/moduli/:id/elimina', A, async (ctx) => { const id = idParam(ctx); const cid = await moduleCourse(id); await db.query('DELETE FROM modules WHERE id = $1', [id]); ctx.redirect(`/admin/corsi/${cid}/contenuti`); });
  router.post('/admin/moduli/:id/lezioni', A, async (ctx) => {
    const id = idParam(ctx); await moduleCourse(id); const t = str(ctx.body.title, 200);
    if (!t) return ctx.redirect('/admin/corsi');
    const r = await db.query('INSERT INTO lessons(module_id, title, position) VALUES ($1,$2,(SELECT COALESCE(max(position),0)+1 FROM lessons WHERE module_id = $1)) RETURNING id', [id, t]);
    ctx.redirect(`/admin/lezioni/${r.rows[0].id}`);
  });

  router.get('/admin/lezioni/:id', A, async (ctx) => {
    const id = idParam(ctx);
    const l = (await db.query('SELECT l.*, m.course_id, m.title AS module_title FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Lezione non trovata.');
    const mods = (await db.query('SELECT id, title FROM modules WHERE course_id = $1 ORDER BY position, id', [l.course_id])).rows;
    const files = (await db.query('SELECT lf.id, lf.title, f.name, f.size FROM lesson_files lf JOIN files f ON f.id = lf.file_id WHERE lf.lesson_id = $1 ORDER BY lf.position, lf.id', [id])).rows;
    ctx.html(adminLayout(ctx, { title: `Lezione: ${l.title}`, body: html`<p><a href="/admin/corsi/${l.course_id}/contenuti">${uiIcon('arrow-left')} Moduli e lezioni</a></p>
      <form method="post" action="/admin/lezioni/${id}" enctype="multipart/form-data" class="form">${csrfField(ctx)}
        ${input('title', 'Titolo', l.title, { required: true })}<div class="grid2">${select('module_id', 'Modulo', mods.map((m) => [m.id, m.title]), l.module_id)}${input('position', 'Ordine', l.position, { type: 'number' })}</div>
        ${input('video_url', 'Video (link YouTube non in elenco o Vimeo)', l.video_url, { type: 'url', help: 'Il video resta ospitato sulla piattaforma video: proteggilo con le impostazioni di privacy della piattaforma (es. dominio consentito su Vimeo).' })}
        ${textarea('body', 'Testo della lezione', l.body, { rows: 10 })}${checkbox('published', 'Lezione visibile alle allieve', l.published)}
        <h3>Materiali scaricabili</h3>${files.length ? html`<ul class="list plain">${files.map((f) => html`<li>${f.title || f.name} (${Math.ceil(f.size / 1024)} KB) <label><input type="checkbox" name="remove_files[]" value="${f.id}"> rimuovi</label></li>`)}</ul>` : ''}
        <div class="grid2"><div class="field"><label for="a-mat">Carica materiale (PDF, immagini, DOCX, XLSX, PPTX, ZIP)</label><input id="a-mat" type="file" name="material"></div>${input('material_title', 'Titolo del materiale', '')}</div>
        <button class="btn">Salva lezione</button></form>
      ${postButton(ctx, `/admin/lezioni/${id}/elimina`, 'Elimina lezione', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare la lezione?' })}` }));
  });
  router.post('/admin/lezioni/:id', A, async (ctx) => {
    const id = idParam(ctx); const b = ctx.body;
    const l = (await db.query('SELECT l.id, m.course_id FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.id = $1', [id])).rows[0];
    if (!l) throw new HttpError(404, 'Lezione non trovata.');
    const mod = int(b.module_id);
    const validMod = mod && (await db.query('SELECT 1 FROM modules WHERE id = $1 AND course_id = $2', [mod, l.course_id])).rows.length;
    await db.query('UPDATE lessons SET title = $2, position = COALESCE($3, position), video_url = $4, body = $5, published = $6, module_id = COALESCE($7, module_id) WHERE id = $1',
      [id, str(b.title, 200) || 'Lezione', int(b.position), str(b.video_url, 500), str(b.body, 50000), b.published === '1', validMod ? mod : null]);
    for (const fid of (b.remove_files || []).map(Number)) await db.query('DELETE FROM lesson_files WHERE id = $1 AND lesson_id = $2', [fid, id]);
    if (ctx.files.material) {
      const fileId = await saveUpload(db, ctx.files.material, { isPublic: false, kind: 'material', maxBytes });
      await db.query('INSERT INTO lesson_files(lesson_id, file_id, title, position) VALUES ($1,$2,$3,(SELECT COALESCE(max(position),0)+1 FROM lesson_files WHERE lesson_id = $1))', [id, fileId, str(b.material_title, 200)]);
    }
    ctx.flashNext('Lezione salvata.'); ctx.redirect(`/admin/lezioni/${id}`);
  });
  router.post('/admin/lezioni/:id/elimina', A, async (ctx) => {
    const id = idParam(ctx);
    const r = (await db.query('SELECT m.course_id FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.id = $1', [id])).rows[0];
    await db.query('DELETE FROM lessons WHERE id = $1', [id]);
    ctx.redirect(r ? `/admin/corsi/${r.course_id}/contenuti` : '/admin/corsi');
  });

  // ---- Recensioni ----
  const back = (ctx) => (/^\/admin\/[\w/#-]*$/.test(String(ctx.body.back || '')) ? ctx.body.back : '/admin/recensioni');

  router.get('/admin/recensioni', A, async (ctx) => {
    const rows = (await db.query('SELECT r.*, c.title FROM reviews r LEFT JOIN courses c ON c.id = r.course_id ORDER BY r.created_at DESC')).rows;
    const courses = (await db.query('SELECT id, title FROM courses ORDER BY position')).rows;
    ctx.html(adminLayout(ctx, { title: 'Recensioni', body: html`<p class="help">Inserisci solo recensioni autentiche, con il consenso dell'autrice alla pubblicazione. Una recensione è visibile solo se “autorizzata” e “pubblicata”.</p>
      <form method="post" action="/admin/recensioni" class="form">${csrfField(ctx)}<div class="grid2">${input('author', 'Autrice (come deve comparire)', '', { required: true })}
        ${select('course_id', 'Corso', [['', 'Generale (homepage)'], ...courses.map((c) => [c.id, c.title])], '')}</div>${textarea('body', 'Testo', '', { rows: 3 })}
        ${checkbox('authorized', 'Ho l\'autorizzazione alla pubblicazione', false)}${checkbox('published', 'Pubblica', false)}<button class="btn btn-small">Aggiungi</button></form>
      ${rows.length ? html`<ul class="list plain">${rows.map((r) => html`<li><strong>${r.author}</strong> – ${r.title || 'generale'} – ${r.authorized ? 'autorizzata' : html`<span class="badge warn">non autorizzata</span>`} · ${r.published ? 'pubblicata' : 'non pubblicata'}
        <br>${r.body}<br>${postButton(ctx, `/admin/recensioni/${r.id}/pubblica`, r.published ? 'Nascondi' : 'Pubblica')} ${postButton(ctx, `/admin/recensioni/${r.id}/elimina`, 'Elimina', { cls: 'btn btn-small btn-danger', confirm: 'Eliminare la recensione?' })}</li>`)}</ul>` : html`<p class="empty">Nessuna recensione.</p>`}` }));
  });
  router.post('/admin/recensioni', A, async (ctx) => {
    const b = ctx.body;
    if (str(b.author) && str(b.body)) await db.query('INSERT INTO reviews(course_id, author, body, authorized, published) VALUES ($1,$2,$3,$4,$5)', [int(b.course_id), str(b.author, 100), str(b.body, 3000), b.authorized === '1', b.published === '1' && b.authorized === '1']);
    ctx.redirect(back(ctx));
  });
  router.post('/admin/recensioni/:id/pubblica', A, async (ctx) => { await db.query('UPDATE reviews SET published = NOT published AND authorized WHERE id = $1', [idParam(ctx)]); ctx.redirect(back(ctx)); });
  router.post('/admin/recensioni/:id/elimina', A, async (ctx) => { await db.query('DELETE FROM reviews WHERE id = $1', [idParam(ctx)]); ctx.redirect(back(ctx)); });
}
