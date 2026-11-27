// Password (scrypt di node:crypto), sessioni su database, ruoli e bootstrap dell'admin.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError, randomToken, sha256 } from '../http/core.js';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 14;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) {
    // Calcolo fittizio per uniformare i tempi di risposta
    await scrypt('x', 'salt-fittizio-1234', 64, SCRYPT); return false;
  }
  const [, N, r, p, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length,
    { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(expected, got);
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'La password deve avere almeno 10 caratteri.';
  if (pw.length > 200) return 'La password è troppo lunga.';
  return null;
}

export function normalizeEmail(e) { return String(e || '').trim().toLowerCase(); }
export function isEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200; }

export async function createSession(ctx, db, userId) {
  const token = randomToken(32);
  await db.query(`INSERT INTO sessions(id_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '${SESSION_DAYS} days')`, [sha256(token), userId]);
  ctx.setCookie('mb_session', token, { maxAge: SESSION_DAYS * 86400 });
  // ruota il token CSRF al login
  ctx.setCookie('mb_csrf', randomToken(24), { maxAge: 60 * 60 * 24 * 30 });
}

export async function destroySession(ctx, db) {
  if (ctx.cookies.mb_session) await db.query('DELETE FROM sessions WHERE id_hash = $1', [sha256(ctx.cookies.mb_session)]);
  ctx.clearCookie('mb_session');
}

export async function loadSession(db, token) {
  if (!token || token.length > 100) return null;
  const r = await db.query(`SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone, u.email_verified_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id_hash = $1 AND s.expires_at > now() AND NOT u.disabled`, [sha256(token)]);
  return r.rows[0] || null;
}

export function requireAdmin(ctx) {
  if (!ctx.user) { ctx.redirect('/accedi?next=' + encodeURIComponent(ctx.url.pathname)); return false; }
  if (ctx.user.role !== 'admin') throw new HttpError(403, 'Non hai i permessi per accedere a questa sezione.');
  return true;
}

export function requireStudent(ctx) {
  if (!ctx.user) { ctx.redirect('/accedi?next=' + encodeURIComponent(ctx.url.pathname)); return false; }
  if (ctx.user.role !== 'student') { ctx.redirect('/admin'); return false; }
  return true;
}

// Crea l'amministratore iniziale dai Secrets ADMIN_EMAIL / ADMIN_PASSWORD.
// Fallisce in modo sicuro: senza Secrets validi non viene creato alcun accesso admin.
export async function bootstrapAdmin(db, config, { reset = false, log = () => {} } = {}) {
  const email = normalizeEmail(config.adminEmail);
  if (!email || !config.adminPassword) {
    log('ADMIN_EMAIL / ADMIN_PASSWORD non impostati: nessun amministratore creato. Il gestionale resta inaccessibile finché non vengono configurati.');
    return { created: false, reason: 'missing' };
  }
  if (!isEmail(email)) { log('ADMIN_EMAIL non è un indirizzo valido: amministratore non creato.'); return { created: false, reason: 'invalid_email' }; }
  const pwErr = validatePassword(config.adminPassword);
  if (pwErr) { log('ADMIN_PASSWORD troppo debole (minimo 10 caratteri): amministratore non creato.'); return { created: false, reason: 'weak_password' }; }
  const existing = (await db.query('SELECT id, role FROM users WHERE lower(email) = $1', [email])).rows[0];
  if (existing) {
    if (existing.role !== 'admin') { log('ADMIN_EMAIL corrisponde a un account allieva: nessuna modifica effettuata.'); return { created: false, reason: 'conflict' }; }
    if (reset) {
      await db.query('UPDATE users SET password_hash = $1, disabled = false WHERE id = $2', [await hashPassword(config.adminPassword), existing.id]);
      await db.query('DELETE FROM sessions WHERE user_id = $1', [existing.id]);
      log('Password amministratore reimpostata dai Secrets.');
      return { created: false, reset: true };
    }
    return { created: false, reason: 'exists' };
  }
  await db.query(`INSERT INTO users(email, password_hash, role, first_name, email_verified_at) VALUES ($1,$2,'admin','Amministrazione', now())`,
    [email, await hashPassword(config.adminPassword)]);
  log('Amministratore iniziale creato dai Secrets.');
  return { created: true };
}
