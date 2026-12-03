// Avvio dell'applicazione: migrazioni, dati iniziali, admin dai Secrets, server HTTP.
import http from 'node:http';
import { loadConfig } from './config.js';
import { createPool } from './db/pg.js';
import { migrate } from './db/migrate.js';
import { seed } from './db/seed.js';
import { bootstrapAdmin } from './services/auth.js';
import { createApp } from './http/app.js';
import { startReminderLoop } from './services/reminders.js';

const config = loadConfig();
const log = (m) => console.log(`[academy] ${m}`);

if (!config.databaseUrl) {
  console.error('[academy] DATABASE_URL non impostata. Su Replit aggiungi un database PostgreSQL dal pannello "Database"; in locale vedi .env.example.');
  process.exit(1);
}

const db = createPool(config.databaseUrl);
try {
  await migrate(db, { log, managedExternally: config.platformManagedSchema });
  await seed(db, { log });
  await bootstrapAdmin(db, config, { log });
} catch (e) {
  console.error('[academy] Avvio non riuscito:', e.message);
  process.exit(1);
}

const app = createApp({ db, config, log: { error: (...a) => console.error('[academy]', ...a) } });
const server = http.createServer(app);
server.headersTimeout = 30_000;
server.requestTimeout = 120_000;
server.listen(config.port, '0.0.0.0', () => log(`In ascolto sulla porta ${config.port}`));
startReminderLoop(db, config, log);

const shutdown = () => { server.close(() => db.end().finally(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
