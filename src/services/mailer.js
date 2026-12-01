// Invio email via SMTP senza dipendenze (STARTTLS sulla 587 o TLS implicito sulla 465).
// Resta SPENTO finché non sono presenti i Secrets SMTP e EMAIL_SENDING_ENABLED=1.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const encHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

// Logo incorporato nelle email HTML (riferito come cid:logo)
const LOGO_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/img/logo-192.jpg');
let logoB64 = null;
function logo() {
  if (logoB64 === null) { try { logoB64 = fs.readFileSync(LOGO_PATH).toString('base64'); } catch { logoB64 = ''; } }
  return logoB64;
}
const wrap76 = (b) => b.replace(/.{1,76}/g, '$&\r\n');

export function buildMessage({ from, fromName, to, subject, text, html, replyTo }) {
  const domain = (from.split('@')[1] || 'localhost').replace(/[^\w.-]/g, '');
  const headers = [
    `From: ${fromName ? `${encHeader(fromName)} ` : ''}<${from}>`,
    `To: <${to}>`,
    replyTo ? `Reply-To: <${replyTo}>` : null,
    `Subject: ${encHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
  ].filter((l) => l !== null);
  if (!html) {
    return [...headers, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text))].join('\r\n');
  }
  // multipart/related → (multipart/alternative: testo + HTML) + logo
  const rel = `rel_${crypto.randomUUID()}`; const alt = `alt_${crypto.randomUUID()}`;
  const withLogo = html.includes('cid:logo') && logo();
  const parts = [
    `--${rel}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text)),
    `--${alt}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(html)),
    `--${alt}--`, '',
  ];
  if (withLogo) parts.push(`--${rel}`, 'Content-Type: image/jpeg; name="logo.jpg"', 'Content-Transfer-Encoding: base64', 'Content-ID: <logo>', 'Content-Disposition: inline; filename="logo.jpg"', '', wrap76(logo()));
  parts.push(`--${rel}--`, '');
  return [...headers, `Content-Type: multipart/related; boundary="${rel}"; type="multipart/alternative"`, '', 'This is a multi-part message in MIME format.', ...parts].join('\r\n');
}

class SmtpSession {
  constructor(sock) { this.attach(sock); }
  attach(sock) {
    this.sock = sock; this.buf = ''; this.waiters = [];
    sock.setEncoding('utf8');
    sock.on('data', (d) => { this.buf += d; this.flush(); });
    sock.on('error', (e) => { const w = this.waiters; this.waiters = []; w.forEach((x) => x.reject(e)); });
  }
  flush() {
    // una risposta SMTP termina con una riga "NNN testo" (senza trattino)
    for (;;) {
      const m = /(^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(this.buf);
      if (!m || !this.waiters.length) return;
      const end = m.index + m[0].length;
      const text = this.buf.slice(0, end); this.buf = this.buf.slice(end);
      this.waiters.shift().resolve({ code: +m[2], text });
    }
  }
  read() { return new Promise((resolve, reject) => { this.waiters.push({ resolve, reject }); this.flush(); }); }
  async cmd(line, expect) {
    if (line !== null) this.sock.write(line + '\r\n');
    const r = await this.read();
    if (!expect.includes(r.code)) throw new Error(`Errore SMTP (${r.code})`);
    return r;
  }
}

export async function sendSmtp(cfg, { to, subject, text, html }) {
  const port = cfg.port || 587;
  const implicit = cfg.secure || port === 465;
  const timeoutMs = 20000;
  const connect = () => new Promise((resolve, reject) => {
    const s = implicit ? tls.connect({ host: cfg.host, port, servername: net.isIP(cfg.host) ? undefined : cfg.host, ca: cfg.ca }) : net.connect({ host: cfg.host, port });
    s.setTimeout(timeoutMs, () => s.destroy(new Error('Timeout SMTP')));
    s.once(implicit ? 'secureConnect' : 'connect', () => resolve(s));
    s.once('error', reject);
  });
  const sock = await connect();
  const s = new SmtpSession(sock);
  try {
    await s.cmd(null, [220]);
    const name = 'academy.local';
    let ehlo = await s.cmd(`EHLO ${name}`, [250]);
    if (!implicit) {
      if (/STARTTLS/i.test(ehlo.text)) {
        await s.cmd('STARTTLS', [220]);
        sock.removeAllListeners('data');
        const secureSock = await new Promise((resolve, reject) => {
          const t = tls.connect({ socket: sock, servername: net.isIP(cfg.host) ? undefined : cfg.host, ca: cfg.ca }, () => resolve(t));
          t.once('error', reject);
        });
        s.attach(secureSock);
        ehlo = await s.cmd(`EHLO ${name}`, [250]);
      } else if (!cfg.allowInsecure) {
        throw new Error('Il server SMTP non offre STARTTLS: invio annullato per non esporre le credenziali.');
      }
    }
    if (cfg.user) {
      if (/AUTH[^\r\n]*PLAIN/i.test(ehlo.text)) await s.cmd(`AUTH PLAIN ${b64(`\0${cfg.user}\0${cfg.password}`)}`, [235]);
      else { await s.cmd('AUTH LOGIN', [334]); await s.cmd(b64(cfg.user), [334]); await s.cmd(b64(cfg.password), [235]); }
    }
    await s.cmd(`MAIL FROM:<${cfg.from}>`, [250]);
    await s.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await s.cmd('DATA', [354]);
    const msg = buildMessage({ from: cfg.from, fromName: cfg.fromName, to, subject, text, html, replyTo: cfg.replyTo });
    await s.cmd(msg + '\r\n.', [250]);
    await s.cmd('QUIT', [221]).catch(() => {});
  } finally { s.sock.destroy(); sock.destroy(); }
}
