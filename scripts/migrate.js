// npm run migrate  → applica le migrazioni e i dati iniziali senza avviare il server
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pg.js';
import { migrate } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';

const config = loadConfig();
if (!config.databaseUrl) { console.error('DATABASE_URL non impostata.'); process.exit(1); }
const db = createPool(config.databaseUrl);
try {
  const applied = await migrate(db, { log: console.log });
  await seed(db, { log: console.log });
  console.log(applied.length ? `Migrazioni applicate: ${applied.length}` : 'Database già aggiornato.');
} catch (e) { console.error('Migrazione non riuscita:', e.message); process.exitCode = 1; } finally { await db.end(); }
