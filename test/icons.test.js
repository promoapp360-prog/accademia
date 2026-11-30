import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { uiIcon, brandIcon } from '../src/views/icons.js';
import { layout, adminLayout } from '../src/views/layout.js';
import { raw } from '../src/views/html.js';

test('Le icone Lucide locali hanno griglia, tratto e attributi accessibili coerenti', () => {
  const names = ['phone', 'mail', 'calendar-days', 'book-open', 'heart', 'credit-card', 'award', 'star', 'arrow-left', 'arrow-right', 'external-link', 'chevron-left', 'chevron-right', 'check', 'plus'];
  for (const name of names) {
    const icon = String(uiIcon(name));
    assert.match(icon, /viewBox="0 0 24 24"/, name);
    assert.match(icon, /width="18" height="18"/, name);
    assert.match(icon, /stroke="currentColor" stroke-width="2"/, name);
    assert.match(icon, /stroke-linecap="round" stroke-linejoin="round"/, name);
    assert.match(icon, /aria-hidden="true" focusable="false"/, name);
    assert.match(icon, /<(path|rect|circle|line)\b/, name);
    assert.doesNotMatch(icon, /undefined|<script|https?:\/\/(?!www.w3.org)/, name);
  }
});

test('La scala è esplicita, le classi sono protette e i nomi non permettono accesso ai file', () => {
  for (const size of [16, 18, 20, 24, 32, 36, 40]) {
    assert.ok(String(uiIcon('phone', { size })).includes(`width="${size}" height="${size}"`));
  }
  assert.throws(() => uiIcon('../package.json'), RangeError);
  assert.throws(() => brandIcon('../package.json'), RangeError);
  assert.throws(() => uiIcon('phone', { size: '18" onload="test' }), RangeError);
  const icon = String(uiIcon('phone', { className: 'test" onload="alert(1)' }));
  assert.doesNotMatch(icon, / onload="/);
  assert.match(icon, /&quot;/);
});

function context(academy = {}) {
  return {
    settings: { academy }, url: new URL('https://academy.example.test/'),
    csrf: 'csrf-di-prova', query: {}, cookies: {}, user: null,
  };
}

test('Il footer mantiene destinazioni, nomi accessibili, loghi social e circuiti di pagamento', () => {
  const ctx = context({
    phone: '+390000000000', whatsapp: '+390000000001', email: 'info@example.test',
    facebook: 'https://social.example.test/facebook',
    instagram: 'https://social.example.test/instagram',
    tiktok: 'https://social.example.test/tiktok',
  });
  const page = String(layout(ctx, { body: raw('') }));
  for (const name of ['facebook', 'instagram', 'whatsapp', 'tiktok']) {
    assert.match(page, new RegExp(`data-brand-icon="${name}"`));
    assert.match(String(brandIcon(name)), /fill="currentColor" stroke="none"/);
  }
  assert.match(page, /href="https:\/\/wa.me\/390000000001"/);
  assert.match(page, /aria-label="Scrivici su WhatsApp"/);
  assert.match(page, /href="\/call"/);
  assert.match(page, /href="https:\/\/social.example.test\/facebook"/);
  assert.match(page, /href="https:\/\/social.example.test\/instagram"/);
  assert.doesNotMatch(page, /data-lucide="chat"/);
  for (const file of ['payment-visa.svg', 'payment-mastercard.svg', 'payment-amex.svg', 'payment-maestro.svg', 'payment-paypal.svg', 'brand-klarna.svg', 'brand-applepay.svg', 'brand-googlepay.svg']) {
    assert.ok(page.includes(file), file);
  }
});

test('I social senza collegamento non diventano link fittizi e il gestionale usa le stesse icone', () => {
  const ctx = context();
  const page = String(layout(ctx, { body: raw('') }));
  assert.match(page, /Instagram: collegamento non ancora disponibile/);
  assert.match(page, /Facebook: collegamento non ancora disponibile/);
  assert.doesNotMatch(page, /href="#"|wa.me/);
  ctx.user = { role: 'admin', first_name: 'Utente di prova' };
  const admin = String(adminLayout(ctx, { title: 'Prova', body: raw('') }));
  assert.match(admin, /data-lucide="external-link"/);
  assert.match(admin, /<meta name="robots" content="noindex">/);
});

test('Le maschere CSS condividono i file Lucide e i controlli social hanno bersagli di almeno 44px', () => {
  const css = fs.readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
  for (const [, name] of css.matchAll(/mask:\s*url\('\/static\/icons\/([a-z-]+)\.svg'\)/g)) {
    const svg = fs.readFileSync(new URL(`../public/icons/${name}.svg`, import.meta.url), 'utf8');
    assert.match(svg, /stroke-width="2"/);
  }
  assert.match(css, /\.f-social \.f-social-brand\s*\{[^}]*min-height: 44px/);
  assert.doesNotMatch(css, /content:\s*['"][✦✓+]['"]/);
});

test('La conferma di copia usa Lucide tramite CSS e ripristina il pulsante senza emoji', async () => {
  const listeners = new Map();
  const classes = new Set();
  let restore;
  const btn = {
    textContent: 'Copia', getAttribute: () => 'campo',
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
  };
  const field = { value: 'valore-di-prova', select: () => {} };
  const sandbox = {
    document: {
      addEventListener: (event, fn) => listeners.set(event, fn),
      getElementById: () => field, querySelectorAll: () => [],
    },
    navigator: { clipboard: { writeText: async (value) => assert.equal(value, field.value) } },
    setTimeout: (fn) => { restore = fn; },
  };
  vm.runInNewContext(fs.readFileSync(new URL('../public/js/admin.js', import.meta.url), 'utf8'), sandbox);
  listeners.get('click')({ target: { closest: () => btn } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(btn.textContent, 'Copiato');
  assert.ok(classes.has('is-copied'));
  restore();
  assert.equal(btn.textContent, 'Copia');
  assert.equal(classes.size, 0);
});
