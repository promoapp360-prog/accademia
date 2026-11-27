import { HttpError } from '../http/core.js';
import { html, raw, paragraphs, bulletList, videoBlock, dateIt, esc } from '../views/html.js';
import { layout, csrfField } from '../views/layout.js';
import { contactFields, errorSummary, priceBox, nextSteps, faqBlock, imageGrid, beforeAfter, reviewsBlock } from '../views/components.js';
import { validateContactForm, recordPriceRequest, isPriceUnlocked, priceInfo, upsertContact } from '../services/contacts.js';
import { availableSlots, bookSlot, SlotTakenError } from '../services/booking.js';
import { renderLanding } from '../views/landing.js';
import { sendTemplate, notifyAdmin, baseUrl } from '../services/email.js';

// Colonne pubbliche dei corsi: i campi prezzo NON vengono mai letti per le pagine pubbliche
export const PUBLIC_COURSE_COLS = `id, slug, title, subtitle, is_bundle, status, sales_open, featured, position, cover_file_id, video_url, description,
  program, duration, objectives, audience, requirements, materials, certificate_info, faq, gallery, before_after, sale_mode`;

async function publishedCourses(db) {
  return (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE status = 'published' ORDER BY position, id`)).rows;
}

async function courseBySlug(db, slug) {
  const c = (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE slug = $1 AND status = 'published'`, [slug])).rows[0];
  if (!c) throw new HttpError(404, 'Il corso richiesto non è disponibile.');
  return c;
}

function courseCover(c) {
  if (c.cover_file_id) return `/file/${c.cover_file_id}`;
  if (c.slug === 'corso-base-laminazione-ciglia') return '/static/img/corso-base-laminazione-ciglia.webp';
  if (c.slug === 'corso-laminazione-avanzato') return '/static/img/corso-laminazione-avanzato.webp';
  if (c.slug === 'corso-laminazione-sopracciglia-tinta-grafica') return '/static/img/corso-laminazione-sopracciglia.webp';
  return '';
}

function courseCard(c) {
  const cover = courseCover(c);
  return html`<article class="card">
    ${cover ? html`<img class="card-img" src="${cover}" alt="${c.title}" loading="lazy">` : html`<div class="card-img card-img-placeholder" aria-hidden="true"><img src="/static/img/logo-192.jpg" alt=""></div>`}
    <div class="card-body"><h3>${c.title}</h3>${c.subtitle ? html`<p>${c.subtitle}</p>` : ''}
    <div class="btn-row"><a class="btn btn-small" href="/corsi/${c.slug}">Dettagli</a><a class="btn btn-small btn-outline" href="/corsi/${c.slug}/prezzo">Scopri il prezzo</a></div></div>
  </article>`;
}

function section(title, content) { return content && String(content).trim() ? html`<section class="block"><h2>${title}</h2>${content}</section>` : ''; }

function sourceInfo(ctx) {
  const ref = String(ctx.body.source_page || ctx.query.from || ctx.url.pathname).slice(0, 300);
  const campaign = String(ctx.body.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120);
  return { ref, campaign };
}

