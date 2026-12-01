// Layout HTML delle email di servizio, coordinato con il sito (nero, rosa cipria, titoli serif).
// Ogni email è descritta da "blocchi": da questi si generano sia l'HTML (tabelle e stili in linea,
// compatibili con Gmail, Apple Mail e Outlook) sia la versione solo testo.
import { esc } from '../views/html.js';

const C = {
  black: '#0d0d0d', ink: '#1d1d1f', text: '#3a3a3c', muted: '#7a7378', pink: '#f2aab8', pinkDark: '#a04a60',
  pinkSoft: '#fbe9ed', line: '#efe4e7', white: '#ffffff', gold: '#d8b47a',
};
const SERIF = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
const SANS = "'Jost', 'Helvetica Neue', Helvetica, Arial, sans-serif";

// Immagine del logo: allegata al messaggio (cid:logo) oppure servita dal sito nell'anteprima del gestionale
export const LOGO_CID = 'cid:logo';

const p = (s) => `<p style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.65;color:${C.text};">${s}</p>`;
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

function button(label, href, { variant = 'dark' } = {}) {
  const bg = variant === 'pink' ? C.pink : C.black;
  const fg = variant === 'pink' ? C.black : C.white;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
    <td align="center" bgcolor="${bg}" style="border-radius:999px;background:${bg};">
      <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${SANS};font-size:15px;font-weight:600;letter-spacing:.04em;color:${fg};text-decoration:none;border-radius:999px;">${esc(label)}</a>
    </td></tr></table>`;
}

function details(rows) {
  const tr = rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v], i) => `<tr>
    <td style="padding:12px 18px;${i ? `border-top:1px solid ${C.white};` : ''}font-family:${SANS};font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:${C.pinkDark};width:38%;vertical-align:top;">${esc(k)}</td>
    <td style="padding:12px 18px;${i ? `border-top:1px solid ${C.white};` : ''}font-family:${SANS};font-size:15px;color:${C.ink};font-weight:500;vertical-align:top;">${nl2br(v)}</td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;background:${C.pinkSoft};border-radius:12px;">${tr}</table>`;
}

function quote(text, author) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 26px;"><tr>
    <td style="border-left:3px solid ${C.pink};padding:6px 0 6px 20px;">
      <p style="margin:0;font-family:${SERIF};font-size:21px;line-height:1.45;font-style:italic;color:${C.ink};">“${nl2br(text)}”</p>
      ${author ? `<p style="margin:10px 0 0;font-family:${SANS};font-size:14px;color:${C.muted};">— ${esc(author)}</p>` : ''}
    </td></tr></table>`;
}

function steps(items) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;">${items.map((t, i) => `<tr>
    <td width="44" style="padding:0 0 14px;vertical-align:top;">
      <div style="width:30px;height:30px;line-height:30px;border-radius:50%;background:${C.pinkSoft};color:${C.pinkDark};text-align:center;font-family:${SERIF};font-size:17px;font-weight:700;">${i + 1}</div></td>
    <td style="padding:4px 0 14px;font-family:${SANS};font-size:15px;line-height:1.55;color:${C.text};vertical-align:top;">${esc(t)}</td></tr>`).join('')}</table>`;
}

function note(text) {
  return `<p style="margin:0 0 16px;padding:14px 18px;background:#faf7f8;border-radius:10px;font-family:${SANS};font-size:13px;line-height:1.6;color:${C.muted};">${nl2br(text)}</p>`;
}

function alert(text) {
  return `<p style="margin:0 0 20px;padding:12px 16px;border:1px dashed ${C.pinkDark};border-radius:10px;font-family:${SANS};font-size:14px;font-weight:600;color:${C.pinkDark};text-align:center;">${esc(text)}</p>`;
}

