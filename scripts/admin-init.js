// npm run admin:init            → crea l'amministratore da ADMIN_EMAIL / ADMIN_PASSWORD (se non esiste)
// npm run admin:init -- --reset → reimposta la password dell'amministratore dai Secrets
// Non stampa mai i valori dei Secrets.
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pg.js';
import { migrate } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';
import { bootstrapAdmin } from '../src/services/auth.js';

const config = loadConfig();
if (!config.databaseUrl) { console.error('DATABASE_URL non impostata.'); process.exit(1); }
const db = createPool(config.databaseUrl);
try {
  await migrate(db); await seed(db);
  const r = await bootstrapAdmin(db, config, { reset: process.argv.includes('--reset'), log: console.log });
  if (!r.created && !r.reset && r.reason !== 'exists') process.exitCode = 1;
  if (r.reason === 'exists') console.log('L\'amministratore esiste già. Usa --reset per reimpostarne la password dai Secrets.');
} catch (e) { console.error('Operazione non riuscita:', e.message); process.exitCode = 1; } finally { await db.end(); }