export function registerPublicRoutes(router, { db, config, rateLimit }) {
  router.get('/', async (ctx) => {
    const a = ctx.settings.academy;
    const courses = (await publishedCourses(db)).filter((c) => c.featured);
    const reviews = (await db.query(`SELECT author, body FROM reviews WHERE course_id IS NULL AND published AND authorized ORDER BY created_at DESC LIMIT 6`)).rows;
    // risultati: foto prima/dopo (autorizzate) dei corsi in evidenza
    const results = courses.flatMap((c) => (Array.isArray(c.before_after) ? c.before_after : [])).slice(0, 6);
    ctx.html(layout(ctx, { overlayHeader: true, description: a.tagline && !a.tagline.startsWith('[') ? a.tagline : 'Formazione online per estetiste: laminazione ciglia, sopracciglia e tinta grafica.',
      body: html`
      <section class="home-poster" aria-labelledby="home-title">
        <h1 id="home-title" class="visually-hidden">Mary Beauty Expert Academy — Formazione professionale per Lash &amp; Brow Expert</h1>
        <div class="home-poster-art">
          ${ctx.settings.home?.poster_file_id
    ? html`<img src="/file/${ctx.settings.home.poster_file_id}" alt="${ctx.settings.home.poster_alt || 'Mary Beauty Expert Academy'}" fetchpriority="high">`
    : html`<img src="/static/img/home-academy-formazione.webp" alt="Corsi specialistici, tecniche avanzate e un metodo pratico per trasformare la tua passione in una professione. Corsi certificati, tecniche avanzate, supporto continuo e attestato finale." width="1122" height="1402" fetchpriority="high">`}
          ${ctx.settings.home?.poster_file_id ? '' : html`<a class="home-poster-link home-poster-courses" href="/corsi" aria-label="Scopri i corsi"></a>
          <a class="home-poster-link home-poster-call" href="/call" aria-label="Prenota una call gratuita"></a>`}
        </div>
        ${ctx.settings.home?.poster_file_id ? html`<div class="btn-row center home-poster-ctas"><a class="btn" href="/corsi">Scopri i corsi</a><a class="btn btn-outline" href="/call">Prenota una call gratuita</a></div>` : ''}
      </section>
      ${a.banner ? html`<div class="banner"><div class="wrap">${a.banner}</div></div>` : ''}
      ${a.about || a.intro_video_url ? html`<section class="wrap block"><h2>L'Academy</h2>${a.intro_video_url ? videoBlock(a.intro_video_url, 'Presentazione dell\'Academy') : ''}${paragraphs(a.about)}<p><a href="/academy">Scopri di più</a></p></section>` : ''}
      ${a.teacher_bio ? html`<section class="wrap block teacher">${a.teacher_photo_file_id ? html`<img class="teacher-photo" src="/file/${a.teacher_photo_file_id}" alt="${a.teacher_name || 'La docente'}">` : ''}<div><h2>La docente${a.teacher_name ? `: ${a.teacher_name}` : ''}</h2>${paragraphs(String(a.teacher_bio).split(/\n{2,}/)[0])}<p><a href="/academy">Leggi di più</a></p></div></section>` : ''}
      ${imageGrid(a.home_gallery) ? html`<section class="wrap block"><h2>Dall'Academy</h2>${imageGrid(a.home_gallery)}</section>` : ''}
      <section class="wrap block"><h2>Corsi in evidenza</h2>
        ${courses.length ? html`<div class="cards">${courses.map(courseCard)}</div>` : html`<p class="empty">I corsi saranno pubblicati a breve.</p>`}
        <p class="center"><a class="btn btn-outline" href="/corsi">Tutti i corsi</a></p></section>
      ${reviewsBlock(reviews) ? html`<div class="wrap">${reviewsBlock(reviews)}</div>` : ''}
      ${results.length ? html`<div class="wrap">${beforeAfter(results)}</div>` : ''}
      <section class="cta-band cta-beauty"><div class="wrap"><div class="cta-beauty-copy"><h2>Hai dubbi sul percorso giusto?</h2><p>Prenota una call gratuita, senza alcun obbligo di acquisto.</p><a class="btn btn-light" href="/call"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2.1z"/></svg>Prenota una call gratuita</a></div></div></section>` }));
  });

  router.get('/academy', async (ctx) => {
    const a = ctx.settings.academy;
    ctx.html(layout(ctx, { title: 'L\'Academy', body: html`<section class="wrap narrow block">
      <h1>L'Academy</h1>
      ${a.intro_video_url ? videoBlock(a.intro_video_url, 'Presentazione dell\'Academy') : ''}
      ${a.about ? paragraphs(a.about) : html`<p class="empty">La presentazione dell'Academy sarà pubblicata a breve.</p>`}
      ${a.teacher_bio ? html`<h2>La docente${a.teacher_name ? `: ${a.teacher_name}` : ''}</h2>${a.teacher_photo_file_id ? html`<img class="teacher-photo" src="/file/${a.teacher_photo_file_id}" alt="${a.teacher_name || 'La docente'}">` : ''}${paragraphs(a.teacher_bio)}` : ''}
      ${imageGrid(a.home_gallery) ? html`<h2>Galleria</h2>${imageGrid(a.home_gallery)}` : ''}
      <div class="btn-row"><a class="btn" href="/corsi">Scopri i corsi</a><a class="btn btn-outline" href="/call">Prenota una call gratuita</a></div>
    </section>` }));
  });

  async function catalogGroups() {
    const courses = (await db.query(`SELECT ${PUBLIC_COURSE_COLS.split(',').map((x) => 'c.' + x.trim()).join(', ')}, cat.name AS category, cat.position AS cat_pos
      FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id WHERE c.status = 'published' ORDER BY cat.position NULLS LAST, cat.id NULLS LAST, c.position, c.id`)).rows;
    const groups = [];
    for (const c of courses) {
      const key = c.category || '';
      let g = groups.find((x) => x.name === key);
      if (!g) { g = { name: key, courses: [] }; groups.push(g); }
      g.courses.push(c);
    }
    return { courses, groups };
  }

  router.get('/corsi', async (ctx) => {
    const { courses, groups } = await catalogGroups();
    const named = groups.some((g) => g.name);
    ctx.html(layout(ctx, { title: 'Corsi', description: 'Catalogo dei corsi di formazione Mary Beauty Expert Academy.', body: html`<section class="wrap block">
      <h1>Corsi</h1>${!courses.length ? html`<p class="empty">Nessun corso disponibile al momento.</p>`
    : named ? groups.map((g) => html`<h2>${g.name || 'Altri corsi'}</h2><div class="cards">${g.courses.map(courseCard)}</div>`)
      : html`<div class="cards">${courses.map(courseCard)}</div>`}
    </section>` }));
  });

  router.get('/formazione', async (ctx) => {
    const a = ctx.settings.academy;
    const { courses } = await catalogGroups();
    const paths = courses.filter((c) => c.is_bundle);
    const single = courses.filter((c) => !c.is_bundle);
    const certAny = (await db.query(`SELECT 1 FROM courses WHERE status = 'published' AND certificate_mode <> 'disabled' LIMIT 1`)).rows.length;
    ctx.html(layout(ctx, { title: 'Formazione', description: 'Come funziona la formazione online di Mary Beauty Expert Academy: percorsi, lezioni, materiali e attestato.', body: html`<section class="wrap narrow block">
      <h1>Formazione</h1>
      ${a.training_text ? paragraphs(a.training_text) : ''}
      <h2>Come si svolge</h2>
      <ul class="list">
        <li>Area allieve personale, accessibile da smartphone, tablet e computer.</li>
        <li>Corsi organizzati in moduli e lezioni con video, testi, immagini e materiali scaricabili.</li>
        <li>Avanzamento salvato: riprendi dal punto in cui ti eri fermata.</li>
        ${certAny ? html`<li>Attestato di completamento in PDF al termine del percorso.</li>` : ''}
        <li>Possibilità di prenotare una call gratuita per scegliere il percorso più adatto.</li>
      </ul>
      ${paths.length ? html`<h2>Percorsi formativi</h2><div class="cards">${paths.map(courseCard)}</div>` : ''}
      ${single.length ? html`<h2>Corsi singoli</h2><div class="cards">${single.map(courseCard)}</div>` : ''}
      <div class="btn-row"><a class="btn" href="/corsi">Scopri i corsi</a><a class="btn btn-outline" href="/call">Prenota una call gratuita</a></div>
    </section>` }));
  });

  router.get('/corsi/:slug', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    const reviews = (await db.query('SELECT author, body FROM reviews WHERE course_id = $1 AND published AND authorized ORDER BY created_at DESC', [c.id])).rows;
    const included = c.is_bundle ? (await db.query(`SELECT c.slug, c.title FROM bundle_items b JOIN courses c ON c.id = b.course_id WHERE b.bundle_id = $1 ORDER BY c.position`, [c.id])).rows : [];
    ctx.html(layout(ctx, { title: c.title, description: c.subtitle, ogImage: courseCover(c), body: html`
      <section class="course-hero"><div class="wrap">
        <h1>${c.title}</h1>${c.subtitle ? html`<p class="lead">${c.subtitle}</p>` : ''}
        <div class="btn-row"><a class="btn" href="/corsi/${c.slug}/prezzo">Scopri il prezzo</a><a class="btn btn-light" href="/call?corso=${c.id}">Prenota una call gratuita</a></div>
      </div></section>
      <div class="wrap narrow">
        ${courseCover(c) ? html`<img class="cover" src="${courseCover(c)}" alt="${c.title}">` : ''}
        ${c.video_url ? html`<section class="block">${videoBlock(c.video_url, 'Presentazione del corso')}</section>` : ''}
        ${section('Descrizione', paragraphs(c.description))}
        ${included.length ? html`<section class="block"><h2>Corsi inclusi</h2><ul class="list">${included.map((i) => html`<li><a href="/corsi/${i.slug}">${i.title}</a></li>`)}</ul></section>` : ''}
        ${section('Programma', bulletList(c.program))}
        ${section('Durata', paragraphs(c.duration))}
        ${section('Obiettivi', bulletList(c.objectives))}
        ${section('A chi è rivolto', bulletList(c.audience))}
        ${section('Requisiti', bulletList(c.requirements))}
        ${section('Materiali inclusi', bulletList(c.materials))}
        ${section('Attestato', paragraphs(c.certificate_info))}
        ${imageGrid(c.gallery, c.title) ? html`<section class="block"><h2>Galleria</h2>${imageGrid(c.gallery, c.title)}</section>` : ''}
        ${reviewsBlock(reviews)}
        ${beforeAfter(c.before_after)}
        ${faqBlock(c.faq)}
        <section class="block center"><a class="btn" href="/corsi/${c.slug}/prezzo">Scopri il prezzo</a></section>
      </div>` }));
  });

  // ---- Prezzi riservati ----
  async function pricePage(ctx, c, { errors = {}, values = {}, landing = null } = {}) {
    const unlocked = await isPriceUnlocked(db, ctx, c.id);
    const back = landing ? `/l/${landing.slug}` : `/corsi/${c.slug}`;
    const action = landing ? `/l/${landing.slug}/prezzo` : `/corsi/${c.slug}/prezzo`;
    let body;
    if (unlocked) {
      // Solo qui, dopo la verifica lato server, si leggono i campi riservati
      const p = (await db.query('SELECT list_price_cents, offer_price_cents, offer_ends_at, price_note FROM courses WHERE id = $1', [c.id])).rows[0];
      let promo = null;
      if (landing) {
        const lp = (await db.query('SELECT promo_price_cents, promo_ends_at FROM landings WHERE id = $1', [landing.id])).rows[0];
        if (lp.promo_price_cents !== null && (!lp.promo_ends_at || new Date(lp.promo_ends_at) > new Date())) promo = lp.promo_price_cents;
      }
      if (ctx.cookies.mb_ev === 'lead') { (ctx.trackEvents ||= []).push({ type: 'lead' }); ctx.clearCookie('mb_ev'); }
      body = html`<section class="wrap narrow block"><p><a href="${back}">← Torna alla presentazione</a></p>
        <h1>${c.title}</h1>${priceBox(priceInfo(p), { promo })}${nextSteps(ctx, c)}</section>`;
    } else {
      body = html`<section class="wrap narrow block"><p><a href="${back}">← Torna alla presentazione</a></p>
        <h1>Scopri il prezzo</h1><p class="lead">${c.title}</p>
        <p>Il prezzo è riservato. Inserisci i tuoi dati: subito dopo l'invio potrai visualizzarlo. La call gratuita resta un'opportunità in più, non un obbligo.</p>
        ${errorSummary(errors)}
        <form method="post" action="${action}" class="form" novalidate>
          ${contactFields(ctx, { values, errors })}
          <input type="hidden" name="source_page" value="${values.source_page || ctx.query.from || (landing ? `/l/${landing.slug}` : `/corsi/${c.slug}`)}">
          <input type="hidden" name="utm_campaign" value="${values.utm_campaign || ctx.query.utm_campaign || ''}">
          <button class="btn">Mostra il prezzo</button>
        </form></section>`;
    }
    ctx.html(layout(ctx, { title: `Prezzo – ${c.title}`, noindex: true, body }), Object.keys(errors).length ? 422 : 200);
  }

  async function handlePriceForm(ctx, c, landing = null) {
    if (!rateLimit('price:' + ctx.ip, 10, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateContactForm(ctx.body, ctx.settings.price_form);
    if (Object.keys(errors).length) return pricePage(ctx, c, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing }, landing });
    const { ref, campaign } = sourceInfo(ctx);
    let result;
    try {
      result = await recordPriceRequest(db, { data, courseId: c.id, landingId: landing?.id || null, sourcePage: ref, campaign,
        existingToken: ctx.cookies.mb_unlock, unlockSettings: ctx.settings.price_unlock });
    } catch (e) {
      // Salvataggio fallito: nessuno sblocco, il prezzo resta nascosto
      ctx.log?.error?.(e);
      return pricePage(ctx, c, { errors: { _form: 'Non è stato possibile registrare la richiesta. Riprova tra poco.' }, values: ctx.body, landing });
    }
    ctx.setCookie('mb_unlock', result.token, { maxAge: result.maxAge });
    ctx.setCookie('mb_ev', 'lead', { maxAge: 120 });
    await notifyAdmin(db, config, ctx.settings, { kind: 'price_request', what: 'richiesta prezzo', who: `${data.first_name} ${data.last_name}`, course: c.title, link: `${baseUrl(ctx, config)}/admin/crm/${result.contactId}` });
    ctx.redirect(landing ? `/l/${landing.slug}/prezzo` : `/corsi/${c.slug}/prezzo`);
  }

  router.get('/corsi/:slug/prezzo', async (ctx) => pricePage(ctx, await courseBySlug(db, ctx.params.slug)));
  router.post('/corsi/:slug/prezzo', async (ctx) => handlePriceForm(ctx, await courseBySlug(db, ctx.params.slug)));

  // Richiesta di iscrizione dopo lo sblocco (crea un evento CRM, nessun accesso viene attivato)
  router.post('/corsi/:slug/iscrizione', async (ctx) => {
    const c = await courseBySlug(db, ctx.params.slug);
    if (!(await isPriceUnlocked(db, ctx, c.id))) return ctx.redirect(`/corsi/${c.slug}/prezzo`);
    const { sha256 } = await import('../http/core.js');
    const u = (await db.query(`SELECT contact_id FROM price_unlocks WHERE token_hash = $1 ORDER BY id DESC LIMIT 1`, [sha256(ctx.cookies.mb_unlock || '')])).rows[0];
    if (u) await db.query(`INSERT INTO contact_events(contact_id, kind, course_id, message) VALUES ($1,'info_request',$2,'Richiesta di iscrizione dopo visualizzazione prezzo')`, [u.contact_id, c.id]);
    ctx.flashNext('Richiesta di iscrizione inviata: verrai ricontattata al più presto.');
    ctx.redirect(`/corsi/${c.slug}/prezzo`);
  });

  // ---- Landing page ----
  async function publishedLanding(slug) {
    const l = (await db.query(`SELECT id, slug, template, status, course_id, title, content, cover_file_id, promo_ends_at FROM landings WHERE slug = $1 AND status = 'published'`, [slug])).rows[0];
    if (!l) throw new HttpError(404, 'Questa pagina non è disponibile.');
    return l;
  }
  router.get('/l/:slug', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    // visite totali + visitatrici uniche (cookie tecnico di 24 ore con gli id delle landing viste)
    const seen = String(ctx.cookies.mb_lv || '').split('.').filter((x) => /^\d+$/.test(x));
    const isNew = !seen.includes(String(l.id));
    await db.query(`UPDATE landings SET views = views + 1, unique_views = unique_views + $2 WHERE id = $1`, [l.id, isNew ? 1 : 0]);
    if (isNew) ctx.setCookie('mb_lv', [...seen.slice(-29), l.id].join('.'), { maxAge: 86400 });
    const course = l.course_id ? (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0] : null;
    if (ctx.cookies.mb_ev === 'lead') { (ctx.trackEvents ||= []).push({ type: 'lead' }); ctx.clearCookie('mb_ev'); }
    ctx.html(await renderLanding(ctx, db, l, course));
  });
  // Modulo "Richiedi informazioni" delle landing senza corso collegato (es. trattamenti del centro benessere)
  router.post('/l/:slug/info', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    if (!rateLimit('info:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateContactForm(ctx.body, ctx.settings.price_form);
    if (Object.keys(errors).length) {
      const course = null;
      return ctx.html(await renderLanding(ctx, db, l, course, { formErrors: errors, formValues: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } }), 422);
    }
    const campaign = String(ctx.body.utm_campaign || '').slice(0, 120);
    const cid = await db.tx(async (c) => {
      const { id } = await upsertContact(c, data, { dedupe: ctx.settings.price_unlock.dedupe, source: `/l/${l.slug}`, campaign });
      await c.query(`INSERT INTO contact_events(contact_id, kind, landing_id, source_page, campaign, message) VALUES ($1,'info_request',$2,$3,$4,$5)`, [id, l.id, `/l/${l.slug}`, campaign, data.message]);
      return id;
    });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'richiesta di informazioni', who: `${data.first_name} ${data.last_name} (landing ${l.title})`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.setCookie('mb_ev', 'lead', { maxAge: 120 });
    ctx.flashNext('Grazie! Abbiamo ricevuto la tua richiesta: ti ricontatteremo al più presto.');
    ctx.redirect(`/l/${l.slug}#modulo`);
  });
  // Clic sui pulsanti della landing: conteggio e reindirizzamento (solo destinazioni fisse)
  router.get('/l/:slug/clic/:dest', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    const raw = ctx.params.dest;
    const k = l.content || {};
    const utm = ctx.query.utm_campaign ? `utm_campaign=${encodeURIComponent(String(ctx.query.utm_campaign).slice(0, 120))}` : '';
    const from = `from=${encodeURIComponent('/l/' + l.slug)}`;
    const qs = (base, extra = []) => { const p = [...extra, utm].filter(Boolean).join('&'); return p ? `${base}${base.includes('?') ? '&' : '?'}${p}` : base; };
    const coursePath = async (id, price) => {
      const c = (await db.query(`SELECT slug FROM courses WHERE id = $1 AND status = 'published'`, [id])).rows[0];
      return c ? qs(`/corsi/${c.slug}${price ? '/prezzo' : ''}`, price ? [from] : []) : `/l/${l.slug}`;
    };
    const wa = String(ctx.settings.academy?.whatsapp || '').replace(/\D/g, '');
    // destinazioni consentite: solo quelle previste, risolte lato server (nessun reindirizzamento libero)
    const resolve = async (target, block = {}) => {
      if (target === 'prezzo' || target === 'prezzo_collegato') return l.course_id ? qs(`/l/${l.slug}/prezzo`) : `/l/${l.slug}`;
      if (target === 'corso') return l.course_id ? coursePath(l.course_id, false) : `/l/${l.slug}`;
      if (target === 'call') return qs('/call', [l.course_id ? `corso=${l.course_id}` : '', from].filter(Boolean));
      if (target === 'catalogo') return '/corsi';
      if (target === 'whatsapp') return wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Ciao, vorrei informazioni: ' + l.title)}` : `/l/${l.slug}`;
      let m = /^corso:(\d+)$/.exec(target || ''); if (m) return coursePath(+m[1], false);
      m = /^prezzo:(\d+)$/.exec(target || ''); if (m) return coursePath(+m[1], true);
      if (target === 'url' && /^https:\/\//.test(block.btn_url || '')) return block.btn_url;
      return null;
    };
    let key; let to;
    if (['prezzo', 'call', 'whatsapp', 'corso'].includes(raw)) { key = raw; to = await resolve(raw); }
    else if (/^b\d{1,2}$/.test(raw)) { const b = (k.blocks || [])[+raw.slice(1)]; if (b) { key = `sezione-${+raw.slice(1) + 1}`; to = await resolve(b.btn_target, b); } }
    else if (/^[cp]\d+$/.test(raw) && (k.courses || []).map(Number).includes(+raw.slice(1))) { key = `${raw[0] === 'c' ? 'corso' : 'prezzo'}-${raw.slice(1)}`; to = await coursePath(+raw.slice(1), raw[0] === 'p'); }
    if (!to) throw new HttpError(404, 'Pagina non trovata.');
    await db.query(`UPDATE landings SET clicks = jsonb_set(clicks, ARRAY[$2::text], to_jsonb(COALESCE((clicks->>$2)::int, 0) + 1)) WHERE id = $1`, [l.id, key]);
    ctx.redirect(to, 302);
  });
  router.get('/l/:slug/prezzo', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    if (!l.course_id) throw new HttpError(404, 'Nessun corso collegato a questa pagina.');
    const c = (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0];
    if (!c) throw new HttpError(404, 'Il corso collegato non è disponibile.');
    return pricePage(ctx, c, { landing: l });
  });
  router.post('/l/:slug/prezzo', async (ctx) => {
    const l = await publishedLanding(ctx.params.slug);
    const c = l.course_id && (await db.query(`SELECT ${PUBLIC_COURSE_COLS} FROM courses WHERE id = $1 AND status = 'published'`, [l.course_id])).rows[0];
    if (!c) throw new HttpError(404, 'Il corso collegato non è disponibile.');
    return handlePriceForm(ctx, c, l);
  });

  // ---- Prenotazione call gratuita ----
  async function callPage(ctx, { errors = {}, values = {} } = {}) {
    const b = ctx.settings.booking;
    const courses = await publishedCourses(db);
    const days = await availableSlots(db, b);
    const modes = (b.modes || []).filter((m) => ['telefono', 'video'].includes(m));
    const wa = String(ctx.settings.academy?.whatsapp || '').replace(/\D/g, '');
    let body;
    if (!b.enabled || !days.length) {
      body = html`<p>${b.enabled ? 'Al momento non ci sono orari disponibili.' : 'La prenotazione online delle call sarà disponibile a breve.'}
        ${wa ? html` Nel frattempo puoi <a href="https://wa.me/${wa}" target="_blank" rel="noopener">scriverci su WhatsApp</a>.` : ''}</p>
        <p><a href="/contatti">Altri recapiti</a></p>`;
    } else {
      const fmtTime = (d) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(d);
      const fmtDay = (iso) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso + 'T12:00:00Z'));
      body = html`${errorSummary(errors)}<form method="post" action="/call" class="form" novalidate>
        <fieldset class="slots ${errors.slot ? 'has-error' : ''}"><legend>Scegli giorno e orario <span class="req">*</span></legend>
        ${errors.slot ? html`<p class="error">${errors.slot}</p>` : ''}
        ${days.map((d) => html`<div class="slot-day"><p class="slot-day-title">${fmtDay(d.iso)}</p><div class="slot-list">
          ${d.slots.map((s) => html`<label class="slot"><input type="radio" name="slot" value="${s.start.toISOString()}" ${values.slot === s.start.toISOString() ? raw('checked') : ''}><span>${fmtTime(s.start)}</span></label>`)}
        </div></div>`)}</fieldset>
        ${modes.length > 1 ? html`<div class="field"><label for="f-mode">Modalità</label><select id="f-mode" name="mode">${modes.map((m) => html`<option value="${m}">${m === 'video' ? 'Videochiamata' : 'Telefono'}</option>`)}</select></div>` : html`<input type="hidden" name="mode" value="${modes[0] || 'telefono'}">`}
        ${contactFields(ctx, { values: { ...values, course_id: values.course_id || ctx.query.corso }, errors, courses })}
        <input type="hidden" name="source_page" value="${String(values.source_page || ctx.query.from || '/call').slice(0, 300)}">
        <input type="hidden" name="utm_campaign" value="${String(values.utm_campaign || ctx.query.utm_campaign || '').slice(0, 120)}">
        <button class="btn">Prenota la call</button></form>`;
    }
    ctx.html(layout(ctx, { title: 'Prenota una call gratuita', body: html`<section class="wrap narrow block"><h1>Prenota una call gratuita</h1>
      <p class="lead">Una chiacchierata senza impegno per capire insieme il percorso più adatto a te.</p>${body}</section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/call', (ctx) => callPage(ctx));
  router.post('/call', async (ctx) => {
    if (!rateLimit('call:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const b = ctx.settings.booking;
    if (!b.enabled) return ctx.redirect('/call');
    const { data, errors } = validateContactForm(ctx.body, ctx.settings.price_form);
    if (!ctx.body.slot) errors.slot = 'Seleziona un orario.';
    const mode = ['telefono', 'video'].includes(ctx.body.mode) ? ctx.body.mode : 'telefono';
    const values = { ...ctx.body, privacy: data.privacy, marketing: data.marketing };
    if (Object.keys(errors).length) return callPage(ctx, { errors, values });
    const { ref, campaign } = sourceInfo(ctx);
    let booked;
    try {
      booked = await db.tx(async (c) => {
        const { id } = await upsertContact(c, data, { dedupe: ctx.settings.price_unlock.dedupe, source: ref, campaign });
        const txDb = { query: (s, p) => c.query(s, p) };
        const bk = await bookSlot(txDb, b, { contactId: id, courseId: data.course_id, startIso: ctx.body.slot, mode, notes: data.message });
        await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, campaign, data) VALUES ($1,'call_booked',$2,$3,$4,$5)`,
          [id, data.course_id, ref, campaign, { booking_id: bk.id }]);
        let cancelToken = null;
        if (Number(b.cancel_hours) > 0) {
          cancelToken = (await import('../http/core.js')).randomToken(24);
          await c.query('UPDATE bookings SET cancel_token = $2 WHERE id = $1', [bk.id, cancelToken]);
        }
        return { contactId: id, status: bk.status, cancelToken };
      });
    } catch (e) {
      if (e instanceof SlotTakenError) return callPage(ctx, { errors: { slot: e.message }, values });
      throw e;
    }
    const when = dateIt(ctx.body.slot, true);
    await sendTemplate(db, config, ctx.settings, data.email, 'callRequested', { name: data.first_name, when, confirmed: booked.status === 'confirmed',
      cancelLink: booked.cancelToken ? `${baseUrl(ctx, config)}/call/annulla/${booked.cancelToken}` : '' });
    await notifyAdmin(db, config, ctx.settings, { kind: 'call', what: 'richiesta di call', who: `${data.first_name} ${data.last_name} (${when})`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${booked.contactId}` });
    ctx.flashNext('Richiesta di call registrata. Grazie! Riceverai una conferma con i dettagli.');
    ctx.redirect('/call/grazie');
  });
  router.get('/call/grazie', (ctx) => ctx.html(layout(ctx, { title: 'Call prenotata', noindex: true, body: html`<section class="wrap narrow block"><h1>Grazie!</h1>
    <p>La tua richiesta è stata registrata.</p><p><a class="btn" href="/corsi">Scopri i corsi</a></p></section>` })));

  // ---- Annullamento online della call (link personale nell'email di conferma) ----
  async function bookingByCancelToken(token) {
    if (!/^[\w-]{20,60}$/.test(token)) return null;
    return (await db.query(`SELECT b.*, c.first_name, c.last_name, c.id AS cid FROM bookings b LEFT JOIN contacts c ON c.id = b.contact_id WHERE b.cancel_token = $1`, [token])).rows[0] || null;
  }
  const cancelAllowed = (ctx, bk) => {
    const h = Number(ctx.settings.booking?.cancel_hours) || 0;
    return h > 0 && ['pending', 'confirmed'].includes(bk.status) && new Date(bk.starts_at).getTime() - Date.now() >= h * 3600_000;
  };
  router.get('/call/annulla/:token', async (ctx) => {
    const bk = await bookingByCancelToken(ctx.params.token);
    if (!bk) throw new HttpError(404, 'Link non valido.');
    const ok = cancelAllowed(ctx, bk);
    ctx.html(layout(ctx, { title: 'Annulla la call', noindex: true, body: html`<section class="wrap narrow block"><h1>Annulla la call</h1>
      <p>Call prevista per <strong>${dateIt(bk.starts_at, true)}</strong>.</p>
      ${bk.status === 'cancelled' ? html`<p>Questa call è già stata annullata.</p>`
    : ok ? html`<form method="post" action="/call/annulla/${ctx.params.token}">${csrfField(ctx)}<button class="btn">Conferma annullamento</button></form>`
      : html`<p>Non è più possibile annullare online questa call. Contatta l'Academy.</p><p><a class="btn btn-outline" href="/contatti">Contatti</a></p>`}</section>` }));
  });
  router.post('/call/annulla/:token', async (ctx) => {
    const bk = await bookingByCancelToken(ctx.params.token);
    if (!bk) throw new HttpError(404, 'Link non valido.');
    if (!cancelAllowed(ctx, bk)) throw new HttpError(400, 'Non è più possibile annullare online questa call.');
    await db.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [bk.id]);
    if (bk.cid) await db.query(`INSERT INTO contact_events(contact_id, kind, message) VALUES ($1,'note',$2)`, [bk.cid, `Call del ${dateIt(bk.starts_at, true)} annullata online dalla persona`]);
    await notifyAdmin(db, config, ctx.settings, { kind: 'call', what: 'call annullata', who: `${bk.first_name || ''} ${bk.last_name || ''} (${dateIt(bk.starts_at, true)})`, course: '', link: `${baseUrl(ctx, config)}/admin/call/${bk.id}` });
    ctx.flashNext('Call annullata. Se vuoi puoi prenotarne un\'altra.');
    ctx.redirect('/call');
  });

  // ---- Contatti e richiesta informazioni ----
  async function contactPage(ctx, { errors = {}, values = {} } = {}) {
    const a = ctx.settings.academy; const wa = String(a.whatsapp || '').replace(/\D/g, '');
    const courses = await publishedCourses(db);
    ctx.html(layout(ctx, { title: 'Contatti', body: html`<section class="wrap narrow block"><h1>Contatti</h1>
      <ul class="list plain">${a.email ? html`<li>Email: <a href="mailto:${a.email}">${a.email}</a></li>` : ''}${a.phone ? html`<li>Telefono: <a href="tel:${a.phone}">${a.phone}</a></li>` : ''}
      ${wa ? html`<li><a href="https://wa.me/${wa}" target="_blank" rel="noopener">Scrivici su WhatsApp</a></li>` : ''}</ul>
      <p><a class="btn btn-outline" href="/call">Prenota una call gratuita</a></p>
      <h2>Richiedi informazioni</h2>${errorSummary(errors)}
      <form method="post" action="/contatti" class="form" novalidate>${contactFields(ctx, { values, errors, courses })}<button class="btn">Invia</button></form></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/contatti', (ctx) => contactPage(ctx));
  router.post('/contatti', async (ctx) => {
    if (!rateLimit('info:' + ctx.ip, 6, 10 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova tra qualche minuto.');
    const { data, errors } = validateContactForm(ctx.body, ctx.settings.price_form);
    if (Object.keys(errors).length) return contactPage(ctx, { errors, values: { ...ctx.body, privacy: data.privacy, marketing: data.marketing } });
    const cid = await db.tx(async (c) => {
      const { id } = await upsertContact(c, data, { dedupe: ctx.settings.price_unlock.dedupe, source: '/contatti' });
      await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, source_page, message) VALUES ($1,'info_request',$2,'/contatti',$3)`, [id, data.course_id, data.message]);
      return id;
    });
    await notifyAdmin(db, config, ctx.settings, { kind: 'info', what: 'richiesta di informazioni', who: `${data.first_name} ${data.last_name}`, course: '', link: `${baseUrl(ctx, config)}/admin/crm/${cid}` });
    ctx.flashNext('Messaggio inviato. Ti risponderemo al più presto.');
    ctx.redirect('/contatti');
  });

  // ---- Testi legali (modificabili da admin) ----
  const legal = (key, title) => (ctx) => {
    const text = ctx.settings.legal?.[key] || '';
    ctx.html(layout(ctx, { title, body: html`<section class="wrap narrow block"><h1>${title}</h1>
      ${text ? paragraphs(text) : html`<p class="empty">Testo in fase di approvazione. Sarà pubblicato a breve.</p>`}</section>` }));
  };
  router.get('/privacy', legal('privacy_html', 'Informativa privacy'));
  router.get('/termini', legal('terms_html', 'Termini e condizioni'));
  router.get('/cookie', legal('cookie_html', 'Cookie policy'));

  router.post('/consenso', (ctx) => {
    ctx.setCookie('mb_consent', ctx.body.choice === 'all' ? 'all' : 'necessary', { maxAge: 180 * 86400 });
    const back = String(ctx.body.back || '/');
    ctx.redirect(back.startsWith('/') && !back.startsWith('//') ? back : '/');
  });

  // File pubblici (copertine, gallerie). I materiali riservati passano da /area/file/:id
  router.get('/file/:id', async (ctx) => {
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, 'File non trovato.');
    const f = (await db.query('SELECT name, mime, data FROM files WHERE id = $1 AND is_public', [ctx.params.id])).rows[0];
    if (!f) throw new HttpError(404, 'File non trovato.');
    ctx.res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    ctx.send(f.data, { 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=86400', 'Content-Disposition': `inline; filename="${encodeURIComponent(f.name)}"` });
  });

  router.get('/robots.txt', (ctx) => ctx.send(`User-agent: *\nDisallow: /admin\nDisallow: /area\nDisallow: /corsi/*/prezzo\nDisallow: /l/*/prezzo\n${config.publicBaseUrl ? `Sitemap: ${config.publicBaseUrl}/sitemap.xml\n` : ''}`, { 'Content-Type': 'text/plain; charset=utf-8' }));
  router.get('/sitemap.xml', async (ctx) => {
    const base = config.publicBaseUrl || `${ctx.req.headers['x-forwarded-proto'] || 'http'}://${ctx.req.headers.host}`;
    const courses = (await db.query(`SELECT slug, updated_at FROM courses WHERE status = 'published' ORDER BY position`)).rows;
    const lps = (await db.query(`SELECT slug, updated_at FROM landings WHERE status = 'published'`)).rows;
    const urls = [['/', null], ['/academy', null], ['/corsi', null], ['/formazione', null], ['/call', null], ['/contatti', null],
      ...courses.map((c) => [`/corsi/${c.slug}`, c.updated_at]), ...lps.map((l) => [`/l/${l.slug}`, l.updated_at])];
    const x = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    ctx.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${x(base + u)}</loc>${d ? `<lastmod>${new Date(d).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`,
      { 'Content-Type': 'application/xml; charset=utf-8' });
  });
  router.get('/salute', async (ctx) => { await db.query('SELECT 1'); ctx.json({ ok: true }); });
  void config; void esc;
}
