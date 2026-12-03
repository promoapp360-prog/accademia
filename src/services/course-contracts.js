import crypto from 'node:crypto';
import { HttpError } from '../http/core.js';
import { DIGITAL_CONSENTS, LEGAL_NOTICE } from './legal-documents.js';

const LABELS = {
  id: 'Numero ordine', user_id: 'Numero account', created_at: 'Data creazione ordine (UTC)',
  agreed_price_cents: 'Totale concordato', method: 'Metodo di pagamento', status: 'Stato al momento della conferma',
  title: 'Titolo', description: 'Descrizione', program: 'Programma', duration: 'Durata',
  access_days: 'Durata dell’accesso in giorni (0 o non indicata: nessuna scadenza impostata)',
  requirements: 'Requisiti', materials: 'Materiali', certificate_info: 'Attestato',
};
export function confirmationText(snapshot) {
  function lines(value, indent = '') {
    if (Array.isArray(value)) return value.map((item, i) => `${indent}${i + 1}. ${typeof item === 'object' ? '\n' + lines(item, indent + '  ') : item}`).join('\n\n');
    return Object.entries(value).map(([key, item]) => {
      const label = LABELS[key] || (key[0].toUpperCase() + key.slice(1).replaceAll('_', ' '));
      if (item && typeof item === 'object') return `${indent}${label}\n${lines(item, indent + '  ')}`;
      let text = item === true ? 'Sì' : item === false ? 'No' : item ?? 'Non indicato';
      if (key === 'agreed_price_cents') text = `${(Number(item) / 100).toFixed(2).replace('.', ',')} EUR`;
      if (key === 'method' && item === 'salone') text = 'Pagamento in salone';
      if (key === 'status') text = ({ pending: 'In attesa di pagamento', partial: 'Pagato in parte', paid: 'Pagato', cancelled: 'Annullato', refunded: 'Rimborsato' })[item] || text;
      return `${indent}${label}: ${text}`;
    }).join('\n\n');
  }
  return `${snapshot.tipo || 'CONFERMA CONTRATTUALE'} — COPIA DA CONSERVARE\n\n${lines(snapshot)}\n`;
}

// JSONB riordina le chiavi: l'impronta usa una rappresentazione canonica riproducibile.
export function snapshotHash(value) {
  const canonical = item => Array.isArray(item) ? item.map(canonical)
    : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key, canonical(item[key])])) : item;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

// Una copia delle informazioni accettate: le successive modifiche in admin non alterano la ricevuta.
export async function saveOrderDocument(db, orderId, user, settings, selectedMethod = null) {
  return db.tx(async (c) => {
    const o = (await c.query(`SELECT o.id, o.user_id, o.agreed_price_cents, o.method, o.status, o.created_at,
      co.title, co.description, co.program, co.duration, co.access_days, co.requirements, co.materials, co.certificate_info
      FROM orders o JOIN courses co ON co.id = o.course_id WHERE o.id = $1 FOR UPDATE OF o`, [orderId])).rows[0];
    if (!o || o.user_id !== user.id) throw new HttpError(403, 'Ordine non autorizzato.');
    if (!['pending', 'partial'].includes(o.status)) return;
    const snapshot = {
      versione: 1, confermata_il: new Date().toISOString(), avvertenza: LEGAL_NOTICE,
      venditore: settings.academy.company_info, email_venditore: settings.academy.email,
      acquirente: { nome: user.first_name, cognome: user.last_name, email: user.email },
      ordine: { ...o, method: selectedMethod || o.method }, condizioni: settings.legal.terms_html, privacy: settings.legal.privacy_html,
      accettazione_condizioni: true, consenso_avvio_anticipato: false,
    };
    await c.query(`INSERT INTO order_documents(order_id, user_id, snapshot) VALUES ($1,$2,$3)
      ON CONFLICT (order_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, accepted_at = now()`, [o.id, user.id, snapshot]);
  });
}

// Include le iscrizioni ottenute mediante pacchetto; mai autorizzare usando solo l'ID dell'ordine.
export async function digitalGateState(db, userId, courseId) {
  const o = (await db.query(`SELECT o.id AS order_id, co.title, d.snapshot AS contract,
      COALESCE(d.accepted_at,o.created_at) + interval '14 days' AS withdrawal_until,
      now() < COALESCE(d.accepted_at,o.created_at) + interval '14 days' AS within_withdrawal,
      dc.accepted_at, dc.receipt_provided_at, dc.started_at
    FROM enrollments e JOIN orders o ON o.id = e.order_id AND o.user_id = $1 AND o.status = 'paid'
      JOIN courses co ON co.id = o.course_id
      LEFT JOIN order_documents d ON d.order_id = o.id
      LEFT JOIN digital_access_consents dc ON dc.order_id = o.id AND dc.user_id = $1
    WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at <= now() AND (e.expires_at IS NULL OR e.expires_at > now())
      AND (e.course_id = $2 OR e.course_id IN (SELECT bundle_id FROM bundle_items WHERE course_id = $2))
    ORDER BY o.id DESC LIMIT 1`, [userId, courseId])).rows[0];
  return o && o.within_withdrawal && !o.started_at ? o : null;
}

export async function acceptDigitalStart(db, { state, user, settings }) {
  const snapshot = {
    versione: 1, avvertenza: LEGAL_NOTICE, accettato_il: new Date().toISOString(),
    ordine: state.order_id, corso: state.title, pagamento_confermato: true,
    acquirente: { nome: user.first_name, cognome: user.last_name, email: user.email },
    conferma_contratto: state.contract || {
      nota: 'Ordine precedente alla disponibilità delle copie contrattuali: condizioni attualmente comunicate, non prova di un’accettazione precedente.',
      venditore: settings.academy.company_info, email: settings.academy.email, condizioni: settings.legal.terms_html,
    },
    dichiarazioni_accettate: DIGITAL_CONSENTS,
    istruzioni: 'Conserva questa conferma. La fornitura non inizia con questo download: per richiederne l’avvio usa il pulsante “Avvia i contenuti”. La registrazione dell’avvio riguarda l’accesso richiesto, non certifica la durata di visione del video.',
  };
  const hash = snapshotHash(snapshot);
  await db.query(`INSERT INTO digital_access_consents(order_id,user_id,snapshot,snapshot_hash)
    VALUES ($1,$2,$3,$4) ON CONFLICT (order_id) DO NOTHING`, [state.order_id, user.id, snapshot, hash]);
  return (await db.query('SELECT snapshot, snapshot_hash FROM digital_access_consents WHERE order_id = $1 AND user_id = $2', [state.order_id, user.id])).rows[0];
}
