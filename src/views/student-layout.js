import { html, raw } from './html.js';
import { uiIcon } from './icons.js';
import { csrfField, layout } from './layout.js';

const navItems = [
  ['/area', 'La mia area', 'heart', 'dashboard'],
  ['/area/corsi', 'I miei corsi', 'book-open', 'courses'],
  ['/area/esplora', 'Esplora i corsi', 'arrow-right', 'catalog'],
  ['/area/carrello', 'Carrello', 'credit-card', 'cart'],
  ['/area/acquisti', 'I miei acquisti', 'credit-card', 'orders'],
  ['/area/materiali', 'Materiali', 'book-open', 'materials'],
  ['/area/attestati', 'Attestati', 'award', 'certificates'],
  ['/area/profilo', 'Profilo', 'heart', 'profile'],
  ['/area/assistenza', 'Assistenza', 'mail', 'support'],
];

function isActive(path, key) {
  if (key === 'dashboard') return path === '/area' || path === '/area/';
  if (key === 'courses') return path === '/area/corsi' || path.startsWith('/area/corsi/') || path.startsWith('/area/lezioni/');
  if (key === 'catalog') return path === '/area/esplora' || path.startsWith('/area/esplora/');
  if (key === 'cart') return path === '/area/carrello' || path.startsWith('/area/carrello/');
  if (key === 'orders') return path === '/area/acquisti' || path.startsWith('/area/acquisti/');
  if (key === 'materials') return path === '/area/materiali' || path.startsWith('/area/materiali/');
  if (key === 'certificates') return path === '/area/attestati' || path.startsWith('/area/attestati/');
  if (key === 'profile') return path === '/area/profilo' || path.startsWith('/area/profilo/');
  if (key === 'support') return path === '/area/assistenza' || path.startsWith('/area/assistenza/');
  return false;
}

function initials(firstName, lastName) {
  return `${String(firstName || '').trim().slice(0, 1)}${String(lastName || '').trim().slice(0, 1)}`.toLocaleUpperCase('it-IT') || 'M';
}

export function studentLayout(ctx, { title, body, stylesheets = [] }) {
  const academy = ctx.settings?.academy || {};
  const academyName = academy.name || 'Mary Beauty Expert Academy';
  const pathname = ctx.url?.pathname || '/area';
  const user = ctx.user || {};
  const shell = html`<div class="student-area">
    <div class="sa-frame">
      <header class="sa-topbar">
        <a class="sa-brand" href="/area" aria-label="${academyName}, vai alla tua area">
          <img src="/static/img/logo-192.jpg" alt="" width="48" height="48">
          <span class="sa-brand-copy"><strong>${academyName}</strong><span>Il tuo spazio di apprendimento</span></span>
        </a>
        <div class="sa-top-actions">
          <span class="sa-user-mark" aria-label="Profilo di ${user.first_name || ''}">${initials(user.first_name, user.last_name)}</span>
          <form class="sa-logout" method="post" action="/esci">${csrfField(ctx)}<button type="submit">Esci</button></form>
        </div>
      </header>
      <div class="sa-layout">
        <nav class="sa-nav" aria-label="Navigazione area allieve">
          ${navItems.map(([href, label, icon, key], index) => html`<a href="${href}" class="${index === navItems.length - 1 ? 'sa-nav-secondary' : ''}" ${isActive(pathname, key) ? raw('aria-current="page"') : ''}>${uiIcon(icon, { size: 18 })}<span>${label}</span></a>`)}
        </nav>
        <div class="sa-content">${body}</div>
      </div>
      <footer class="sa-area-footer">
        <div class="sa-area-footer-inner">
          <p>© ${new Date().getFullYear()} ${academyName}${academy.company_info ? html` · ${academy.company_info}` : ''}</p>
          <nav aria-label="Informazioni e collegamenti">
            <a href="/academy">L’Academy</a><a href="/contatti">Contatti</a>
            <a href="/privacy">Privacy</a><a href="/cookie">Cookie</a><a href="/termini">Condizioni</a>
            <a href="/consenso/modifica">Preferenze sui cookie</a>
          </nav>
          <p class="sa-credit">Sviluppato da <a href="https://promoapp.it" target="_blank" rel="noopener noreferrer">PromoApp</a></p>
        </div>
      </footer>
    </div>
  </div>`;

  return layout(ctx, {
    title,
    body: shell,
    noindex: true,
    bare: true,
    stylesheets: ['/static/css/student-area.css', ...stylesheets],
  });
}
