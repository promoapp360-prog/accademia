import { html, raw, esc } from './html.js';
import { uiIcon, brandIcon } from './icons.js';
import { hasGoogleConsent, hasMetaConsent } from '../services/tracking-consent.js';

function flashBlock(flash) {
  if (!flash) return '';
  return html`<div class="flash flash-${flash.t === 'err' ? 'err' : 'ok'}" role="status">${flash.m}</div>`;
}

function trackingScripts(ctx) {
  const t = ctx.settings.tracking || {};
  const useGoogle = hasGoogleConsent(ctx) && /^[A-Z0-9-]{4,30}$/i.test(t.google_tag_id || '');
  const useMeta = hasMetaConsent(ctx) && /^\d{5,20}$/.test(t.meta_pixel_id || '');
  if (!useGoogle && !useMeta) return '';
  const n = ctx.nonce; const parts = [];
  if (useGoogle) {
    parts.push(`<script nonce="${n}" async src="https://www.googletagmanager.com/gtag/js?id=${esc(t.google_tag_id)}"></script>`);
    parts.push(`<script nonce="${n}">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config',${JSON.stringify(t.google_tag_id)});</script>`);
  }
  if (useMeta) {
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
  if (ctx.cookies.mb_consent || ctx.url.pathname === '/cookie') return '';
  return html`<form class="consent" method="post" action="/consenso">
    <input type="hidden" name="_csrf" value="${ctx.csrf}">
    <input type="hidden" name="back" value="${ctx.url.pathname}">
    <div class="consent-top"><p>I cookie necessari servono al funzionamento del sito. Statistiche interne, servizi Google/Meta configurati e video esterni si attivano secondo le preferenze che scegli.</p>
      <button class="consent-close" type="submit" name="choice" value="necessary" aria-label="Chiudi e rifiuta i cookie facoltativi"></button></div>
    <p class="consent-links"><a href="/cookie">Leggi l’informativa sui cookie</a> · <a href="/cookie#preferenze">Personalizza le preferenze</a></p>
    <div class="row consent-actions"><button class="btn btn-small" name="choice" value="all">Accetta tutti</button>
    <button class="btn btn-small btn-outline" name="choice" value="necessary">Rifiuta i facoltativi</button></div>
  </form>`;
}

export function layout(ctx, { title, description = '', body, noindex = false, bare = false, ogImage = '', ogTitle = '', overlayHeader = false, minimal = false, stylesheets = [], moduleScripts = [] }) {
  const a = ctx.settings.academy || {};
  const site = a.name || 'Mary Beauty Expert Academy';
  const fullTitle = title ? `${title} | ${site}` : site;
  const metaDescription = String(description || (noindex ? '' : `${site}: corsi online di laminazione ciglia e sopracciglia, dalle basi alle tecniche avanzate.`)).replace(/\s+/g, ' ').trim().slice(0, 160);
  const canonical = !noindex && ctx.siteBase ? `${ctx.siteBase}${ctx.url.pathname}` : '';
  const imagePath = ogImage || '/static/img/logo-512.jpg';
  const socialImage = ctx.siteBase
    ? (/^https?:\/\//i.test(imagePath) ? imagePath : `${ctx.siteBase}${imagePath.startsWith('/') ? imagePath : `/${imagePath}`}`)
    : '';
  const user = ctx.user;
  const wa = (a.whatsapp || '').replace(/\D/g, '');
  const nav = html`
    <a href="/academy">L'Academy</a>
    <a href="/corsi">Corsi</a>
    <a href="/formazione">Come funziona</a>
    <a href="/#dicono-di-noi">Dicono di noi</a>
    <a href="/#potenziale-di-guadagno">Potenziale di guadagno</a>
    <a href="/call">Consulenza gratuita</a>
    ${ctx.settings.gifts?.enabled === false ? '' : html`<a href="/regala">Regala</a>`}
    <a href="/contatti">Contatti</a>
    ${user ? (user.role === 'admin' ? html`<a href="/admin">Gestionale</a>` : html`<a href="/area">Area allieve</a>`) : html`<a href="/accedi">Area allieve</a>`}`;
  return raw(`<!doctype html>` + html`<html lang="it"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fullTitle}</title>
${metaDescription ? html`<meta name="description" content="${metaDescription}">` : ''}
${noindex ? raw('<meta name="robots" content="noindex,follow">') : ''}
<meta property="og:title" content="${ogTitle || fullTitle}">
${metaDescription ? html`<meta property="og:description" content="${metaDescription}">` : ''}
<meta property="og:locale" content="it_IT"><meta property="og:site_name" content="${site}">
${canonical ? raw(`<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">`) : ''}
<meta property="og:type" content="website">
${socialImage ? html`<meta property="og:image" content="${socialImage}"><meta name="twitter:image" content="${socialImage}">` : ''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${ogTitle || fullTitle}">
${metaDescription ? html`<meta name="twitter:description" content="${metaDescription}">` : ''}
<link rel="icon" href="/static/img/logo-192.jpg">
<link rel="stylesheet" href="/static/css/app.css?v=48">
${stylesheets.map((href) => html`<link rel="stylesheet" href="${href}">`)}
<link rel="stylesheet" href="/static/css/mobile.css?v=1">
${orgJsonLd(ctx, site)}
${trackingScripts(ctx)}
</head><body data-media-consent="${ctx.cookies.mb_media === 'yes' ? 'yes' : 'no'}">
<a class="skip" href="#main">Vai al contenuto</a>
${bare ? '' : minimal ? html`<header class="site-header site-header-minimal"><div class="wrap header-inner">
  <a class="brand" href="/" aria-label="${site} – Pagina iniziale"><img src="/static/img/logo-192.jpg" alt="" width="56" height="56"><span class="brand-name" aria-hidden="true"><span class="brand-name-main">Mary Beauty</span><span class="brand-name-sub">Expert Academy</span></span></a></div></header>` : html`<header class="site-header ${overlayHeader ? 'site-header-overlay' : ''}"><div class="wrap header-inner">
  <a class="brand" href="/" aria-label="${site} – Pagina iniziale"><img src="/static/img/logo-192.jpg" alt="" width="56" height="56"><span class="brand-name" aria-hidden="true"><span class="brand-name-main">Mary Beauty</span><span class="brand-name-sub">Expert Academy</span></span></a>
  <details class="menu"><summary aria-label="Apri il menu">Menu</summary><nav class="nav-mobile">${nav}</nav></details>
  <nav class="nav" aria-label="Navigazione principale">${nav}</nav>
</div></header>`}
<main id="main">${flashBlock(ctx.flash)}${body}</main>
${bare ? '' : siteFooter(ctx, site, wa, minimal)}
${consentBanner(ctx)}
<script src="/static/js/site.js?v=3" defer></script>
<script src="/static/js/video-consent.js?v=1" defer></script>
${moduleScripts.map((src) => html`<script type="module" src="${src}"></script>`)}
</body></html>`);
}

const icon = (name, size = 24) => uiIcon(name, { size, className: 'f-icon' });

function siteFooter(ctx, site, wa, minimal = false) {
  const a = ctx.settings.academy || {};
  const groups = ctx.footer || [];
  const paymentBadges = [
    ['Visa', 'payment-visa.svg'], ['Mastercard', 'payment-mastercard.svg'],
    ['American Express', 'payment-amex.svg'], ['Maestro', 'payment-maestro.svg'],
    ['PayPal', 'payment-paypal.svg'], ['Klarna', 'brand-klarna.svg'],
    ['Apple Pay', 'brand-applepay.svg'], ['Google Pay', 'brand-googlepay.svg'],
  ];
  const socialBadge = (name, url, brand) => {
    const content = html`${brandIcon(brand)}<span>${name}</span>`;
    return url ? html`<a class="f-social-brand" href="${url}" target="_blank" rel="noopener">${content}</a>` : html`<span class="f-social-brand f-social-pending" aria-label="${name}: collegamento non ancora disponibile">${content}</span>`;
  };
  const year = new Date().getFullYear();
  const legalBar = html`<div class="f-legal"><div class="wrap">
    <p>© ${year} ${site}${a.company_info ? html` · ${a.company_info}` : ''}</p>
    <p class="f-legal-links"><a href="/privacy">Informativa sulla privacy</a><a href="/cookie">Informativa sui cookie</a><a href="/termini">Condizioni di vendita</a>
      <a href="/consenso/modifica">Preferenze sui cookie</a><a href="/admin/accedi" rel="nofollow">Amministrazione</a></p>
  </div></div>`;
  // Aree riservate (allieve e gestionale): solo la barra legale
  if (minimal || /^\/(area|admin)(\/|$)/.test(ctx.url.pathname)) return html`<footer class="site-footer-full site-footer-compact">${legalBar}</footer>`;
  // La fascia d'invito non si ripete dove la pagina ha già il suo invito alla call
  const invite = !/^\/(call(\/|$)|$)/.test(ctx.url.pathname);
  return html`<footer class="site-footer-full">
  ${invite ? html`<div class="site-footer site-footer-beauty"><div class="wrap"><div class="footer-beauty-copy">
    <p class="f-invite">Quale corso è adatto alla tua esperienza?</p>
    <p>Parlane con Mariangela in una consulenza gratuita, senza obbligo di acquisto.</p>
    <p><a class="btn" href="/call">${icon('phone', 18)}Prenota una consulenza</a></p>
  </div></div></div>` : ''}
  <div class="f-main"><div class="wrap f-grid">
    <div class="f-brand">
      <a href="/" aria-label="${site} – Pagina iniziale"><img src="/static/img/logo-192.jpg" alt="Logo Mary Beauty Expert" width="84" height="84"></a>
      <h2 class="f-title">Contattaci</h2>
      <div class="f-contacts">
        ${a.phone ? html`<a class="f-round" href="tel:${a.phone.replace(/\s/g, '')}" aria-label="Chiama ${a.phone}">${icon('phone')}</a>` : ''}
        ${wa ? html`<a class="f-round" href="https://wa.me/${wa}" target="_blank" rel="noopener" aria-label="Scrivici su WhatsApp">${brandIcon('whatsapp', { size: 24 })}</a>` : ''}
        ${a.email ? html`<a class="f-round" href="mailto:${a.email}" aria-label="Scrivi a ${a.email}">${icon('mail')}</a>` : ''}
        <a class="f-round" href="/call" aria-label="Prenota una consulenza gratuita">${icon('calendar-days')}</a>
      </div>
      ${a.phone || a.email ? html`<p class="f-small">${a.phone ? html`<a href="tel:${a.phone.replace(/\s/g, '')}">${a.phone}</a>` : ''}${a.phone && a.email ? html`<br>` : ''}${a.email ? html`<a href="mailto:${a.email}">${a.email}</a>` : ''}</p>` : ''}
      <form class="f-news" method="post" action="/newsletter">
        <h2 class="f-title">Aggiornamenti sui corsi</h2>
        <p>Ricevi le date dei nuovi corsi, le novità e le offerte riservate.</p>
        <input type="hidden" name="_csrf" value="${ctx.csrf}"><input type="hidden" name="back" value="${ctx.url.pathname}">
        <label class="sr-only" for="f-news-email">Email</label>
        <div class="f-news-row"><input id="f-news-email" type="email" name="email" placeholder="La tua email" required autocomplete="email"><button class="btn">Iscrivimi</button></div>
        <label class="f-check"><input type="checkbox" name="marketing" value="1" required><span>Acconsento a ricevere comunicazioni promozionali e dichiaro di aver letto l'<a href="/privacy">informativa sulla privacy</a>.</span></label>
        <div class="hp" aria-hidden="true"><label>Lascia vuoto<input name="website" tabindex="-1" autocomplete="off"></label></div>
      </form>
    </div>
    <div class="f-right">
      <div class="f-boxes">
        <div class="f-box">${icon('phone', 32)}<h2 class="f-title">Consulenza gratuita</h2><a class="btn btn-outline btn-small" href="/call">Prenota una consulenza</a></div>
        <div class="f-box">${icon('book-open', 32)}<h2 class="f-title">Come funziona</h2><a class="btn btn-outline btn-small" href="/formazione">Come seguire i corsi</a></div>
        <div class="f-box">${icon('heart', 32)}<h2 class="f-title">Seguici sui social</h2>
          <div class="f-social">
            ${socialBadge('Facebook', a.facebook, 'facebook')}
            ${socialBadge('Instagram', a.instagram, 'instagram')}
            ${a.tiktok ? socialBadge('TikTok', a.tiktok, 'tiktok') : ''}
            ${wa ? socialBadge('WhatsApp', `https://wa.me/${wa}`, 'whatsapp') : ''}
          </div>${!a.facebook || !a.instagram ? html`<p class="f-small">Collegamenti non ancora disponibili</p>` : ''}</div>
        <div class="f-box">${icon('credit-card', 32)}<h2 class="f-title">Metodi di pagamento</h2>
          <ul class="f-pay f-pay-logos" aria-label="Circuiti e servizi di pagamento">
            ${paymentBadges.map(([name, image]) => html`<li class="${name === 'Klarna' ? 'f-pay-klarna' : ''}"><img src="/static/img/${image}" alt="${name}" title="${name}" width="64" height="40"></li>`)}
          </ul><p class="f-pay-note">I metodi disponibili saranno confermati al momento dell’iscrizione.</p></div>
      </div>
      <nav class="f-links" aria-label="Corsi e Academy">
        ${groups.map((g, gi) => html`<div><h2 class="f-title">${g.name}</h2><ul>${g.items.map((i) => html`<li><a href="${i.href}">${i.label}</a></li>`)}${gi === groups.length - 1 ? html`<li><a href="/corsi">Tutti i corsi</a></li>` : ''}</ul></div>`)}
        <div><h2 class="f-title">L'Academy</h2><ul>
          <li><a href="/academy">L'Academy</a></li><li><a href="/formazione">Come seguire i corsi</a></li><li><a href="/call">Consulenza gratuita</a></li>
          ${ctx.settings.gifts?.enabled === false ? '' : html`<li><a href="/regala">Regala un corso o una gift card</a></li><li><a href="/riscatta">Riscatta un regalo</a></li>`}
          <li><a href="/contatti">Contatti</a></li><li><a href="/accedi">Area allieve</a></li>${ctx.settings.accounts?.registration_open ? html`<li><a href="/registrati">Registrati all’area allieve</a></li>` : ''}</ul></div>
      </nav>
    </div>
  </div></div>
  ${legalBar}
</footer>`;
}

function orgJsonLd(ctx, site) {
  if (!ctx.siteBase) return '';
  const a = ctx.settings.academy || {};
  const organizationId = `${ctx.siteBase}/#organization`;
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'EducationalOrganization', '@id': organizationId, name: site, url: `${ctx.siteBase}/`, logo: `${ctx.siteBase}/static/img/logo-512.jpg`,
      ...(a.email ? { email: a.email } : {}), ...(a.phone ? { telephone: a.phone } : {}), sameAs: [a.instagram, a.facebook, a.tiktok].filter(Boolean) },
    { '@type': 'WebSite', '@id': `${ctx.siteBase}/#website`, url: `${ctx.siteBase}/`, name: site, inLanguage: 'it-IT', publisher: { '@id': organizationId } },
  ] };
  return raw(`<script type="application/ld+json" nonce="${ctx.nonce}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
}

export function adminLayout(ctx, { title, body }) {
  const groups = [
    ['Attività', [['/admin', 'Riepilogo'], ['/admin/crm', 'Contatti CRM'], ['/admin/call/calendario', 'Calendario consulenze'], ['/admin/vendite', 'Vendite'], ['/admin/regali', 'Regali']]],
    ['Formazione', [['/admin/corsi', 'Corsi'], ['/admin/allieve', 'Allieve'], ['/admin/attestati', 'Attestati']]],
    ['Presenza online', [['/admin/landing', 'Pagine promozionali'], ['/admin/recensioni', 'Recensioni'], ['/admin/sconti', 'Codici sconto'], ['/admin/statistiche', 'Statistiche']]],
    ['Account', [['/admin/impostazioni', 'Impostazioni'], ['/admin/email', 'Email'], ['/admin/profilo', 'Il mio profilo']]],
  ];
  const p = ctx.url.pathname;
  const nav = groups.map(([group, links]) => html`<section class="admin-nav-group" aria-label="${group}">
    <h2>${group}</h2>
    ${links.map(([href, label]) => {
      const section = href.split('/').slice(0, 3).join('/');
      const active = section === '/admin' ? p === section : p === section || p.startsWith(section + '/');
      return html`<a href="${href}" ${active ? raw('aria-current="page"') : ''}>${label}</a>`;
    })}
  </section>`);
  return raw(`<!doctype html>` + html`<html lang="it"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | Gestionale</title>
<link rel="icon" href="/static/img/logo-192.jpg"><link rel="stylesheet" href="/static/css/app.css?v=48"><link rel="stylesheet" href="/static/css/admin-area.css?v=1">
</head><body class="admin">
<a class="admin-skip" href="#main">Vai al contenuto</a>
<header class="admin-header"><a class="brand" href="/admin"><img src="/static/img/logo-192.jpg" alt="Logo Mary Beauty Expert Academy" width="40" height="40"><span>Gestionale<small>Area privata</small></span></a>
<details class="menu"><summary>Menu</summary><nav class="admin-nav-mobile" aria-label="Navigazione gestionale">${nav}<a class="admin-site-link" href="/" target="_blank" rel="noopener">Vedi sito ${uiIcon('external-link', { size: 16 })}</a></nav></details>
<form method="post" action="/esci"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button class="btn btn-small btn-outline" type="submit">Esci</button></form></header>
<div class="admin-shell"><nav class="admin-nav" aria-label="Gestionale">${nav}<a class="admin-site-link" href="/" target="_blank" rel="noopener">Vedi sito ${uiIcon('external-link', { size: 16 })}</a></nav>
<main id="main" class="admin-main">${flashBlock(ctx.flash)}<h1>${title}</h1>${body}</main></div>
<script src="/static/js/admin.js?v=2" defer></script>
</body></html>`);
}

export function csrfField(ctx) { return html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`; }

export function errorPage(ctx, status, message) {
  return layout(ctx, { title: status === 404 ? 'Pagina non trovata' : 'Errore', noindex: true,
    body: html`<section class="wrap narrow block error-page"><h1>${status === 404 ? 'Pagina non trovata' : 'Si è verificato un problema'}</h1><p>${message}</p>
      <div class="btn-row"><a class="btn" href="/corsi">Scopri i corsi</a><a class="btn btn-outline" href="/">Torna alla home</a></div></section>` });
}
