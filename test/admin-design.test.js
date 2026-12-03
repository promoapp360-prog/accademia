import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminLayout, layout } from '../src/views/layout.js';
import { studentLayout } from '../src/views/student-layout.js';
import { html } from '../src/views/html.js';

function ctx(path = '/admin') {
  return { url: new URL('https://example.test' + path), settings: { academy: {}, legal: {}, gifts: { enabled: false } },
    user: { first_name: 'Test', role: 'admin' }, cookies: {}, csrf: 'test-csrf' };
}
const render = path => String(adminLayout(ctx(path), { title: 'Riepilogo', body: html`<p>Dati reali</p>` }));

test('Il nuovo stile è limitato al gestionale, senza modificare sito pubblico e area allieve', () => {
  assert.match(render('/admin'), /admin-area\.css\?v=1/);
  assert.doesNotMatch(String(layout(ctx('/'), { title: 'Home', body: '' })), /admin-area\.css/);
  assert.doesNotMatch(String(studentLayout(ctx('/area'), { title: 'Area', body: '' })), /admin-area\.css/);
  const css = readFileSync('public/css/admin-area.css', 'utf8');
  assert.doesNotMatch(css, /overflow-x:\s*(hidden|clip)/);
  assert.match(css, /prefers-reduced-motion/);
});

test('Tutte le sezioni e i collegamenti esistenti rimangono disponibili nei due menu', () => {
  const page = render('/admin');
  for (const path of ['/admin', '/admin/crm', '/admin/call/calendario', '/admin/vendite', '/admin/regali', '/admin/corsi',
    '/admin/allieve', '/admin/attestati', '/admin/landing', '/admin/recensioni', '/admin/sconti', '/admin/statistiche',
    '/admin/impostazioni', '/admin/email', '/admin/profilo']) {
    assert.equal(page.split(`href="${path}"`).length - 1, path === '/admin' ? 3 : 2, path);
  }
  assert.match(page, /<details class="menu">/);
  assert.match(page, /href="#main"/);
});

test('I dettagli mantengono attiva la sezione corretta, incluso il calendario delle consulenze', () => {
  for (const [route, expected] of [['/admin', '/admin'], ['/admin/call/12', '/admin/call/calendario'],
    ['/admin/call', '/admin/call/calendario'], ['/admin/vendite/3/documenti', '/admin/vendite'],
    ['/admin/corsi/2', '/admin/corsi'], ['/admin/impostazioni', '/admin/impostazioni']]) {
    const active = [...render(route).matchAll(/<a href="([^"]+)" aria-current="page"/g)].map(match => match[1]);
    assert.deepEqual(active, [expected, expected], route);
  }
  assert.doesNotMatch(render('/admin/corsi-inesistente'), /aria-current="page"/);
});

test('Uscita protetta, noindex ed escaping dei dati sono conservati', () => {
  const page = String(adminLayout(ctx(), { title: '<script>prova</script>', body: html`<p>${'<testo>'}</p>` }));
  assert.match(page, /method="post" action="\/esci"/);
  assert.match(page, /name="_csrf" value="test-csrf"/);
  assert.match(page, /name="robots" content="noindex"/);
  assert.match(page, /&lt;script&gt;prova&lt;\/script&gt;/);
  assert.match(page, /&lt;testo&gt;/);
  assert.doesNotMatch(page, /<script>prova/);
});
