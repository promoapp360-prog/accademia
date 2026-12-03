import { DEFAULT_SETTINGS } from '../db/seed.js';
import { BUSINESS, COMPANY_INFO, legalDocuments } from './legal-documents.js';

let cache = null; let cacheAt = 0;

export async function getSettings(db) {
  if (cache && Date.now() - cacheAt < 5000) return cache;
  const rows = (await db.query('SELECT key, value FROM settings')).rows;
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) out[k] = { ...def };
  for (const r of rows) out[r.key] = { ...(out[r.key] || {}), ...r.value };
  if (!out.academy.email?.trim()) out.academy.email = BUSINESS.email;
  if (!out.academy.company_info?.trim()) out.academy.company_info = COMPANY_INFO;
  const documents = legalDocuments(out);
  for (const key of Object.keys(documents)) if (!out.legal[key]?.trim()) out.legal[key] = documents[key];
  cache = out; cacheAt = Date.now();
  return out;
}

export async function saveSetting(db, key, value) {
  await db.query(`INSERT INTO settings(key, value, updated_at) VALUES ($1,$2,now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
  cache = null;
}

export function invalidateSettings() { cache = null; }
