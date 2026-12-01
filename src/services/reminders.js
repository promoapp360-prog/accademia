// Promemoria email delle call: controllo periodico nel processo del server (nessun servizio esterno).
// Invia solo se le email sono attive e il promemoria è impostato (ore prima > 0).
import { getSettings } from './settings.js';
import { sendTemplate } from './email.js';
import { dateIt } from '../views/html.js';
import { sendDueGifts } from './gifts.js';

export async function sendDueReminders(db, config, { now = new Date() } = {}) {
  if (!config.emailEnabled) return 0;
  const settings = await getSettings(db);
  const hours = Number(settings.booking?.reminder_hours) || 0;
  if (hours <= 0) return 0;
  // segna prima di inviare: in caso di processi paralleli ogni promemoria parte una sola volta
  const due = (await db.query(`UPDATE bookings b SET reminder_sent_at = now() FROM contacts c
    WHERE c.id = b.contact_id AND b.status = 'confirmed' AND b.reminder_sent_at IS NULL
      AND b.starts_at > $1 AND b.starts_at <= $1::timestamptz + make_interval(hours => $2::int) AND c.email <> ''
    RETURNING b.id, b.starts_at, b.mode, c.email, c.first_name`, [now, hours])).rows;
  for (const b of due) await sendTemplate(db, config, settings, b.email, 'callReminder', { name: b.first_name, when: dateIt(b.starts_at, true), mode: b.mode });
  return due.length;
}

export function startReminderLoop(db, config, log) {
  if (!config.emailEnabled) return null;
  const run = () => {
    sendDueReminders(db, config).catch((e) => log(`Promemoria call non inviati: ${e.message}`));
    getSettings(db).then((s) => sendDueGifts(db, config, s)).catch((e) => log(`Regali programmati non inviati: ${e.message}`));
  };
  const t = setInterval(run, 10 * 60_000); t.unref();
  setTimeout(run, 30_000).unref();
  return t;
}
