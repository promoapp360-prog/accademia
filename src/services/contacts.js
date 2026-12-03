// CRM: acquisizione contatti, deduplica, sblocco prezzi riservati.
import { randomToken, sha256 } from '../http/core.js';
import { isEmail, normalizeEmail } from './auth.js';

export function normalizePhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d;
}

const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);

// Valida i dati del modulo "Scopri il prezzo" / prenotazione. Restituisce { data, errors }.
export function validateContactForm(body, formSettings = {}, { requireCourse = false } = {}) {
  const errors = {};
  const data = {
    first_name: clip(body.first_name, 80), last_name: clip(body.last_name, 80),
    email: normalizeEmail(body.email), phone: clip(body.phone, 40),
    city: clip(body.city, 80), experience: clip(body.experience, 200), business: clip(body.business, 200),
    message: clip(body.message, 2000),
    privacy: body.privacy === '1', marketing: body.marketing === '1',
    course_id: /^\d+$/.test(String(body.course_id || '')) ? Number(body.course_id) : null,
  };
  if (!data.first_name) errors.first_name = 'Inserisci il nome.';
  if (!data.last_name) errors.last_name = 'Inserisci il cognome.';
  if (!isEmail(data.email)) errors.email = 'Inserisci un indirizzo email valido.';
  if (normalizePhone(data.phone).length < 6) errors.phone = 'Inserisci un numero di telefono valido.';
  for (const f of ['city', 'experience', 'business', 'message']) {
    if (formSettings[f] === 'required' && !data[f]) errors[f] = 'Campo obbligatorio.';
    if (formSettings[f] === 'off') data[f] = '';
  }
  if (!data.privacy) errors.privacy = 'Per proseguire è necessario prendere visione dell\'informativa privacy.';
  if (requireCourse && !data.course_id) errors.course_id = 'Seleziona il corso.';
  if (body.website) errors._bot = 'Richiesta non valida.'; // campo esca anti-spam
  return { data, errors };
}

async function defaultStatusId(c) {
  const r = await c.query('SELECT id FROM crm_statuses ORDER BY is_default DESC, position LIMIT 1');
  return r.rows[0]?.id || null;
}

// Crea o aggiorna il contatto (deduplica per email o telefono, se attiva).
export async function upsertContact(c, data, { dedupe = 'email_or_phone', source = '', campaign = '', origin = 'web', userId = null } = {}) {
  const phoneNorm = normalizePhone(data.phone);
  let existing = null;
  if (userId) {
    existing = (await c.query('SELECT id FROM contacts WHERE user_id = $1 ORDER BY id LIMIT 1', [userId])).rows[0];
    if (!existing) {
      existing = (await c.query(`SELECT id FROM contacts WHERE lower(email) = $1 AND user_id IS NULL ORDER BY id LIMIT 1`,
        [normalizeEmail(data.email)])).rows[0];
    }
  } else if (dedupe === 'email_or_phone') {
    existing = (await c.query(`SELECT id FROM contacts WHERE (email <> '' AND lower(email) = $1) OR (phone_norm <> '' AND phone_norm = $2)
      ORDER BY id LIMIT 1`, [data.email, phoneNorm])).rows[0];
  }
  if (existing) {
    await c.query(`UPDATE contacts SET
      first_name = COALESCE(NULLIF($2,''), first_name), last_name = COALESCE(NULLIF($3,''), last_name),
      email = COALESCE(NULLIF($4,''), email), phone = COALESCE(NULLIF($5,''), phone), phone_norm = COALESCE(NULLIF($6,''), phone_norm),
      city = COALESCE(NULLIF($7,''), city), experience = COALESCE(NULLIF($8,''), experience), business = COALESCE(NULLIF($9,''), business),
      privacy_ack_at = CASE WHEN $10 THEN now() ELSE privacy_ack_at END,
      marketing_consent = marketing_consent OR $11,
      marketing_consent_at = CASE WHEN $11 THEN now() ELSE marketing_consent_at END,
      user_id = COALESCE($12, user_id),
      updated_at = now() WHERE id = $1`,
    [existing.id, data.first_name, data.last_name, data.email, data.phone, phoneNorm, data.city || '', data.experience || '', data.business || '', Boolean(data.privacy), Boolean(data.marketing), userId]);
    return { id: existing.id, isNew: false };
  }
  const r = await c.query(`INSERT INTO contacts(first_name, last_name, email, phone, phone_norm, city, experience, business, status_id,
      privacy_ack_at, marketing_consent, marketing_consent_at, first_source, first_campaign, origin, user_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $10 THEN now() END, $11, CASE WHEN $11 THEN now() END, $12, $13, $14, $15) RETURNING id`,
  [data.first_name, data.last_name, data.email, data.phone, phoneNorm, data.city || '', data.experience || '', data.business || '',
    await defaultStatusId(c), Boolean(data.privacy), Boolean(data.marketing), clip(source, 300), clip(campaign, 120), origin, userId]);
  return { id: r.rows[0].id, isNew: true };
}

// Registra la richiesta prezzo e crea lo sblocco. Tutto in un'unica transazione:
// se un passaggio fallisce non viene creato alcuno sblocco.
export async function recordPriceRequest(db, { data, courseId, landingId = null, sourcePage = '', campaign = '', existingToken = null, unlockSettings, userId = null }) {
  const token = existingToken && /^[\w-]{30,60}$/.test(existingToken) ? existingToken : randomToken(32);
  const days = Number(unlockSettings.duration_days) || 0;
  const scopeAll = unlockSettings.scope === 'all';
  const contactId = await db.tx(async (c) => {
    const { id } = await upsertContact(c, data, { dedupe: unlockSettings.dedupe, source: sourcePage, campaign, userId });
    await c.query(`INSERT INTO contact_events(contact_id, kind, course_id, landing_id, source_page, campaign, message)
      VALUES ($1,'price_request',$2,$3,$4,$5,$6)`, [id, courseId, landingId, clip(sourcePage, 300), clip(campaign, 120), data.message || '']);
    await c.query(`INSERT INTO price_unlocks(token_hash, contact_id, course_id, expires_at)
      VALUES ($1,$2,$3, CASE WHEN $4::int > 0 THEN now() + make_interval(days => $4::int) END)`,
    [sha256(token), id, scopeAll ? null : courseId, days]);
    return id;
  });
  return { token, contactId, maxAge: days > 0 ? days * 86400 : 365 * 86400 };
}

// Verifica lato server se il browser (cookie) ha sbloccato i prezzi del corso.
export async function isPriceUnlocked(db, ctx, courseId) {
  const token = ctx.cookies.mb_unlock;
  if (!token || !/^[\w-]{30,60}$/.test(token) || !courseId) return false;
  const r = await db.query(`SELECT 1 FROM price_unlocks WHERE token_hash = $1 AND (course_id IS NULL OR course_id = $2)
    AND (expires_at IS NULL OR expires_at > now()) LIMIT 1`, [sha256(token), courseId]);
  return r.rows.length > 0;
}

export function priceInfo(course, now = new Date()) {
  const offerValid = course.offer_price_cents !== null && course.offer_price_cents !== undefined
    && (!course.offer_ends_at || new Date(course.offer_ends_at) > now);
  return {
    list: course.list_price_cents,
    offer: offerValid ? course.offer_price_cents : null,
    offerEnds: offerValid ? course.offer_ends_at : null,
    note: course.price_note || '',
    defined: course.list_price_cents !== null && course.list_price_cents !== undefined,
  };
}
