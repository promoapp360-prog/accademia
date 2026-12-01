// Utilità per i test: database di test pulito, server in-process, client con cookie.
import http from 'node:http';
import { createPool } from '../src/db/pg.js';
import { migrate } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { bootstrapAdmin, hashPassword } from '../src/services/auth.js';
import { invalidateSettings } from '../src/services/settings.js';

export const TEST_DB = process.env.TEST_DATABASE_URL;
export const ADMIN = { password: 'password-admin-di-test' };

export async function setup({ dbWrapper, reset = true, env = {} } = {}) {
  if (!TEST_DB) throw new Error('Imposta TEST_DATABASE_URL (database dedicato ai test: viene svuotato).');
  const db = createPool(TEST_DB);
  if (reset) await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db); await seed(db);
  invalidateSettings();
  const config = { ...loadConfig({ NODE_ENV: 'test', ...env }), adminPassword: ADMIN.password, secureCookies: false };
  await bootstrapAdmin(db, config);
  const appDb = dbWrapper ? dbWrapper(db) : db;
  const server = http.createServer(createApp({ db: appDb, config, log: { error: () => {} } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, base, config, async close() { await new Promise((r) => server.close(r)); await db.end(); } };
}

export class Client {
  constructor(base) { this.base = base; this.jar = {}; }
  cookieHeader() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  store(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';'); const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim(); const v = pair.slice(i + 1).trim();
      if (attrs.some((a) => /max-age=0/i.test(a)) || v === '') delete this.jar[k]; else this.jar[k] = v;
    }
  }
  async get(path) {
    const res = await fetch(this.base + path, { redirect: 'manual', headers: { cookie: this.cookieHeader() } });
    this.store(res);
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, text: buf.toString('utf8'), buf };
  }
  async csrf(path = '/accedi') { if (!this.jar.mb_csrf) await this.get(path); return decodeURIComponent(this.jar.mb_csrf); }
  async post(path, data = {}, { csrf = true } = {}) {
    const body = new URLSearchParams();
    if (csrf) body.set('_csrf', await this.csrf(path.startsWith('/admin/') ? '/admin/accedi' : '/accedi'));
    for (const [k, v] of Object.entries(data)) body.append(k, v);
    const res = await fetch(this.base + path, { method: 'POST', redirect: 'manual', body, headers: { cookie: this.cookieHeader(), 'content-type': 'application/x-www-form-urlencoded' } });
    this.store(res);
    return { status: res.status, headers: res.headers, text: await res.text(), location: res.headers.get('location') };
  }
  async login(email, password) {
    const r = await this.post('/accedi', { email, password });
    if (r.status !== 303) throw new Error('Login fallito per ' + email);
    return r;
  }
  async loginAdmin(password) {
    const r = await this.post('/admin/accedi', { password });
    if (r.status !== 303) throw new Error('Login amministratore fallito');
    return r;
  }
}

export async function createStudent(db, email, password = 'password-allieva-1') {
  const r = await db.query(`INSERT INTO users(email, password_hash, role, first_name, last_name) VALUES ($1,$2,'student','Test','Allieva') RETURNING id`, [email, await hashPassword(password)]);
  return { id: r.rows[0].id, email, password };
}

export async function courseIdBySlug(db, slug) { return (await db.query('SELECT id FROM courses WHERE slug = $1', [slug])).rows[0].id; }

export const VALID_FORM = { first_name: 'Giulia', last_name: 'Prova', email: 'giulia.prova@example.test', phone: '333 1234567', privacy: '1' };

// Server SMTP finto in memoria (solo test): registra i messaggi ricevuti, senza TLS né autenticazione.
import net from 'node:net';
export async function fakeSmtp() {
  const messages = [];
  const server = net.createServer((sock) => {
    let data = null; let buf = ''; let rcpt = '';
    sock.setEncoding('utf8');
    sock.write('220 finto ESMTP\r\n');
    sock.on('data', (d) => {
      buf += d;
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          data += buf.slice(0, end); buf = buf.slice(end + 5);
          const [head, ...rest] = data.split('\r\n\r\n');
          const subj = /Subject: (.*)/.exec(head)[1];
          const subject = subj.startsWith('=?UTF-8?B?') ? Buffer.from(subj.slice(10, -2), 'base64').toString('utf8') : subj;
          const dec = (b) => Buffer.from(String(b || '').split(/\r\n--/)[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
          let text; let html = '';
          if (/multipart\//i.test(head)) {
            // estrae le parti text/plain e text/html del messaggio multipart
            const partBody = (type) => { const i = data.indexOf(`Content-Type: ${type}`); return i < 0 ? '' : dec(data.slice(data.indexOf('\r\n\r\n', i) + 4)); };
            text = partBody('text/plain'); html = partBody('text/html');
          } else text = dec(rest.join('\r\n\r\n'));
          messages.push({ to: rcpt, subject, text, html, raw: data });
          data = null; sock.write('250 OK\r\n'); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/i.test(line)) sock.write('250-finto\r\n250 SIZE 1000000\r\n');
        else if (/^RCPT TO:<(.*)>/i.test(line)) { rcpt = /<(.*)>/.exec(line)[1]; sock.write('250 OK\r\n'); }
        else if (/^DATA/i.test(line)) { data = ''; sock.write('354 vai\r\n'); }
        else if (/^QUIT/i.test(line)) { sock.write('221 ciao\r\n'); sock.end(); }
        else sock.write('250 OK\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, messages, close: () => new Promise((r) => server.close(r)) };
}
