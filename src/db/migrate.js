// Migrazioni versionate: applica in ordine i file migrations/NNN_*.sql non ancora eseguiti.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');

export async function migrate(db, { log = () => {}, managedExternally = false } = {}) {
  if (managedExternally) {
    log('Schema gestito dalla pubblicazione Replit: migrazioni di avvio non eseguite.');
    return [];
  }
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const applied = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.tx(async (c) => {
      await c.query(sql + '\n;SELECT 1');
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
    });
    log(`Migrazione applicata: ${file}`);
    applied.push(file);
  }
  return applied;
}
