// Punto di integrazione email. Nessun invio reale finché il servizio non viene configurato e attivato
// (vedi README). I messaggi vengono registrati nella tabella email_outbox come "non inviati";
// i contenuti con link riservati (es. reimpostazione password) non vengono salvati.
export async function queueEmail(db, { to, subject, body, sensitive = false }) {
  await db.query('INSERT INTO email_outbox(to_email, subject, body, status) VALUES ($1,$2,$3,$4)',
    [to, subject, sensitive ? '[contenuto con link riservato: non salvato]' : body, 'not_sent']);
}
