// Email di servizio. Ogni messaggio viene registrato in email_outbox:
// - servizio spento → stato "not_sent" (nessun invio)
// - servizio attivo → invio SMTP, stato "sent" o "failed"
// I contenuti con link personali (reset password, attivazione, conferma email) non vengono salvati nel registro.
import { sendSmtp } from './mailer.js';

export function emailEnabled(config) { return Boolean(config && config.emailEnabled); }

export async function queueEmail(db, config, { to, subject, body, sensitive = false }) {
  const stored = sensitive ? '[contenuto con link personale: non salvato]' : body;
  const r = await db.query('INSERT INTO email_outbox(to_email, subject, body, status) VALUES ($1,$2,$3,$4) RETURNING id',
    [to, subject, stored, emailEnabled(config) ? 'pending' : 'not_sent']);
  if (!emailEnabled(config)) return { sent: false };
  try {
    await sendSmtp(config.smtp, { to, subject, text: body });
    await db.query(`UPDATE email_outbox SET status = 'sent' WHERE id = $1`, [r.rows[0].id]);
    return { sent: true };
  } catch (e) {
    await db.query(`UPDATE email_outbox SET status = 'failed', body = body || $2 WHERE id = $1`, [r.rows[0].id, `\n[Errore invio: ${String(e.message).slice(0, 200)}]`]);
    return { sent: false, error: e.message };
  }
}

export function baseUrl(ctx, config) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const proto = config.trustProxy && ctx.req.headers['x-forwarded-proto'] ? String(ctx.req.headers['x-forwarded-proto']).split(',')[0] : 'http';
  return `${proto}://${ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host}`;
}

const sign = (settings) => `\n\n${settings.academy?.name || 'Mary Beauty Expert Academy'}`;

export const templates = {
  verify: (s, { name, link }) => ({ subject: 'Conferma il tuo indirizzo email', sensitive: true,
    body: `Ciao ${name},\n\ngrazie per esserti registrata. Conferma il tuo indirizzo email aprendo questo link (valido 7 giorni):\n${link}${sign(s)}` }),
  reset: (s, { name, link }) => ({ subject: 'Imposta una nuova password', sensitive: true,
    body: `Ciao ${name},\n\nabbiamo ricevuto una richiesta per impostare una nuova password. Apri questo link (valido 2 ore):\n${link}\n\nSe non sei stata tu, ignora questa email.${sign(s)}` }),
  invite: (s, { name, link }) => ({ subject: 'Il tuo accesso all\'area allieve', sensitive: true,
    body: `Ciao ${name},\n\nil tuo accesso all'area allieve è pronto. Scegli la password da questo collegamento (valido 7 giorni):\n${link}${sign(s)}` }),
  callRequested: (s, { name, when, confirmed, cancelLink }) => ({ subject: confirmed ? 'Consulenza confermata' : 'Richiesta di consulenza ricevuta', sensitive: Boolean(cancelLink),
    body: `Ciao ${name},\n\n${confirmed ? `la tua consulenza gratuita è confermata per ${when}.` : `abbiamo ricevuto la tua richiesta di consulenza per ${when}. Mariangela ti invierà la conferma dell’appuntamento.`}${cancelLink ? `\n\nSe non puoi partecipare, puoi annullare l’appuntamento da qui:\n${cancelLink}` : ''}${sign(s)}` }),
  callReminder: (s, { name, when, mode }) => ({ subject: 'Promemoria: la tua consulenza gratuita',
    body: `Ciao ${name},\n\nti ricordiamo la consulenza gratuita prevista per ${when}${mode && mode !== 'telefono' && mode !== 'video' ? ` (${mode})` : mode === 'video' ? ' in videochiamata' : ' al telefono'}.${sign(s)}` }),
  callUpdated: (s, { name, when, status }) => ({ subject: status === 'cancelled' ? 'Consulenza annullata' : 'Aggiornamento sulla tua consulenza',
    body: `Ciao ${name},\n\n${status === 'cancelled' ? `la consulenza prevista per ${when} è stata annullata. Per fissarne un’altra puoi rispondere a questa email.` : `la tua consulenza è confermata per ${when}.`}${sign(s)}` }),
  certificate: (s, { name, course }) => ({ subject: 'Il tuo attestato è disponibile',
    body: `Ciao ${name},\n\nl'attestato del corso "${course}" è disponibile nella tua area allieve.${sign(s)}` }),
  purchase: (s, { name, course, amount, simulated }) => ({ subject: simulated ? '[SIMULAZIONE] Conferma acquisto' : 'Conferma acquisto e accesso al corso',
    body: `Ciao ${name},\n\n${simulated ? 'questo è un pagamento SIMULATO di prova: nessun addebito è stato effettuato.\n\n' : ''}abbiamo ricevuto il pagamento di ${amount} per "${course}". Il corso è disponibile nella tua area allieve.\n\nQuesta email non è una fattura.${sign(s)}` }),
  adminNotice: (s, { what, who, course, link }) => ({ subject: `Nuova ${what}${course ? ` – ${course}` : ''}`,
    body: `${what[0].toUpperCase() + what.slice(1)} da ${who}${course ? ` per "${course}"` : ''}.\nScheda nel gestionale: ${link}` }),
};

export async function sendTemplate(db, config, settings, to, key, data) {
  if (!to) return { sent: false };
  const t = templates[key](settings, data);
  return queueEmail(db, config, { to, subject: t.subject, body: t.body, sensitive: Boolean(t.sensitive) });
}

// Avviso interno a Mariangela (all'email pubblica dell'Academy, se impostata)
export async function notifyAdmin(db, config, settings, data) {
  const to = settings.academy?.email;
  if (!to) return { sent: false };
  if (data.kind && settings.notifications && settings.notifications[data.kind] === false) return { sent: false };
  return sendTemplate(db, config, settings, to, 'adminNotice', data);
}
