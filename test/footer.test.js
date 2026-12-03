// Piè di pagina completo: collegamenti ai corsi, newsletter con consenso, recesso online, dati strutturati senza prezzi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, Client, ADMIN } from './helpers.js';
import { invalidateSettings } from '../src/services/settings.js';
import { invalidateFooter } from '../src/services/footer.js';

let ctx;
before(async () => { ctx = await setup({ env: { PUBLIC_BASE_URL: 'https://academy.example.test' } }); invalidateFooter(); });
after(() => ctx.close());

test('il footer elenca i corsi pubblicati, i link dell\'Academy e il recesso; mai nel gestionale', async () => {
  const c = new Client(ctx.base);
  const p = await c.get('/');
  const footer = p.text.slice(p.text.indexOf('<footer'));
  const slugs = (await ctx.db.query(`SELECT slug FROM courses WHERE status = 'published'`)).rows.map((r) => r.slug);
  for (const s of slugs) assert.ok(footer.includes(`/corsi/${s}"`), `link a ${s}`);
  for (const h of ['/academy', '/formazione', '/call', '/contatti', '/privacy', '/cookie', '/termini', '/recesso', '/admin/accedi']) assert.ok(footer.includes(`href="${h}"`), h);
  assert.match(footer, /action="\/newsletter"/);
  assert.doesNotMatch(footer, /€/);
  const adm = new Client(ctx.base); await adm.loginAdmin(ADMIN.password);
  assert.doesNotMatch((await adm.get('/admin')).text, /site-footer-full/);
});

test('newsletter: senza consenso non iscrive, con consenso crea il contatto con consenso promozionale', async () => {
  const c = new Client(ctx.base); await c.get('/');
  const no = await c.post('/newsletter', { email: 'news@example.test', back: '/corsi' });
  assert.equal(no.status, 303);
  assert.equal((await ctx.db.query(`SELECT count(*)::int n FROM contacts WHERE email = 'news@example.test'`)).rows[0].n, 0);
  const ok = await c.post('/newsletter', { email: 'News@Example.test', marketing: '1', back: '//evil.test' });
  assert.equal(ok.status, 303); assert.equal(ok.headers.get('location'), '/');
  const row = (await ctx.db.query(`SELECT c.marketing_consent, c.first_source, e.message FROM contacts c JOIN contact_events e ON e.contact_id = c.id WHERE c.email = 'news@example.test'`)).rows[0];
  assert.equal(row.marketing_consent, true); assert.equal(row.first_source, 'newsletter'); assert.match(row.message, /newsletter/);
});

test('recesso: valida i campi e resta disponibile anche nascondendo il pulsante nel footer', async () => {
  const c = new Client(ctx.base);
  const f = await c.get('/recesso'); assert.equal(f.status, 200); assert.match(f.text, /noindex/);
  const bad = await c.post('/recesso', { first_name: 'Anna', email: 'x' });
  assert.equal(bad.status, 422);
  const r = await c.post('/recesso', { first_name: 'Anna', last_name: 'Verdi', email: 'anna.recesso@example.test', course: 'Corso base', order: '12', confirm: '1' });
  assert.equal(r.status, 200); assert.match(r.text, /Richiesta di recesso ricevuta/);
  const ev = (await ctx.db.query(`SELECT e.data, e.message FROM contact_events e JOIN contacts c ON c.id = e.contact_id WHERE c.email = 'anna.recesso@example.test'`)).rows[0];
  assert.equal(ev.data.type, 'recesso'); assert.equal(ev.data.order, '12'); assert.match(ev.message, /Corso base/);
  await ctx.db.query(`UPDATE settings SET value = value || '{"withdrawal_button": false}'::jsonb WHERE key = 'legal'`); invalidateSettings();
  assert.equal((await c.get('/recesso')).status, 200);
  assert.equal((await c.post('/recesso', {})).status, 422);
  assert.doesNotMatch((await c.get('/')).text, /href="\/recesso"/);
  await ctx.db.query(`UPDATE settings SET value = value || '{"withdrawal_button": true}'::jsonb WHERE key = 'legal'`); invalidateSettings();
});

test('dati strutturati: organizzazione e corso presenti, senza prezzi', async () => {
  const c = new Client(ctx.base);
  const home = await c.get('/');
  assert.match(home.text, /"@type":"EducationalOrganization"/);
  const slug = (await ctx.db.query(`SELECT slug FROM courses WHERE status = 'published' ORDER BY id LIMIT 1`)).rows[0].slug;
  const p = await c.get(`/corsi/${slug}`);
  const ld = [...p.text.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const course = ld.find((x) => x['@type'] === 'Course');
  assert.ok(course); assert.equal(course.url, `https://academy.example.test/corsi/${slug}`);
  assert.doesNotMatch(JSON.stringify(ld), /price|offers|€/i);
});
