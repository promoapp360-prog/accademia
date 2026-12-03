import { uiIcon } from '../views/icons.js';
import { HttpError, randomToken, sha256 } from '../http/core.js';
import { html } from '../views/html.js';
import { layout, adminLayout, csrfField } from '../views/layout.js';
import { studentLayout } from '../views/student-layout.js';
import { field, errorSummary } from '../views/components.js';
import { hashPassword, verifyPassword, validatePassword, normalizeEmail, isEmail, createSession, destroySession, requireStudent, requireAdmin } from '../services/auth.js';
import { normalizePhone } from '../services/contacts.js';
import { emailEnabled, sendTemplate, baseUrl } from '../services/email.js';

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : null);
const safeAdminNext = (n) => {
  const next = safeNext(n);
  return next === '/admin' || next?.startsWith('/admin/') ? next : null;
};

export function registerAccountRoutes(router, { db, config, rateLimit }) {
  function loginPage(ctx, { error = '', email = '' } = {}) {
    ctx.html(layout(ctx, { title: 'Accedi all’area allieve', noindex: true, body: html`<section class="wrap narrow block"><h1>Accedi all’area allieve</h1>
      ${error ? html`<div class="flash flash-err" role="alert">${error}</div>` : ''}
      <form method="post" action="/accedi" class="form">
        ${field('email', 'Email', { type: 'email', value: email, required: true, autocomplete: 'email' })}
        ${field('password', 'Password', { type: 'password', required: true, autocomplete: 'current-password' })}
        <input type="hidden" name="next" value="${safeNext(ctx.query.next || ctx.body.next) || ''}">${csrfField(ctx)}
        <button class="btn">Accedi</button>
      </form>
      <p><a href="/password-dimenticata">Hai dimenticato la password?</a></p>
      ${ctx.settings.accounts?.registration_open ? html`<p>Non sei ancora registrata? <a href="/registrati${safeNext(ctx.query.next || ctx.body.next) ? `?next=${encodeURIComponent(safeNext(ctx.query.next || ctx.body.next))}` : ''}">Registrati all’area allieve</a></p>` : ''}</section>` }), error ? 401 : 200);
  }
  router.get('/accedi', (ctx) => (ctx.user ? ctx.redirect(ctx.user.role === 'admin' ? '/admin' : '/area') : loginPage(ctx)));
  router.post('/accedi', async (ctx) => {
    const email = normalizeEmail(ctx.body.email);
    if (!rateLimit('login-ip:' + ctx.ip, 20, 15 * 60_000) || !rateLimit('login-email:' + email, 8, 15 * 60_000)) {
      throw new HttpError(429, 'Troppi tentativi di accesso. Riprova tra 15 minuti.');
    }
    const u = (await db.query('SELECT id, role, password_hash, disabled FROM users WHERE lower(email) = $1', [email])).rows[0];
    const ok = await verifyPassword(String(ctx.body.password || ''), u?.password_hash);
    if (!u || u.role !== 'student' || !ok || u.disabled) return loginPage(ctx, { error: 'Email o password errate.', email });
    await createSession(ctx, db, u.id);
    ctx.redirect(safeNext(ctx.body.next) || '/area');
  });

  function adminLoginPage(ctx, error = '') {
    ctx.html(layout(ctx, { title: 'Accesso amministrativo', noindex: true, body: html`<section class="wrap narrow block">
      <h1>Area amministrativa</h1>
      <p>Accesso riservato al gestionale dell’Academy.</p>
      ${error ? html`<div class="flash flash-err" role="alert">${error}</div>` : ''}
      <form method="post" action="/admin/accedi" class="form">
        ${field('password', 'Password amministrativa', { type: 'password', required: true, autocomplete: 'current-password' })}
        <input type="hidden" name="next" value="${safeAdminNext(ctx.query.next || ctx.body.next) || ''}">${csrfField(ctx)}
        <button class="btn">Accedi al gestionale</button>
      </form>
    </section>` }), error ? 401 : 200);
  }

  router.get('/admin/accedi', (ctx) => {
    if (ctx.user?.role === 'admin') return ctx.redirect('/admin');
    if (ctx.user?.role === 'student') throw new HttpError(403, 'Non hai i permessi per accedere a questa sezione.');
    adminLoginPage(ctx);
  });
  router.post('/admin/accedi', async (ctx) => {
    if (ctx.user?.role === 'admin') return ctx.redirect('/admin');
    if (ctx.user?.role === 'student') throw new HttpError(403, 'Non hai i permessi per accedere a questa sezione.');
    if (!rateLimit('admin-login-ip:' + ctx.ip, 8, 15 * 60_000)) {
      throw new HttpError(429, 'Troppi tentativi di accesso. Riprova tra 15 minuti.');
    }
    const admin = (await db.query("SELECT id, password_hash, disabled FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")).rows[0];
    const ok = await verifyPassword(String(ctx.body.password || ''), admin?.password_hash);
    if (!admin || !ok || admin.disabled) return adminLoginPage(ctx, 'Password non corretta.');
    await createSession(ctx, db, admin.id);
    ctx.redirect(safeAdminNext(ctx.body.next) || '/admin');
  });

  router.post('/esci', async (ctx) => { await destroySession(ctx, db); ctx.redirect('/'); });

  function registerPage(ctx, { errors = {}, values = {} } = {}) {
    if (!ctx.settings.accounts?.registration_open) {
      return ctx.html(layout(ctx, { title: 'Registrazione', body: html`<section class="wrap narrow block"><h1>Registrazione</h1><p>Le registrazioni sono attive su invito: contatta l'Academy per ricevere l'accesso.</p></section>` }));
    }
    ctx.html(layout(ctx, { title: 'Registrati all’area allieve', noindex: true, body: html`<section class="wrap narrow block"><h1>Registrati all’area allieve</h1>
      <p>La registrazione ti permette di accedere all’area allieve. I corsi saranno disponibili dopo la conferma dell’acquisto o l’assegnazione da parte dell’Academy.</p>
      ${errorSummary(errors)}
      <form method="post" action="/registrati" class="form" novalidate>
        <div class="grid2">
        ${field('first_name', 'Nome', { value: values.first_name, error: errors.first_name, required: true, autocomplete: 'given-name' })}
        ${field('last_name', 'Cognome', { value: values.last_name, error: errors.last_name, required: true, autocomplete: 'family-name' })}
        ${field('email', 'Email', { type: 'email', value: values.email, error: errors.email, required: true, autocomplete: 'email' })}
        ${field('phone', 'Cellulare', { type: 'tel', value: values.phone, error: errors.phone, autocomplete: 'tel' })}
        </div>
        ${field('password', 'Password (almeno 10 caratteri)', { type: 'password', error: errors.password, required: true, autocomplete: 'new-password' })}
        <div class="check ${errors.privacy ? 'has-error' : ''}"><input type="checkbox" id="f-privacy" name="privacy" value="1" required>
          <label for="f-privacy">Dichiaro di aver preso visione dell'<a href="/privacy" target="_blank">informativa sulla privacy</a> e delle <a href="/termini" target="_blank">condizioni di vendita</a>. <span class="req">*</span></label>
          ${errors.privacy ? html`<p class="error">${errors.privacy}</p>` : ''}</div>
        <input type="hidden" name="next" value="${safeNext(ctx.query.next || ctx.body.next) || ''}">
        ${csrfField(ctx)}<button class="btn">Registrati</button>
      </form><p>Sei già registrata? <a href="/accedi${safeNext(ctx.query.next || ctx.body.next) ? `?next=${encodeURIComponent(safeNext(ctx.query.next || ctx.body.next))}` : ''}">Accedi all’area allieve</a></p></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  router.get('/registrati', (ctx) => registerPage(ctx));
  router.post('/registrati', async (ctx) => {
    if (!ctx.settings.accounts?.registration_open) return registerPage(ctx);
    if (!rateLimit('register:' + ctx.ip, 5, 60 * 60_000)) throw new HttpError(429, 'Troppe registrazioni da questa connessione. Riprova più tardi.');
    const b = ctx.body; const errors = {};
    const email = normalizeEmail(b.email);
    const values = { first_name: String(b.first_name || '').trim().slice(0, 80), last_name: String(b.last_name || '').trim().slice(0, 80), email, phone: String(b.phone || '').trim().slice(0, 40) };
    if (!values.first_name) errors.first_name = 'Inserisci il nome.';
    if (!values.last_name) errors.last_name = 'Inserisci il cognome.';
    if (!isEmail(email)) errors.email = 'Inserisci un indirizzo email valido.';
    const pwErr = validatePassword(b.password); if (pwErr) errors.password = pwErr;
    if (b.privacy !== '1') errors.privacy = 'È necessario prendere visione dell\'informativa.';
    if (!errors.email && (await db.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])).rows.length) {
      errors.email = 'Questa email è già registrata. Accedi o recupera la password.';
    }
    if (Object.keys(errors).length) return registerPage(ctx, { errors, values });
    const id = await db.tx(async (c) => {
      const r = await c.query(`INSERT INTO users(email, password_hash, role, first_name, last_name, phone) VALUES ($1,$2,'student',$3,$4,$5) RETURNING id`,
        [email, await hashPassword(b.password), values.first_name, values.last_name, values.phone]);
      // collega l'eventuale scheda CRM esistente (stessa email) senza duplicare i dati
      await c.query(`UPDATE contacts SET user_id = $1 WHERE user_id IS NULL AND lower(email) = $2`, [r.rows[0].id, email]);
      return r.rows[0].id;
    });
    await createSession(ctx, db, id);
    if (emailEnabled(config)) {
      const token = randomToken(32);
      await db.query(`INSERT INTO auth_tokens(token_hash, user_id, purpose, expires_at) VALUES ($1,$2,'verify', now() + interval '7 days')`, [sha256(token), id]);
      await sendTemplate(db, config, ctx.settings, email, 'verify', { name: values.first_name, link: `${baseUrl(ctx, config)}/verifica/${token}` });
      ctx.flashNext('Registrazione completata. Ti abbiamo inviato un’email per confermare l’indirizzo.');
    } else ctx.flashNext('Registrazione completata. Benvenuta!');
    ctx.redirect(safeNext(b.next) || '/area');
  });

  // Recupero password: senza servizio email attivo, il link viene generato dall'Academy (pannello admin → Allieve).
  router.get('/password-dimenticata', (ctx) => ctx.html(layout(ctx, { title: 'Recupero password', noindex: true, body: html`<section class="wrap narrow block"><h1>Recupero password</h1>
    ${emailEnabled(config)
    ? html`<form method="post" action="/password-dimenticata" class="form">${field('email', 'Email', { type: 'email', required: true })}${csrfField(ctx)}<button class="btn">Invia le istruzioni</button></form>`
    : html`<p>Il recupero automatico via email non è attivo. Contatta l’Academy per ricevere le istruzioni per impostare una nuova password.</p><p><a class="btn btn-outline" href="/contatti">Richiedi assistenza</a></p>`}</section>` })));
  router.post('/password-dimenticata', async (ctx) => {
    if (!rateLimit('reset:' + ctx.ip, 5, 60 * 60_000)) throw new HttpError(429, 'Troppe richieste. Riprova più tardi.');
    // Risposta identica che l'email esista o meno (nessuna enumerazione degli account).
    if (emailEnabled(config)) {
      const email = normalizeEmail(ctx.body.email);
      if (rateLimit('reset-email:' + email, 3, 60 * 60_000)) {
        const u = (await db.query(`SELECT id, first_name FROM users WHERE lower(email) = $1 AND role = 'student' AND NOT disabled`, [email])).rows[0];
        if (u) {
          const token = await createResetToken(db, u.id, 2);
          await sendTemplate(db, config, ctx.settings, email, 'reset', { name: u.first_name, link: `${baseUrl(ctx, config)}/reimposta/${token}` });
        }
      }
    }
    ctx.flashNext('Se l\'indirizzo è registrato riceverai le istruzioni via email.');
    ctx.redirect('/accedi');
  });

  router.get('/verifica/:token', async (ctx) => {
    const t = /^[\w-]{30,60}$/.test(ctx.params.token) ? (await db.query(`UPDATE auth_tokens SET used_at = now() WHERE token_hash = $1 AND purpose = 'verify' AND used_at IS NULL AND expires_at > now() RETURNING user_id`, [sha256(ctx.params.token)])).rows[0] : null;
    if (!t) throw new HttpError(400, 'Il link di conferma non è valido o è scaduto.');
    await db.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [t.user_id]);
    ctx.flashNext('Indirizzo email confermato. Grazie!');
    ctx.redirect(ctx.user ? '/area' : '/accedi');
  });

  async function validResetToken(token) {
    if (!/^[\w-]{30,60}$/.test(token)) return null;
    return (await db.query(`SELECT t.user_id FROM auth_tokens t WHERE t.token_hash = $1 AND t.purpose = 'reset' AND t.used_at IS NULL AND t.expires_at > now()`, [sha256(token)])).rows[0] || null;
  }
  const resetForm = (ctx, error = '') => ctx.html(layout(ctx, { title: 'Nuova password', noindex: true, body: html`<section class="wrap narrow block"><h1>Imposta una nuova password</h1>
    ${error ? html`<div class="flash flash-err">${error}</div>` : ''}
    <form method="post" action="/reimposta/${ctx.params.token}" class="form">${field('password', 'Nuova password (almeno 10 caratteri)', { type: 'password', required: true, autocomplete: 'new-password' })}${csrfField(ctx)}<button class="btn">Salva la nuova password</button></form></section>` }), error ? 422 : 200);
  router.get('/reimposta/:token', async (ctx) => {
    if (!(await validResetToken(ctx.params.token))) throw new HttpError(400, 'Il link non è valido o è scaduto. Richiedi un nuovo link all\'Academy.');
    resetForm(ctx);
  });
  router.post('/reimposta/:token', async (ctx) => {
    const t = await validResetToken(ctx.params.token);
    if (!t) throw new HttpError(400, 'Il link non è valido o è scaduto.');
    const err = validatePassword(ctx.body.password);
    if (err) return resetForm(ctx, err);
    await db.tx(async (c) => {
      await c.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(ctx.body.password), t.user_id]);
      await c.query(`UPDATE auth_tokens SET used_at = now() WHERE user_id = $1 AND purpose = 'reset' AND used_at IS NULL`, [t.user_id]);
      await c.query('DELETE FROM sessions WHERE user_id = $1', [t.user_id]);
    });
    ctx.flashNext('Password aggiornata. Ora puoi accedere.');
    ctx.redirect('/accedi');
  });

  // Profili distinti per ruolo; validazione e aggiornamento restano condivisi.
  router.get('/area/profilo', requireStudent, (ctx) => profilePage(ctx));
  router.get('/admin/profilo', requireAdmin, (ctx) => profilePage(ctx));
  function profilePage(ctx, errors = {}) {
    const u = ctx.user;
    const isAdmin = u.role === 'admin';
    const render = isAdmin ? adminLayout : studentLayout;
    ctx.html(render(ctx, { title: 'Il mio profilo', body: html`<section class="sa-profile"><p><a href="${isAdmin ? '/admin' : '/area'}">${uiIcon('arrow-left')} Torna indietro</a></p>${isAdmin ? '' : html`<h1>Il mio profilo</h1>`}
      ${errorSummary(errors)}
      <form method="post" action="${isAdmin ? '/admin/profilo' : '/area/profilo'}" class="form">
        <div class="grid2">${field('first_name', 'Nome', { value: u.first_name, error: errors.first_name, required: true })}
        ${field('last_name', 'Cognome', { value: u.last_name, error: errors.last_name, required: true })}
        ${field('email', 'Email', { type: 'email', value: u.email, error: errors.email, required: true })}
        ${field('phone', 'Cellulare', { type: 'tel', value: u.phone })}</div>
        <h2>Cambia password (facoltativo)</h2>
        ${field('current_password', 'Password attuale', { type: 'password', error: errors.current_password, autocomplete: 'current-password' })}
        ${field('new_password', 'Nuova password', { type: 'password', error: errors.new_password, autocomplete: 'new-password' })}
        ${csrfField(ctx)}<button class="btn">Salva le modifiche</button></form></section>` }), Object.keys(errors).length ? 422 : 200);
  }
  async function saveProfile(ctx) {
    const b = ctx.body; const errors = {};
    const email = normalizeEmail(b.email);
    const first = String(b.first_name || '').trim().slice(0, 80); const last = String(b.last_name || '').trim().slice(0, 80);
    if (!first) errors.first_name = 'Inserisci il nome.';
    if (!last) errors.last_name = 'Inserisci il cognome.';
    if (!isEmail(email)) errors.email = 'Email non valida.';
    else if ((await db.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [email, ctx.user.id])).rows.length) errors.email = 'Email già usata da un altro account.';
    const changingPw = Boolean(b.new_password);
    const changingEmail = email !== normalizeEmail(ctx.user.email);
    if (changingPw || changingEmail) {
      const u = (await db.query('SELECT password_hash FROM users WHERE id = $1', [ctx.user.id])).rows[0];
      if (!(await verifyPassword(String(b.current_password || ''), u.password_hash))) errors.current_password = 'Per cambiare email o password inserisci la password attuale.';
      if (changingPw) { const e = validatePassword(b.new_password); if (e) errors.new_password = e; }
    }
    if (Object.keys(errors).length) return profilePage(ctx, errors);
    await db.query('UPDATE users SET first_name = $1, last_name = $2, email = $3, phone = $4 WHERE id = $5', [first, last, email, String(b.phone || '').trim().slice(0, 40), ctx.user.id]);
    if (changingPw) {
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(b.new_password), ctx.user.id]);
      await db.query('DELETE FROM sessions WHERE user_id = $1', [ctx.user.id]);
      await createSession(ctx, db, ctx.user.id);
    }
    ctx.flashNext('Profilo aggiornato.');
    ctx.redirect(ctx.user.role === 'admin' ? '/admin/profilo' : '/area/profilo');
    void normalizePhone;
  }
  router.post('/area/profilo', requireStudent, saveProfile);
  router.post('/admin/profilo', requireAdmin, saveProfile);
}

// Genera un link di reimpostazione (usato dall'admin). Restituisce il token in chiaro una sola volta.
export async function createResetToken(db, userId, hours = 48) {
  const token = randomToken(32);
  await db.query(`INSERT INTO auth_tokens(token_hash, user_id, purpose, expires_at) VALUES ($1,$2,'reset', now() + make_interval(hours => $3::int))`, [sha256(token), userId, hours]);
  return token;
}
