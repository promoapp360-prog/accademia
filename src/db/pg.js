// Client PostgreSQL minimale (protocollo v3) senza dipendenze esterne.
// Supporta: autenticazione SCRAM-SHA-256 / MD5 / cleartext, TLS (sslmode),
// query parametrizzate (extended protocol), transazioni e un piccolo pool.
// Per passare al driver "pg" basta reimplementare createPool() con la stessa interfaccia:
//   pool.query(sql, params) -> { rows, rowCount }
//   pool.tx(async (client) => ...)
//   pool.end()
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

const TYPE = { BOOL: 16, BYTEA: 17, INT8: 20, INT2: 21, INT4: 23, OID: 26, JSON: 114, FLOAT4: 700, FLOAT8: 701,
  TIMESTAMP: 1114, TIMESTAMPTZ: 1184, JSONB: 3802, NUMERIC: 1700, DATE: 1082 };

function parseValue(oid, text) {
  if (text === null) return null;
  switch (oid) {
    case TYPE.BOOL: return text === 't';
    case TYPE.INT2: case TYPE.INT4: case TYPE.OID: return parseInt(text, 10);
    case TYPE.INT8: { const n = Number(text); return Number.isSafeInteger(n) ? n : text; }
    case TYPE.FLOAT4: case TYPE.FLOAT8: return parseFloat(text);
    case TYPE.JSON: case TYPE.JSONB: return JSON.parse(text);
    case TYPE.TIMESTAMPTZ: return new Date(text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
    case TYPE.TIMESTAMP: return new Date(text.replace(' ', 'T') + 'Z');
    case TYPE.BYTEA: return text.startsWith('\\x') ? Buffer.from(text.slice(2), 'hex') : Buffer.from(text, 'binary');
    default: return text; // text, varchar, numeric, date, ecc.
  }
}

function serializeParam(v) {
  if (v === null || v === undefined) return null;
  if (Buffer.isBuffer(v)) return '\\x' + v.toString('hex');
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 't' : 'f';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function parseConnectionString(url) {
  const u = new URL(url);
  const sslmode = u.searchParams.get('sslmode') || 'disable';
  return {
    host: decodeURIComponent(u.hostname) || 'localhost',
    port: parseInt(u.port || '5432', 10),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')) || decodeURIComponent(u.username),
    sslmode,
  };
}

class Writer {
  constructor() { this.parts = []; }
  int16(n) { const b = Buffer.alloc(2); b.writeInt16BE(n); this.parts.push(b); return this; }
  int32(n) { const b = Buffer.alloc(4); b.writeInt32BE(n); this.parts.push(b); return this; }
  cstr(s) { this.parts.push(Buffer.from(s, 'utf8'), Buffer.from([0])); return this; }
  bytes(b) { this.parts.push(b); return this; }
  msg(type) {
    const body = Buffer.concat(this.parts);
    const head = Buffer.alloc(type ? 5 : 4);
    if (type) { head.write(type, 0, 'ascii'); head.writeInt32BE(body.length + 4, 1); }
    else head.writeInt32BE(body.length + 4, 0);
    return Buffer.concat([head, body]);
  }
}

export class PgError extends Error {
  constructor(fields) {
    super(fields.M || 'Errore database');
    this.code = fields.C; this.detail = fields.D; this.constraint = fields.n; this.severity = fields.S;
  }
}

class Connection {
  constructor(cfg) { this.cfg = cfg; this.buf = Buffer.alloc(0); this.waiters = []; this.queue = Promise.resolve(); this.dead = false; }

  async connect() {
    const { cfg } = this;
    let sock = net.connect({ host: cfg.host, port: cfg.port });
    await new Promise((res, rej) => { sock.once('connect', res); sock.once('error', rej); });
    if (cfg.sslmode && cfg.sslmode !== 'disable') {
      sock.write(new Writer().int32(80877103).msg());
      const answer = await new Promise((res, rej) => { sock.once('data', (d) => res(d.toString('ascii', 0, 1))); sock.once('error', rej); });
      if (answer !== 'S') throw new Error('Il server PostgreSQL non supporta TLS');
      const verify = !['require', 'no-verify', 'prefer', 'allow'].includes(cfg.sslmode) || process.env.PGSSL_VERIFY === '1';
      sock = tls.connect({ socket: sock, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: verify });
      await new Promise((res, rej) => { sock.once('secureConnect', res); sock.once('error', rej); });
    }
    this.sock = sock;
    sock.on('data', (d) => this.onData(d));
    sock.on('error', (e) => this.fail(e));
    sock.on('close', () => this.fail(new Error('Connessione al database chiusa')));
    sock.write(new Writer().int32(196608).cstr('user').cstr(cfg.user).cstr('database').cstr(cfg.database)
      .cstr('client_encoding').cstr('UTF8').cstr('TimeZone').cstr('UTC').bytes(Buffer.from([0])).msg());
    await this.authenticate();
  }

  fail(err) {
    this.dead = true;
    const w = this.waiters; this.waiters = [];
    for (const x of w) x.reject(err);
  }

  onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 5) {
      const len = this.buf.readInt32BE(1);
      if (this.buf.length < len + 1) break;
      const type = String.fromCharCode(this.buf[0]);
      const body = this.buf.subarray(5, len + 1);
      this.buf = this.buf.subarray(len + 1);
      if (type === 'N' || type === 'S' || type === 'A') continue; // notice, parameter status, notification
      const w = this.waiters.shift();
      if (w) w.resolve({ type, body: Buffer.from(body) });
      else this.pending = (this.pending || []).concat([{ type, body: Buffer.from(body) }]);
    }
  }

  next() {
    if (this.pending && this.pending.length) return Promise.resolve(this.pending.shift());
    if (this.dead) return Promise.reject(new Error('Connessione al database non disponibile'));
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  static parseError(body) {
    const fields = {}; let i = 0;
    while (i < body.length && body[i] !== 0) {
      const code = String.fromCharCode(body[i]); const end = body.indexOf(0, i + 1);
      fields[code] = body.toString('utf8', i + 1, end); i = end + 1;
    }
    return new PgError(fields);
  }

  async authenticate() {
    let scram = null;
    for (;;) {
      const { type, body } = await this.next();
      if (type === 'E') throw Connection.parseError(body);
      if (type === 'Z') return;
      if (type === 'K') continue;
      if (type !== 'R') continue;
      const code = body.readInt32BE(0);
      if (code === 0) continue;
      if (code === 3) { this.sock.write(new Writer().cstr(this.cfg.password).msg('p')); continue; }
      if (code === 5) {
        const salt = body.subarray(4, 8);
        const inner = crypto.createHash('md5').update(this.cfg.password + this.cfg.user).digest('hex');
        const outer = crypto.createHash('md5').update(Buffer.concat([Buffer.from(inner), salt])).digest('hex');
        this.sock.write(new Writer().cstr('md5' + outer).msg('p')); continue;
      }
      if (code === 10) {
        const mechs = body.toString('utf8', 4).split('\0');
        if (!mechs.includes('SCRAM-SHA-256')) throw new Error('Meccanismo SASL non supportato');
        const nonce = crypto.randomBytes(18).toString('base64');
        const first = 'n=*,r=' + nonce;
        scram = { nonce, firstBare: first };
        const payload = Buffer.from('n,,' + first);
        this.sock.write(new Writer().cstr('SCRAM-SHA-256').int32(payload.length).bytes(payload).msg('p'));
        continue;
      }
      if (code === 11) {
        const server = body.toString('utf8', 4);
        const attrs = Object.fromEntries(server.split(',').map((p) => [p[0], p.slice(2)]));
        if (!attrs.r.startsWith(scram.nonce)) throw new Error('Nonce SCRAM non valido');
        const salted = crypto.pbkdf2Sync(this.cfg.password.normalize('NFKC'), Buffer.from(attrs.s, 'base64'), parseInt(attrs.i, 10), 32, 'sha256');
        const clientKey = crypto.createHmac('sha256', salted).update('Client Key').digest();
        const storedKey = crypto.createHash('sha256').update(clientKey).digest();
        const finalNoProof = 'c=biws,r=' + attrs.r;
        const authMessage = `${scram.firstBare},${server},${finalNoProof}`;
        const sig = crypto.createHmac('sha256', storedKey).update(authMessage).digest();
        const proof = Buffer.from(clientKey.map((b, i) => b ^ sig[i]));
        const serverKey = crypto.createHmac('sha256', salted).update('Server Key').digest();
        scram.serverSig = crypto.createHmac('sha256', serverKey).update(authMessage).digest('base64');
        this.sock.write(new Writer().bytes(Buffer.from(`${finalNoProof},p=${proof.toString('base64')}`)).msg('p'));
        continue;
      }
      if (code === 12) {
        const v = body.toString('utf8', 4).split(',').find((p) => p.startsWith('v='));
        if (!v || v.slice(2) !== scram.serverSig) throw new Error('Firma server SCRAM non valida');
        continue;
      }
      throw new Error('Metodo di autenticazione PostgreSQL non supportato: ' + code);
    }
  }

  // Serializza le richieste su questa connessione
  run(fn) { const p = this.queue.then(fn, fn); this.queue = p.catch(() => {}); return p; }

  query(sql, params = []) {
    return this.run(async () => {
      if (params.length === 0 && /;\s*\S/.test(sql)) return this.simple(sql);
      const w = [];
      w.push(new Writer().cstr('').cstr(sql).int16(0).msg('P'));
      const bind = new Writer().cstr('').cstr('').int16(0).int16(params.length);
      for (const p of params) {
        const s = serializeParam(p);
        if (s === null) bind.int32(-1); else { const b = Buffer.from(s, 'utf8'); bind.int32(b.length).bytes(b); }
      }
      bind.int16(0);
      w.push(bind.msg('B'));
      w.push(new Writer().bytes(Buffer.from('P')).cstr('').msg('D'));
      w.push(new Writer().cstr('').int32(0).msg('E'));
      w.push(new Writer().msg('S'));
      this.sock.write(Buffer.concat(w));
      return this.collect();
    });
  }

  simple(sql) {
    this.sock.write(new Writer().cstr(sql).msg('Q'));
    return this.collect();
  }

  async collect() {
    let fields = []; const rows = []; let rowCount = 0; let error = null;
    for (;;) {
      const { type, body } = await this.next();
      if (type === 'T') {
        const n = body.readInt16BE(0); let i = 2; fields = [];
        for (let k = 0; k < n; k++) {
          const end = body.indexOf(0, i); const name = body.toString('utf8', i, end); i = end + 1;
          const oid = body.readInt32BE(i + 6); i += 18; fields.push({ name, oid });
        }
      } else if (type === 'D') {
        const n = body.readInt16BE(0); let i = 2; const row = {};
        for (let k = 0; k < n; k++) {
          const len = body.readInt32BE(i); i += 4;
          let val = null;
          if (len >= 0) { val = body.toString('utf8', i, i + len); i += len; }
          row[fields[k].name] = parseValue(fields[k].oid, val);
        }
        rows.push(row);
      } else if (type === 'C') {
        const tag = body.toString('utf8', 0, body.length - 1); const m = tag.match(/(\d+)$/);
        rowCount = m ? parseInt(m[1], 10) : 0;
      } else if (type === 'E') {
        error = Connection.parseError(body);
      } else if (type === 'Z') {
        if (error) throw error;
        return { rows, rowCount };
      }
    }
  }

  close() { try { this.sock.write(new Writer().msg('X')); this.sock.end(); } catch { /* ignora */ } this.dead = true; }
}

export function createPool(connectionString, { max = 8 } = {}) {
  if (!connectionString) throw new Error('DATABASE_URL non configurata');
  const cfg = parseConnectionString(connectionString);
  const idle = []; const all = new Set(); const waiting = [];

  async function acquire() {
    while (idle.length) { const c = idle.pop(); if (!c.dead) return c; all.delete(c); }
    if (all.size < max) {
      const c = new Connection(cfg); all.add(c);
      try { await c.connect(); } catch (e) { all.delete(c); throw e; }
      return c;
    }
    return new Promise((resolve) => waiting.push(resolve));
  }
  function release(c) {
    if (c.dead) { all.delete(c); if (waiting.length) acquire().then(waiting.shift()); return; }
    const w = waiting.shift();
    if (w) w(c); else idle.push(c);
  }

  return {
    async query(sql, params) {
      const c = await acquire();
      try { return await c.query(sql, params); } finally { release(c); }
    },
    async tx(fn) {
      const c = await acquire();
      try {
        await c.query('BEGIN');
        const client = { query: (s, p) => c.query(s, p) };
        const result = await fn(client);
        await c.query('COMMIT');
        return result;
      } catch (e) {
        try { await c.query('ROLLBACK'); } catch { c.dead = true; }
        throw e;
      } finally { release(c); }
    },
    async end() { for (const c of all) c.close(); all.clear(); idle.length = 0; },
  };
}