// Biglietto regalo: cornice nera con filetto rosa, importo o corso, codice da riscattare
function giftCard({ label, title, value, code, until }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 28px;"><tr>
    <td bgcolor="${C.black}" style="background:${C.black};border-radius:18px;padding:6px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.pink};border-radius:14px;"><tr>
        <td align="center" style="padding:30px 24px 28px;">
          <p style="margin:0 0 6px;font-family:${SANS};font-size:11px;letter-spacing:.32em;text-transform:uppercase;color:${C.pink};">${esc(label)}</p>
          <p style="margin:0 0 4px;font-family:${SERIF};font-size:16px;letter-spacing:.08em;color:${C.gold};">Mary Beauty Expert Academy</p>
          ${value ? `<p style="margin:14px 0 2px;font-family:${SERIF};font-size:48px;line-height:1.05;font-weight:600;color:${C.white};">${esc(value)}</p>` : ''}
          ${title ? `<p style="margin:${value ? '6px' : '16px'} 0 0;font-family:${SERIF};font-size:${value ? '20px' : '30px'};line-height:1.2;font-weight:600;color:${C.white};">${esc(title)}</p>` : ''}
          ${code ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 0;"><tr>
            <td style="border:1px dashed ${C.pink};border-radius:10px;padding:12px 22px;">
              <p style="margin:0 0 2px;font-family:${SANS};font-size:10px;letter-spacing:.28em;text-transform:uppercase;color:${C.pink};text-align:center;">Codice regalo</p>
              <p style="margin:0;font-family:'Courier New', Courier, monospace;font-size:22px;letter-spacing:.14em;font-weight:700;color:${C.white};text-align:center;">${esc(code)}</p>
            </td></tr></table>` : ''}
          ${until ? `<p style="margin:16px 0 0;font-family:${SANS};font-size:12px;color:#bdb6ba;">Valido fino al ${esc(until)}</p>` : ''}
        </td></tr></table>
    </td></tr></table>`;
}

function blockHtml(b) {
  switch (b.type) {
    case 'p': return p(b.html ?? nl2br(b.text));
    case 'button': return b.href ? button(b.label, b.href, b) : '';
    case 'details': return details(b.rows);
    case 'quote': return b.text ? quote(b.text, b.author) : '';
    case 'steps': return `${b.title ? `<p style="margin:8px 0 14px;font-family:${SERIF};font-size:22px;font-weight:600;color:${C.ink};">${esc(b.title)}</p>` : ''}${steps(b.items)}`;
    case 'note': return note(b.text);
    case 'alert': return alert(b.text);
    case 'gift': return giftCard(b);
    case 'divider': return `<div style="height:1px;background:${C.line};margin:8px 0 24px;line-height:1px;font-size:1px;">&nbsp;</div>`;
    case 'link': return b.href ? p(`${esc(b.before || '')}<a href="${esc(b.href)}" style="color:${C.pinkDark};word-break:break-all;">${esc(b.label || b.href)}</a>`) : '';
    default: return '';
  }
}

function blockText(b) {
  switch (b.type) {
    case 'p': return b.text ?? String(b.html || '').replace(/<[^>]+>/g, '');
    case 'button': return b.href ? `${b.label}:\n${b.href}` : '';
    case 'details': return b.rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${v}`).join('\n');
    case 'quote': return b.text ? `"${b.text}"${b.author ? `\n— ${b.author}` : ''}` : '';
    case 'steps': return `${b.title ? `${b.title}\n` : ''}${b.items.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
    case 'note': case 'alert': return b.text;
    case 'gift': return [b.label.toUpperCase(), b.value, b.title, b.code ? `Codice regalo: ${b.code}` : '', b.until ? `Valido fino al ${b.until}` : ''].filter(Boolean).join('\n');
    case 'link': return b.href ? `${b.before || ''}${b.href}` : '';
    default: return '';
  }
}

function footerHtml(a) {
  const contacts = [
    a.email ? `<a href="mailto:${esc(a.email)}" style="color:${C.pink};text-decoration:none;">${esc(a.email)}</a>` : '',
    a.phone ? `<a href="tel:${esc(String(a.phone).replace(/\s/g, ''))}" style="color:${C.pink};text-decoration:none;">${esc(a.phone)}</a>` : '',
  ].filter(Boolean).join('&nbsp;&nbsp;·&nbsp;&nbsp;');
  const social = [['Instagram', a.instagram], ['Facebook', a.facebook], ['TikTok', a.tiktok]]
    .filter(([, u]) => /^https:\/\//.test(u || ''))
    .map(([n, u]) => `<a href="${esc(u)}" style="color:#d9d2d5;text-decoration:none;">${n}</a>`).join('&nbsp;&nbsp;·&nbsp;&nbsp;');
  return `<tr><td bgcolor="${C.black}" style="background:${C.black};padding:30px 36px;border-radius:0 0 18px 18px;" align="center">
    <p style="margin:0 0 8px;font-family:${SERIF};font-size:20px;color:${C.white};">${esc(a.name || 'Mary Beauty Expert Academy')}</p>
    ${contacts ? `<p style="margin:0 0 8px;font-family:${SANS};font-size:13px;">${contacts}</p>` : ''}
    ${social ? `<p style="margin:0 0 8px;font-family:${SANS};font-size:13px;">${social}</p>` : ''}
    ${a.company_info ? `<p style="margin:10px 0 0;font-family:${SANS};font-size:11px;line-height:1.5;color:#8d878a;">${nl2br(a.company_info)}</p>` : ''}
  </td></tr>`;
}

// Restituisce { html, text } a partire dai blocchi. logoSrc: cid:logo (email reali) o URL (anteprima)
export function renderEmail(settings, { preheader = '', eyebrow = '', title = '', greeting = '', blocks = [], signoff = true }, { logoSrc = LOGO_CID } = {}) {
  const a = settings?.academy || {};
  const name = a.name || 'Mary Beauty Expert Academy';
  const teacher = a.teacher_name ? String(a.teacher_name).split(' ')[0] : 'Mariangela';
  const all = [...(greeting ? [{ type: 'p', text: greeting }] : []), ...blocks];
  const sign = signoff ? `<p style="margin:8px 0 0;font-family:${SANS};font-size:15px;line-height:1.6;color:${C.text};">Con affetto,<br><span style="font-family:${SERIF};font-size:22px;font-style:italic;color:${C.ink};">${esc(teacher)}</span><br><span style="font-size:13px;color:${C.muted};">${esc(name)}</span></p>` : '';
  const htmlOut = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title>
<style>@media (max-width:620px){.mb-pad{padding-left:22px!important;padding-right:22px!important}.mb-title{font-size:30px!important}}a{color:${C.pinkDark}}</style></head>
<body style="margin:0;padding:0;background:${C.pinkSoft};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.pinkSoft}" style="background:${C.pinkSoft};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:${C.white};border-radius:18px;">
  <tr><td bgcolor="${C.black}" align="center" style="background:${C.black};padding:28px 24px 24px;border-radius:18px 18px 0 0;">
    <img src="${esc(logoSrc)}" width="64" height="64" alt="" style="display:block;border:0;border-radius:50%;margin:0 auto 12px;">
    <p style="margin:0;font-family:${SERIF};font-size:28px;line-height:1.1;color:${C.white};letter-spacing:.02em;">Mary Beauty</p>
    <p style="margin:4px 0 0;font-family:${SANS};font-size:11px;letter-spacing:.38em;text-transform:uppercase;color:${C.pink};">Expert Academy</p>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:4px;background:${C.pink};">&nbsp;</td></tr>
  <tr><td class="mb-pad" style="padding:40px 44px 34px;">
    ${eyebrow ? `<p style="margin:0 0 10px;font-family:${SANS};font-size:12px;letter-spacing:.24em;text-transform:uppercase;color:${C.pinkDark};font-weight:600;">${esc(eyebrow)}</p>` : ''}
    ${title ? `<h1 class="mb-title" style="margin:0 0 22px;font-family:${SERIF};font-size:36px;line-height:1.15;font-weight:600;color:${C.ink};">${esc(title)}</h1>` : ''}
    ${all.map(blockHtml).join('\n')}
    ${sign}
  </td></tr>
  ${footerHtml(a)}
</table>
<p style="margin:18px 0 0;font-family:${SANS};font-size:11px;color:${C.muted};">Email di servizio inviata da ${esc(name)}.</p>
</td></tr></table></body></html>`;
  const text = [title, '', ...all.map(blockText).filter(Boolean).flatMap((t) => [t, '']), signoff ? `${teacher}\n${name}` : name].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { html: htmlOut, text };
}
