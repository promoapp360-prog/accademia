import { readFileSync } from 'node:fs';
import { esc, raw } from './html.js';

// Official, pre-optimized Lucide SVGs; ISC/MIT attribution lives with the assets.
// Brand marks are Simple Icons (CC0), deliberately not generic UI substitutes.
const uiNames = new Set(['phone', 'mail', 'calendar-days', 'book-open', 'heart', 'credit-card', 'award', 'star', 'arrow-left', 'arrow-right', 'external-link', 'chevron-left', 'chevron-right', 'check', 'plus', 'gift', 'lock']);
const brandNames = new Set(['facebook', 'instagram', 'whatsapp', 'tiktok']);
const sizes = new Set([16, 18, 20, 24, 32, 36, 40]);
const shapes = new Map();

function shape(name, brand) {
  const names = brand ? brandNames : uiNames;
  if (!names.has(name)) throw new RangeError(`Icona sconosciuta: ${name}`);
  const key = `${brand ? 'brand' : 'ui'}:${name}`;
  if (!shapes.has(key)) {
    const file = brand ? `img/brand-${name}.svg` : `icons/${name}.svg`;
    const svg = readFileSync(new URL(`../../public/${file}`, import.meta.url), 'utf8');
    const body = svg.replace(/^[\s\S]*?<svg\b[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, '').replace(/<title>[\s\S]*?<\/title>/g, '').trim();
    if (!body || /<(?:script|foreignObject)\b|\bon\w+=/i.test(body)) throw new Error(`SVG non valido: ${name}`);
    shapes.set(key, body);
  }
  return shapes.get(key);
}

function render(name, { size = 18, className = '', filled = false } = {}, brand = false) {
  if (!sizes.has(size)) throw new RangeError(`Dimensione icona non valida: ${size}`);
  const classes = `ui-icon ui-icon--${size} ${brand ? 'brand-icon ' : ''}${className}`.trim();
  return raw(`<svg xmlns="http://www.w3.org/2000/svg" class="${esc(classes)}" data-${brand ? 'brand-icon' : 'lucide'}="${name}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${brand || filled ? 'currentColor' : 'none'}" stroke="${brand ? 'none' : 'currentColor'}"${brand ? '' : ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true" focusable="false">${shape(name, brand)}</svg>`);
}

export const uiIcon = (name, options) => render(name, options);
export const brandIcon = (name, options) => render(name, options, true);
