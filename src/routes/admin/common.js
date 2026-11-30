import { uiIcon } from '../../views/icons.js';
import { HttpError } from '../../http/core.js';
import { html, raw, centsToInput } from '../../views/html.js';
import { csrfField } from '../../views/layout.js';

export const int = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : null);
export const str = (v, n = 500) => String(v ?? '').trim().slice(0, n);
export const idParam = (ctx) => { const n = int(ctx.params.id); if (n === null) throw new HttpError(404, 'Elemento non trovato.'); return n; };

export function input(name, label, value = '', { type = 'text', help = '', required = false, attrs = '' } = {}) {
  return html`<div class="field"><label for="a-${name}">${label}${required ? ' *' : ''}</label>
    <input id="a-${name}" name="${name}" type="${type}" value="${value ?? ''}" ${required ? raw('required') : ''} ${raw(attrs)}>${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}
export function textarea(name, label, value = '', { rows = 4, help = '' } = {}) {
  return html`<div class="field"><label for="a-${name}">${label}</label><textarea id="a-${name}" name="${name}" rows="${rows}">${value ?? ''}</textarea>${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}
export function select(name, label, options, value, { help = '' } = {}) {
  return html`<div class="field"><label for="a-${name}">${label}</label><select id="a-${name}" name="${name}">
    ${options.map(([v, l]) => html`<option value="${v}" ${String(v) === String(value ?? '') ? raw('selected') : ''}>${l}</option>`)}</select>${help ? html`<p class="help">${help}</p>` : ''}</div>`;
}
export function checkbox(name, label, checked) {
  return html`<div class="check"><input type="checkbox" id="a-${name}" name="${name}" value="1" ${checked ? raw('checked') : ''}><label for="a-${name}">${label}</label></div>`;
}
export function money(name, label, cents, help = '') { return input(name, label, centsToInput(cents), { help: help || 'In euro, es. 450,00. Lascia vuoto se non definito.', attrs: 'inputmode="decimal"' }); }
export function postButton(ctx, action, label, { cls = 'btn btn-small btn-outline', confirm = '', hidden = {} } = {}) {
  return html`<form method="post" action="${action}" class="inline" ${confirm ? raw(`data-confirm="${confirm.replace(/"/g, '&quot;')}"`) : ''}>${csrfField(ctx)}
    ${Object.entries(hidden).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${cls}">${label}</button></form>`;
}

export function dateInput(d) {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function dateTimeInput(d) {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// CSV per Excel italiano (separatore ;) con protezione da formula injection
export function toCsv(rows, columns) {
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [columns.map(([, l]) => cell(l)).join(';'), ...rows.map((r) => columns.map(([k]) => cell(r[k])).join(';'))].join('\r\n');
}

const SIGS = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
  ['application/pdf', (b) => b.subarray(0, 4).toString('latin1') === '%PDF'],
];
const DOC_EXT = { '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8' };

// Salva un file caricato nel database dopo aver verificato il tipo reale dal contenuto.
export async function saveUpload(db, file, { isPublic = false, kind = 'image', maxBytes }) {
  if (!file) return null;
  if (file.data.length > maxBytes) throw new HttpError(413, `File troppo grande (massimo ${Math.round(maxBytes / 1048576)} MB).`);
  const sniffed = SIGS.find(([, test]) => test(file.data))?.[0];
  let mime = sniffed;
  if (kind === 'image' && !(mime && mime.startsWith('image/'))) throw new HttpError(400, 'Formato immagine non supportato (usa JPG, PNG, WEBP o GIF).');
  if (kind === 'material' && !mime) {
    const ext = (file.filename.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
    mime = DOC_EXT[ext];
    if (!mime) throw new HttpError(400, 'Formato non supportato (PDF, immagini, DOCX, XLSX, PPTX, ZIP, TXT).');
    if (ext !== '.txt' && file.data.subarray(0, 2).toString('latin1') !== 'PK') throw new HttpError(400, 'Il contenuto del file non corrisponde all\'estensione.');
  }
  const name = file.filename.replace(/[^\w.\- àèéìòù]/gi, '_').slice(0, 120) || 'file';
  const r = await db.query('INSERT INTO files(name, mime, size, data, is_public) VALUES ($1,$2,$3,$4,$5) RETURNING id', [name, mime, file.data.length, file.data, isPublic]);
  return r.rows[0].id;
}

export function pager(ctx, total, perPage) {
  const page = Math.max(1, int(ctx.query.p) || 1);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const q = new URLSearchParams(ctx.query);
  const link = (n) => { q.set('p', n); return `?${q}`; };
  const nav = pages > 1 ? html`<nav class="pager">${page > 1 ? html`<a href="${link(page - 1)}">${uiIcon('arrow-left')} Precedenti</a>` : ''}<span>Pagina ${page} di ${pages}</span>${page < pages ? html`<a href="${link(page + 1)}">Successivi ${uiIcon('arrow-right')}</a>` : ''}</nav>` : '';
  return { offset: (page - 1) * perPage, nav };
}

// Parser CSV (separatore ; , o tab, campi tra virgolette) → array di oggetti con intestazioni normalizzate
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/)[0] || '';
  const sep = [';', ',', '\t'].map((c) => [c, firstLine.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter((r) => r.some((c) => c.trim()));
  if (!clean.length) return [];
  const norm = (h) => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  const head = clean[0].map(norm);
  return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
