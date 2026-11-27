import { html, raw, esc } from './html.js';

function flashBlock(flash) {
  if (!flash) return '';
  return html`<div class="flash flash-${flash.t === 'err' ? 'err' : 'ok'}" role="status">${flash.m}</div>`;
}

function trackingScripts(ctx) {
  const t = ctx.settings.tracking || {};
  if (!(t.meta_pixel_id || t.google_tag_id)) return '';
  if (ctx.cookies.mb_consent !== 'all') return '';
  const n = ctx.nonce; const parts = [];
  if (/^[A-Z0-9-]{4,30}$/i.test(t.google_tag_id || '')) {
    parts.push(`<script nonce="${n}" async src="https://www.googletagmanager.com/gtag/js?id=${esc(t.google_tag_id)}"></script>`);
    parts.push(`<script nonce="${n}">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config',${JSON.stringify(t.google_tag_id)});</script>`);
  }
  if (/^\d{5,20}$/.test(t.meta_pixel_id || '')) {
    parts.push(`<script nonce="${n}">!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(t.meta_pixel_id)});fbq('track','PageView');</script>`);
  }
  // Eventi di conversione (solo con consenso, già verificato sopra). Nessun prezzo nei Lead.
  for (const ev of ctx.trackEvents || []) {
    if (ev.type === 'lead') parts.push(`<script nonce="${n}">window.fbq&&fbq('track','Lead');window.gtag&&gtag('event','generate_lead');</script>`);
    if (ev.type === 'purchase') {
      const v = (Number(ev.cents) / 100).toFixed(2); const id = JSON.stringify(String(ev.id));
      parts.push(`<script nonce="${n}">window.fbq&&fbq('track','Purchase',{value:${v},currency:'EUR'});window.gtag&&gtag('event','purchase',{transaction_id:${id},value:${v},currency:'EUR'});</script>`);
    }
  }
  return raw(parts.join(''));
}

function consentBanner(ctx) {
  const t = ctx.settings.tracking || {};
  if (!(t.meta_pixel_id || t.google_tag_id) || ctx.cookies.mb_consent) return '';
  return html`<form class="consent" method="post" action="/consenso">
    <input type="hidden" name="_csrf" value="${ctx.csrf}">
    <input type="hidden" name="back" value="${ctx.url.pathname}">
    <p>Usiamo cookie tecnici necessari. Con il tuo consenso useremo anche strumenti di misurazione e marketing (Meta, Google). <a href="/cookie">Cookie policy</a></p>
    <div class="row"><button class="btn btn-small" name="choice" value="all">Accetta</button>
    <button class="btn btn-small btn-outline" name="choice" value="necessary">Solo necessari</button></div>
  </form>`;
}

