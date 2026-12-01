import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Router, HttpError, parseCookies, serializeCookie, readBody, parseUrlEncoded, parseMultipart, randomToken, safeEqual, createRateLimiter } from './core.js';
import { errorPage } from '../views/layout.js';
import { loadSession } from '../services/auth.js';
import { getSettings } from '../services/settings.js';
import { getFooterData } from '../services/footer.js';
import { registerPublicRoutes } from '../routes/public.js';
import { registerAccountRoutes } from '../routes/account.js';
import { registerStudentRoutes } from '../routes/student.js';
import { registerAdminRoutes } from '../routes/admin.js';
import { registerCheckoutRoutes } from '../routes/checkout.js';
import { registerGiftRoutes } from '../routes/gifts.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

function securityHeaders(res, nonce, settings, config) {
  const t = settings.tracking || {};
  const tracking = Boolean(t.meta_pixel_id || t.google_tag_id);
  const extScript = tracking ? ' https://www.googletagmanager.com https://connect.facebook.net' : '';
  const extConnect = tracking ? ' https://www.google-analytics.com https://*.google-analytics.com https://www.facebook.com' : '';
  const extImg = tracking ? ' https://www.facebook.com https://www.google-analytics.com' : '';
  const pay = config.payments || {};
  const payForms = `${pay.stripe ? ' https://checkout.stripe.com' : ''}${pay.paypal ? ' https://www.paypal.com https://www.sandbox.paypal.com' : ''}`;
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}'${extScript}`, "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${extImg}`, "font-src 'self'", `connect-src 'self'${extConnect}`,
    'frame-src https://www.youtube-nocookie.com https://player.vimeo.com', "frame-ancestors 'none'",
    "base-uri 'self'", `form-action 'self'${payForms}`, "object-src 'none'"].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

export function createApp({ db, config, log = console }) {
  const router = new Router();
  const rateLimit = createRateLimiter();
  const deps = { db, config, rateLimit, log };
  registerPublicRoutes(router, deps);
  registerAccountRoutes(router, deps);
  registerStudentRoutes(router, deps);
  registerAdminRoutes(router, deps);
  registerCheckoutRoutes(router, deps);
  registerGiftRoutes(router, deps);

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const nonce = crypto.randomBytes(16).toString('base64');
    const ctx = { appConfig: config, req, res, url, query: Object.fromEntries(url.searchParams), params: {}, nonce, cookies: parseCookies(req.headers.cookie), setCookies: [], body: {}, files: {}, settings: {} };
    const secure = config.secureCookies;
    ctx.ip = (config.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
    ctx.setCookie = (name, value, opts = {}) => ctx.setCookies.push(serializeCookie(name, value, { secure, ...opts }));
    ctx.clearCookie = (name) => ctx.setCookies.push(serializeCookie(name, '', { secure, maxAge: 0 }));
    ctx.flashNext = (m, t = 'ok') => ctx.setCookie('mb_flash', JSON.stringify({ t, m }), { maxAge: 60 });
    const finish = (status, headers, body) => {
      if (res.headersSent) return;
      if (ctx.setCookies.length) res.setHeader('Set-Cookie', ctx.setCookies);
      res.writeHead(status, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    ctx.html = (body, status = 200) => finish(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, String(body));
    ctx.redirect = (loc, status = 303) => finish(status, { Location: loc, 'Cache-Control': 'no-store' }, '');
    ctx.send = (body, headers = {}, status = 200) => finish(status, { 'Cache-Control': 'no-store', ...headers }, body);
    ctx.json = (obj, status = 200) => finish(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(obj));

    try {
      // File statici
      if (url.pathname.startsWith('/static/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const rel = path.normalize(decodeURIComponent(url.pathname.slice(8))).replace(/^([/\\])+/, '');
        const file = path.join(PUBLIC_DIR, rel);
        const ext = path.extname(file).toLowerCase();
        if (file.startsWith(PUBLIC_DIR + path.sep) && MIME[ext] && fs.existsSync(file) && fs.statSync(file).isFile()) {
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return finish(200, { 'Content-Type': MIME[ext], 'Cache-Control': 'public, max-age=3600' }, fs.readFileSync(file));
        }
        throw new HttpError(404, 'File non trovato.');
      }

      ctx.settings = await getSettings(db);
      ctx.siteBase = config.publicBaseUrl || '';
      if (req.method === 'GET' && !url.pathname.startsWith('/admin')) ctx.footer = await getFooterData(db);
      securityHeaders(res, nonce, ctx.settings, config);

      // Token CSRF (double submit cookie + controllo Origin)
      ctx.csrf = ctx.cookies.mb_csrf && /^[\w-]{20,}$/.test(ctx.cookies.mb_csrf) ? ctx.cookies.mb_csrf : null;
      if (!ctx.csrf) { ctx.csrf = randomToken(24); ctx.setCookie('mb_csrf', ctx.csrf, { maxAge: 60 * 60 * 24 * 30 }); }

      // Sessione utente
      ctx.user = await loadSession(db, ctx.cookies.mb_session);

      // Messaggio flash
      if (ctx.cookies.mb_flash) {
        try { const f = JSON.parse(ctx.cookies.mb_flash); if (f && typeof f.m === 'string') ctx.flash = { t: f.t, m: f.m.slice(0, 300) }; } catch { /* ignora */ }
        ctx.clearCookie('mb_flash');
      }

      if (req.method === 'POST' && url.pathname.startsWith('/pagamenti/webhook/')) {
        // Webhook dei fornitori: corpo grezzo per la verifica della firma, nessun CSRF (non è un modulo del sito)
        ctx.rawBody = (await readBody(req, 1024 * 1024)).toString('utf8');
      } else if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && origin !== 'null') {
          const host = req.headers['x-forwarded-host'] || req.headers.host;
          let ok = false; try { ok = new URL(origin).host === host; } catch { ok = false; }
          if (!ok) throw new HttpError(403, 'Richiesta non consentita.');
        }
        const ct = String(req.headers['content-type'] || '');
        if (ct.startsWith('multipart/form-data')) {
          const buf = await readBody(req, config.maxUploadBytes + 1024 * 1024);
          const p = parseMultipart(buf, ct); ctx.body = p.fields; ctx.files = p.files;
        } else if (ct.startsWith('application/x-www-form-urlencoded')) {
          ctx.body = parseUrlEncoded(await readBody(req, 512 * 1024));
        } else {
          await readBody(req, 512 * 1024).catch(() => {});
        }
        if (!ctx.cookies.mb_csrf || !ctx.body._csrf || !safeEqual(ctx.body._csrf, ctx.cookies.mb_csrf)) {
          throw new HttpError(403, 'La sessione del modulo è scaduta. Ricarica la pagina e riprova.');
        }
      }

      const m = router.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, 'La pagina che cerchi non esiste o è stata spostata.');
      ctx.params = m.params;
      for (const h of m.handlers) {
        const r = await h(ctx);
        if (r === false || res.headersSent) break;
      }
      if (!res.headersSent) throw new HttpError(500, 'Nessuna risposta.');
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) log.error('Errore richiesta', req.method, url.pathname, err && err.message);
      if (res.headersSent) return;
      const msg = status >= 500 ? 'Si è verificato un errore imprevisto. Riprova tra poco.' : err.message;
      try {
        if (!ctx.csrf) ctx.csrf = '';
        if (!ctx.settings || !ctx.settings.academy) ctx.settings = { academy: {}, tracking: {} };
        ctx.html(errorPage(ctx, status, msg), status);
      } catch { finish(status, { 'Content-Type': 'text/plain; charset=utf-8' }, msg); }
    }
  };
}
