import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorSummary } from '../src/views/components.js';
import { registerSalesRoutes } from '../src/routes/admin/sales.js';
import { registerLandingRoutes } from '../src/routes/admin/landings.js';
import { landingState, OFFLINE_MODES } from '../src/services/landings.js';

function fixture(register, path) {
  const routes = new Map();
  const router = {
    get: (url, ...handlers) => routes.set(url, handlers),
    post: () => {},
  };
  const db = { query: async (sql) => {
    assert.match(sql.trim(), /^SELECT/i, 'La verifica non deve scrivere dati');
    return { rows: [] };
  } };
  register(router, { db, config: {} });
  const handlers = routes.get(path);
  assert.ok(handlers.length > 1, 'La protezione amministrativa deve restare registrata');
  const ctx = {
    url: new URL(`https://academy.example.test${path}`), query: {},
    user: { role: 'admin', first_name: 'Utente di prova' }, csrf: 'csrf-di-test',
    settings: { academy: {}, booking: { enabled: false } },
    html: (page) => { ctx.output = String(page); },
  };
  return { run: () => handlers.at(-1)(ctx), ctx };
}

test('I riepiloghi degli errori non espongono i nomi inglesi dei campi', () => {
  const page = String(errorSummary({
    course: 'Indica il corso.', confirm: 'Conferma la richiesta di recesso.',
    slot: 'Scegli un orario.', mode: 'Seleziona una modalità.',
    current_password: 'Inserisci la password attuale.', new_password: 'Inserisci la nuova password.',
  }));
  for (const label of ['Corso', 'Conferma della richiesta', 'Orario', 'Modalità', 'Password attuale', 'Nuova password']) {
    assert.ok(page.includes(`>${label}</a>`), label);
  }
  assert.match(page, /href="#f-confirm"/);
  assert.match(page, /href="#f-slot"/);
});

test('La pagina amministrativa delle consulenze mantiene indirizzi e campi con diciture italiane', async () => {
  const f = fixture(registerSalesRoutes, '/admin/call');
  await f.run();
  assert.match(f.ctx.output, /<title>Consulenze gratuite \| Gestionale<\/title>/);
  assert.match(f.ctx.output, /<html lang="it">/);
  assert.match(f.ctx.output, /name="slot_minutes"/);
  assert.match(f.ctx.output, /name="buffer_minutes"/);
  assert.match(f.ctx.output, /action="\/admin\/call\/impostazioni"/);
  const visible = f.ctx.output.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(visible, /\bcall\b|\blanding\b|\bslot\b/i);
});

test('Le pagine promozionali traducono le etichette senza cambiare gli stati di pubblicazione', async () => {
  const f = fixture(registerLandingRoutes, '/admin/landing');
  await f.run();
  assert.match(f.ctx.output, /<title>Pagine promozionali \| Gestionale<\/title>/);
  assert.match(f.ctx.output, /action="\/admin\/landing\/nuova"/);
  assert.doesNotMatch(f.ctx.output.replace(/<[^>]+>/g, ' '), /\blanding\b/i);
  const active = landingState({ status: 'published' });
  assert.equal(active.label, 'Pubblicata');
  assert.equal(active.online, true);
  assert.equal(active.reason, 'online');
  const disabled = landingState({ status: 'disabled' });
  assert.equal(disabled.label, 'Disattivata');
  assert.equal(disabled.online, false);
  assert.equal(disabled.reason, 'off');
  assert.match(OFFLINE_MODES.call, /consulenza gratuita/);
});