export function layout(ctx, { title, description = '', body, noindex = false, bare = false, ogImage = '', overlayHeader = false }) {
  const a = ctx.settings.academy || {};
  const site = a.name || 'Mary Beauty Expert Academy';
  const fullTitle = title ? `${title} | ${site}` : site;
  const user = ctx.user;
  const wa = (a.whatsapp || '').replace(/\D/g, '');
  const nav = html`
    <a href="/academy">L'Academy</a>
    <a href="/corsi">Corsi</a>
    <a href="/formazione">Formazione</a>
    <a href="/call">Call gratuita</a>
    <a href="/contatti">Contatti</a>
    ${user ? (user.role === 'admin' ? html`<a href="/admin">Gestionale</a>` : html`<a href="/area">Area allieve</a>`) : html`<a href="/accedi">Area allieve</a>`}`;
  return raw(`<!doctype html>` + html`<html lang="it"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fullTitle}</title>
${description ? html`<meta name="description" content="${description}">` : ''}
${noindex ? raw('<meta name="robots" content="noindex">') : ''}
<meta property="og:title" content="${fullTitle}">
${description ? html`<meta property="og:description" content="${description}">` : ''}
${raw(ctx.siteBase ? `<link rel="canonical" href="${esc(ctx.siteBase + ctx.url.pathname)}">` : '')}
<meta property="og:type" content="website">
<meta property="og:image" content="${(ctx.siteBase || '') + (ogImage || '/static/img/logo-512.jpg')}">
<link rel="icon" href="/static/img/logo-192.jpg">
<link rel="stylesheet" href="/static/css/app.css?v=12">
${trackingScripts(ctx)}
</head><body>
<a class="skip" href="#main">Vai al contenuto</a>
${bare ? '' : html`<header class="site-header ${overlayHeader ? 'site-header-overlay' : ''}"><div class="wrap header-inner">
  <a class="brand" href="/" aria-label="${site} – Home"><img src="/static/img/logo-192.jpg" alt="Logo Mary Beauty Expert" width="56" height="56"></a>
  <details class="menu"><summary aria-label="Apri il menu">Menu</summary><nav class="nav-mobile">${nav}</nav></details>
  <nav class="nav" aria-label="Navigazione principale">${nav}</nav>
</div></header>`}
<main id="main">${flashBlock(ctx.flash)}${body}</main>
${bare ? '' : html`<footer class="site-footer site-footer-beauty"><div class="wrap"><div class="footer-beauty-copy">
  <img src="/static/img/logo-192.jpg" alt="" width="64" height="64">
  <p><strong>${site}</strong></p>
  ${a.email ? html`<p><a href="mailto:${a.email}">${a.email}</a></p>` : ''}
  ${a.phone ? html`<p><a href="tel:${a.phone}">${a.phone}</a></p>` : ''}
  <p class="social">
    ${wa ? html`<a href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
    ${a.instagram ? html`<a href="${a.instagram}" target="_blank" rel="noopener">Instagram</a>` : ''}
    ${a.facebook ? html`<a href="${a.facebook}" target="_blank" rel="noopener">Facebook</a>` : ''}
    ${a.tiktok ? html`<a href="${a.tiktok}" target="_blank" rel="noopener">TikTok</a>` : ''}
  </p>
  <p class="small"><a href="/privacy">Privacy</a> · <a href="/termini">Termini</a> · <a href="/cookie">Cookie</a> · <a href="/admin/accedi" rel="nofollow">Admin</a></p>
  ${a.company_info ? html`<p class="small">${a.company_info}</p>` : ''}
</div></div></footer>`}
${consentBanner(ctx)}
</body></html>`);
}

export function adminLayout(ctx, { title, body }) {
  const links = [
    ['/admin', 'Dashboard'], ['/admin/crm', 'Contatti CRM'], ['/admin/call/calendario', 'Calendario call'], ['/admin/vendite', 'Vendite'],
    ['/admin/corsi', 'Corsi'], ['/admin/allieve', 'Allieve'], ['/admin/attestati', 'Attestati'], ['/admin/landing', 'Landing'],
    ['/admin/recensioni', 'Recensioni'], ['/admin/sconti', 'Codici sconto'], ['/admin/statistiche', 'Statistiche'], ['/admin/impostazioni', 'Impostazioni'], ['/admin/email', 'Email'],
  ];
  const p = ctx.url.pathname;
  const nav = links.map(([href, label]) => html`<a href="${href}" ${(href === '/admin' ? p === '/admin' : p.startsWith(href.split('/').slice(0, 3).join('/'))) ? raw('aria-current="page"') : ''}>${label}</a>`);
  return raw(`<!doctype html>` + html`<html lang="it"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | Gestionale</title>
<link rel="icon" href="/static/img/logo-192.jpg"><link rel="stylesheet" href="/static/css/app.css?v=12">
</head><body class="admin">
<header class="admin-header"><a class="brand" href="/admin"><img src="/static/img/logo-192.jpg" alt="Logo" width="40" height="40"> Gestionale</a>
<details class="menu"><summary>Menu</summary><nav class="admin-nav-mobile">${nav}</nav></details>
<form method="post" action="/esci"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button class="btn btn-small btn-outline">Esci</button></form></header>
<div class="admin-shell"><nav class="admin-nav" aria-label="Gestionale">${nav}<a href="/" target="_blank">Vedi sito ↗</a></nav>
<main id="main" class="admin-main">${flashBlock(ctx.flash)}<h1>${title}</h1>${body}</main></div>
<script src="/static/js/admin.js" defer></script>
</body></html>`);
}

export function csrfField(ctx) { return html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`; }

export function errorPage(ctx, status, message) {
  return layout(ctx, { title: status === 404 ? 'Pagina non trovata' : 'Errore', noindex: true,
    body: html`<section class="wrap narrow"><h1>${status === 404 ? 'Pagina non trovata' : 'Si è verificato un problema'}</h1><p>${message}</p><p><a class="btn" href="/">Torna alla home</a></p></section>` });
}
