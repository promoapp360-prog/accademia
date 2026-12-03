import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';

test('Le pubblicazioni Replit lasciano lo schema a Publish, senza dipendere da NODE_ENV', () => {
  assert.equal(loadConfig({ REPLIT_DEPLOYMENT: '1' }).platformManagedSchema, true);
  assert.equal(loadConfig({ REPLIT_DEPLOYMENT: '1', NODE_ENV: 'production' }).platformManagedSchema, true);
  assert.equal(loadConfig({ NODE_ENV: 'development' }).platformManagedSchema, false);
  assert.equal(loadConfig({ REPLIT_DEPLOYMENT: '1', REPLIT_DATABASE_MIGRATIONS: 'app' }).platformManagedSchema, false);
});

test('Lo schema gestito da Publish non esegue alcuna query di migrazione, anche con registro incompleto', async () => {
  const messages = [];
  const db = {
    query() { throw new Error('Non deve eseguire query sullo schema in produzione'); },
    tx() { throw new Error('Non deve aprire transazioni di migrazione in produzione'); },
  };
  assert.deepEqual(await migrate(db, { managedExternally: true, log: message => messages.push(message) }), []);
  assert.match(messages[0], /Schema gestito dalla pubblicazione Replit/);
});

test('In sviluppo continua a verificare il registro delle migrazioni', async () => {
  const files = fs.readdirSync(new URL('../migrations/', import.meta.url)).filter(name => /^\d+_.*\.sql$/.test(name));
  const queries = [];
  const db = {
    async query(sql) {
      queries.push(sql);
      return { rows: sql.startsWith('SELECT name') ? files.map(name => ({ name })) : [] };
    },
    tx() { throw new Error('Tutte le migrazioni del database simulato sono già applicate'); },
  };
  assert.deepEqual(await migrate(db), []);
  assert.equal(queries.length, 2);
  assert.match(queries[0], /CREATE TABLE IF NOT EXISTS schema_migrations/);
  assert.match(queries[1], /SELECT name FROM schema_migrations/);
});
