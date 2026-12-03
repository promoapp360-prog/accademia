// Template HTML con escaping automatico di tutti i valori interpolati.
export class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s ?? ''));

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Safe(out);
}

// Testo multilinea -> paragrafi (sicuro)
export function paragraphs(text) {
  const t = String(text || '').trim();
  if (!t) return raw('');
  return raw(t.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''));
}

// Elenco puntato da testo con una voce per riga
export function bulletList(text) {
  const items = String(text || '').split('\n').map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  if (!items.length) return raw('');
  return raw('<ul class="list">' + items.map((i) => `<li>${esc(i)}</li>`).join('') + '</ul>');
}

export function euro(cents) {
  if (cents === null || cents === undefined) return '';
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

export function dateIt(d, withTime = false) {
  if (!d) return '';
  const opts = { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
  return new Intl.DateTimeFormat('it-IT', opts).format(new Date(d));
}

export function parseEuroToCents(v) {
  const s = String(v ?? '').trim().replace(/€/g, '').replace(/\s/g, '');
  if (!s) return null;
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(norm);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n * 100);
}

export function centsToInput(c) {
  if (c === null || c === undefined) return '';
  return (c / 100).toFixed(2).replace('.', ',');
}

// Converte un URL video (YouTube/Vimeo) in un URL di incorporamento consentito
export function videoEmbed(url) {
  if (!url) return null;
  let u; try { u = new URL(url); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    const id = u.searchParams.get('v') || (/^\/(embed|shorts|live)\//.test(u.pathname) ? u.pathname.split('/')[2] : null);
    if (id && /^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
  }
  if (host === 'youtu.be') { const id = u.pathname.slice(1); if (/^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`; }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = u.pathname.split('/').filter(Boolean).pop();
    if (/^\d+$/.test(id)) return `https://player.vimeo.com/video/${id}`;
  }
  return null;
}

export function safeUrl(url) {
  try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; }
}

export function videoBlock(url, title = 'Video', { eager = false } = {}) {
  const src = videoEmbed(url);
  if (!src) return safeUrl(url) ? html`<p><a class="btn btn-outline" href="${safeUrl(url)}" target="_blank" rel="noopener">Guarda il video</a></p>` : raw('');
  const provider = src.includes('youtube-nocookie.com') ? 'YouTube' : 'Vimeo';
  return html`<div class="video video-consent" data-video-src="${src}" data-video-title="${title}" data-video-loading="${eager ? 'eager' : 'lazy'}">
    <div class="video-consent-copy"><p><strong>${title}</strong></p>
      <p>Caricando il video autorizzi la connessione a ${provider}, che riceverà dati del browser e della connessione. La scelta vale solo per questo lettore e non attiva il marketing. <a href="/cookie#preferenze">Informazioni e preferenze</a>.</p>
      <button class="btn btn-small btn-outline" type="button" data-load-video>Carica video ${provider}</button>
      <noscript><p>Per caricare il lettore è necessario abilitare JavaScript.</p></noscript>
    </div></div>`;
}
