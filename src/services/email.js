// Email di servizio. Ogni messaggio viene registrato in email_outbox:
// - servizio spento → stato "not_sent" (nessun invio)
// - servizio attivo → invio SMTP, stato "sent" o "failed"
// I contenuti con link personali o codici regalo non vengono salvati nel registro.
// Ogni modello produce oggetto, versione HTML curata (vedi email-layout.js) e versione solo testo.
import { sendSmtp } from './mailer.js';
import { renderEmail } from './email-layout.js';

export function emailEnabled(config) { return Boolean(config && config.emailEnabled); }

export async function queueEmail(db, config, { to, subject, body, html = '', sensitive = false }) {
  const stored = sensitive ? '[contenuto con link personale: non salvato]' : body;
  const r = await db.query('INSERT INTO email_outbox(to_email, subject, body, status) VALUES ($1,$2,$3,$4) RETURNING id',
    [to, subject, stored, emailEnabled(config) ? 'pending' : 'not_sent']);
  if (!emailEnabled(config)) return { sent: false };
  try {
    await sendSmtp(config.smtp, { to, subject, text: body, html });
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

const hello = (name) => `Ciao ${name || ''},`.replace(' ,', ',');
const modeText = (mode) => (mode === 'video' ? 'in videochiamata' : mode && mode !== 'telefono' ? mode : 'al telefono');
const link = (site, path) => (site ? `${site}${path}` : '');

// Ogni modello restituisce { subject, sensitive?, mail } dove mail sono i dati per renderEmail.
const defs = {
  verify: (s, { name, link: url }) => ({ subject: 'Benvenuta in Academy: conferma la tua email', sensitive: true, mail: {
    preheader: 'Il tuo account è pronto: manca solo la conferma dell’indirizzo email.', eyebrow: 'Benvenuta', title: 'Il tuo account è pronto',
    greeting: hello(name), blocks: [
      { type: 'p', text: 'grazie per esserti registrata all’area allieve. Da qui potrai seguire i tuoi corsi, riprendere le lezioni da dove le hai lasciate, scaricare i materiali e ottenere gli attestati.' },
      { type: 'p', text: 'Per completare la registrazione conferma il tuo indirizzo email (il link è valido 7 giorni):' },
      { type: 'button', label: 'Conferma la mia email', href: url },
      { type: 'note', text: 'Se non hai creato tu questo account, ignora questa email.' },
    ] } }),
  reset: (s, { name, link: url }) => ({ subject: 'Imposta una nuova password', sensitive: true, mail: {
    preheader: 'Il link per scegliere la nuova password è valido 2 ore.', eyebrow: 'Area allieve', title: 'Nuova password', greeting: hello(name), blocks: [
      { type: 'p', text: 'abbiamo ricevuto una richiesta per impostare una nuova password. Il link qui sotto è valido 2 ore.' },
      { type: 'button', label: 'Scegli la nuova password', href: url },
      { type: 'note', text: 'Se non sei stata tu, ignora questa email: la password attuale resta valida.' },
    ] } }),
  invite: (s, { name, link: url }) => ({ subject: 'Il tuo accesso all\'area allieve', sensitive: true, mail: {
    preheader: 'Scegli la password e inizia il tuo percorso.', eyebrow: 'Area allieve', title: 'Il tuo accesso è pronto', greeting: hello(name), blocks: [
      { type: 'p', text: 'il tuo accesso all’area allieve è pronto. Scegli la tua password per entrare (il link è valido 7 giorni):' },
      { type: 'button', label: 'Scegli la password', href: url },
    ] } }),
  callRequested: (s, { name, when, confirmed, cancelLink, mode, site }) => ({ subject: confirmed ? 'Consulenza confermata' : 'Richiesta di consulenza ricevuta', sensitive: Boolean(cancelLink), mail: {
    preheader: confirmed ? `Ci sentiamo ${when}.` : `Abbiamo ricevuto la tua richiesta per ${when}.`, eyebrow: 'Consulenza gratuita',
    title: confirmed ? 'La tua consulenza è confermata' : 'Richiesta ricevuta', greeting: hello(name), blocks: [
      { type: 'p', text: confirmed ? `la tua consulenza gratuita è confermata per ${when}.` : `abbiamo ricevuto la tua richiesta di consulenza per ${when}. Mariangela ti invierà la conferma dell’appuntamento.` },
      { type: 'details', rows: [['Quando', when], ['Modalità', mode ? modeText(mode).replace(/^al /, '').replace(/^in /, '').replace(/^./, (c) => c.toUpperCase()) : ''], ['Stato', confirmed ? 'Confermata' : 'In attesa di conferma']] },
      { type: 'p', text: 'Prepara pure le tue domande: parleremo della tua esperienza e del percorso più adatto a te, senza alcun obbligo di acquisto.' },
      ...(cancelLink ? [{ type: 'link', before: 'Se non puoi partecipare, puoi annullare l’appuntamento da qui: ', href: cancelLink, label: 'annulla la consulenza' }] : []),
      ...(site ? [{ type: 'button', label: 'Scopri i corsi', href: link(site, '/corsi'), variant: 'pink' }] : []),
    ] } }),
  callReminder: (s, { name, when, mode }) => ({ subject: 'Promemoria: la tua consulenza gratuita', mail: {
    preheader: `Ci sentiamo ${when}.`, eyebrow: 'Promemoria', title: 'A presto!', greeting: hello(name), blocks: [
      { type: 'p', text: `ti ricordiamo la consulenza gratuita prevista per ${when} ${modeText(mode)}.` },
      { type: 'details', rows: [['Quando', when], ['Modalità', modeText(mode)]] },
      { type: 'p', text: 'Se hai un imprevisto rispondi a questa email: troveremo insieme un altro orario.' },
    ] } }),
  callUpdated: (s, { name, when, status, site }) => ({ subject: status === 'cancelled' ? 'Consulenza annullata' : 'Aggiornamento sulla tua consulenza', mail: {
    preheader: status === 'cancelled' ? `La consulenza del ${when} è stata annullata.` : `Confermata per ${when}.`, eyebrow: 'Consulenza gratuita',
    title: status === 'cancelled' ? 'Consulenza annullata' : 'La tua consulenza è confermata', greeting: hello(name), blocks: status === 'cancelled' ? [
      { type: 'p', text: `la consulenza prevista per ${when} è stata annullata. Per fissarne un’altra puoi rispondere a questa email.` },
      ...(site ? [{ type: 'button', label: 'Scegli un nuovo orario', href: link(site, '/call') }] : []),
    ] : [
      { type: 'p', text: `la tua consulenza è confermata per ${when}.` },
      { type: 'details', rows: [['Quando', when], ['Stato', 'Confermata']] },
    ] } }),
  infoReceived: (s, { name, course }) => ({ subject: 'Abbiamo ricevuto la tua richiesta di informazioni', mail: {
    preheader: 'La tua richiesta è stata inoltrata all’Academy.', eyebrow: 'Richiesta ricevuta',
    title: 'Grazie per averci scritto', greeting: hello(name), blocks: [
      { type: 'p', text: `abbiamo ricevuto la tua richiesta di informazioni${course ? ` sul corso "${course}"` : ''}.` },
      { type: 'p', text: 'Mariangela la esaminerà e ti risponderà all’indirizzo email che hai indicato.' },
      { type: 'note', text: 'Se non hai inviato tu questa richiesta, puoi ignorare il messaggio.' },
    ] } }),
  certificate: (s, { name, course, site }) => ({ subject: 'Il tuo attestato è disponibile', mail: {
    preheader: `Complimenti per aver completato “${course}”.`, eyebrow: 'Complimenti', title: 'Il tuo attestato è pronto', greeting: hello(name), blocks: [
      { type: 'p', text: `l'attestato del corso "${course}" è disponibile nella tua area allieve. È il risultato del tuo impegno: sii orgogliosa del traguardo raggiunto!` },
      ...(site ? [{ type: 'button', label: 'Scarica l’attestato', href: link(site, '/area') }] : []),
    ] } }),
  purchase: (s, { name, course, amount, simulated, method, site }) => ({ subject: simulated ? '[SIMULAZIONE] Conferma acquisto' : 'Conferma acquisto e accesso al corso', mail: {
    preheader: `Il corso “${course}” è già disponibile nella tua area allieve.`, eyebrow: 'Acquisto confermato', title: 'Benvenuta nel corso!', greeting: hello(name), blocks: [
      ...(simulated ? [{ type: 'alert', text: 'Pagamento SIMULATO di prova: nessun addebito è stato effettuato.' }] : []),
      { type: 'p', text: `abbiamo ricevuto il pagamento di ${amount} per "${course}". Il corso è disponibile nella tua area allieve.` },
      { type: 'details', rows: [['Corso', course], ['Importo', amount], ['Metodo', method || '']] },
      ...(site ? [{ type: 'button', label: 'Inizia il corso', href: link(site, '/area') }] : []),
      { type: 'steps', title: 'Come iniziare', items: ['Accedi all’area allieve con la tua email e la tua password.', 'Apri il corso e segui le lezioni nell’ordine che preferisci: i progressi vengono salvati.', 'Scarica i materiali didattici e, alla fine del percorso, il tuo attestato.'] },
      { type: 'note', text: 'Questa email non è una fattura.' },
    ] } }),
  bankPending: (s, { name, what, amount, holder, iban, bankName, reason, instructions }) => ({ subject: 'Istruzioni per il bonifico', mail: {
    preheader: `Importo da versare: ${amount}.`, eyebrow: 'Pagamento con bonifico', title: 'Ecco i dati per il bonifico', greeting: hello(name), blocks: [
      { type: 'p', text: `grazie per aver scelto ${what}. Per completare l’ordine effettua il bonifico con questi dati:` },
      { type: 'details', rows: [['Importo', amount], ['Intestatario', holder], ['IBAN', iban], ['Banca', bankName], ['Causale', reason]] },
      ...(instructions ? [{ type: 'p', text: instructions }] : []),
      { type: 'p', text: 'Appena riceveremo il bonifico attiveremo l’ordine e ti avviseremo con una email.' },
    ] } }),
  // ---- Regali ----
  giftReceived: (s, { name, from, kind, course, value, code, message, until, redeemUrl }) => ({ subject: `${from} ti ha fatto un regalo`, sensitive: true, mail: {
    preheader: kind === 'course' ? `Un corso di Mary Beauty Expert Academy tutto per te: ${course}.` : `Una gift card da ${value} per la tua formazione.`,
    eyebrow: 'Un pensiero per te', title: `${from} ti ha fatto un regalo`, greeting: hello(name), blocks: [
      { type: 'p', text: kind === 'course'
        ? `${from} ha scelto per te il corso "${course}" di Mary Beauty Expert Academy: un percorso per imparare, crescere e prenderti cura della tua professione.`
        : `${from} ti ha regalato una gift card di Mary Beauty Expert Academy: potrai usarla per il corso che preferisci.` },
      { type: 'gift', label: kind === 'course' ? 'Corso in regalo' : 'Gift card', title: kind === 'course' ? course : '', value: kind === 'course' ? '' : value, code, until },
      ...(message ? [{ type: 'quote', text: message, author: from }] : []),
      { type: 'button', label: kind === 'course' ? 'Riscatta il tuo corso' : 'Usa la tua gift card', href: redeemUrl },
      { type: 'steps', title: 'Come funziona', items: kind === 'course'
        ? ['Apri il link qui sopra oppure vai alla pagina “Riscatta un regalo” del sito.', 'Accedi all’area allieve o crea il tuo account in un minuto.', 'Inserisci il codice: il corso si attiva subito, pronto per iniziare.']
        : ['Scegli il corso che preferisci sul sito.', 'Al momento dell’acquisto inserisci il codice nel campo “Gift card”.', 'L’importo viene scalato dal totale; l’eventuale credito residuo resta disponibile.'] },
      { type: 'note', text: 'Custodisci il codice: chiunque lo possieda può utilizzarlo. Per qualsiasi domanda rispondi pure a questa email.' },
    ] } }),
  giftPurchased: (s, { name, to, kind, course, value, amount, deliverOn, simulated, site, token }) => ({ subject: simulated ? '[SIMULAZIONE] Il tuo regalo è pronto' : 'Il tuo regalo è pronto', mail: {
    preheader: deliverOn ? `Lo consegneremo a ${to} il ${deliverOn}.` : `Abbiamo inviato il regalo a ${to}.`, eyebrow: 'Grazie', title: 'Il tuo regalo è pronto', greeting: hello(name), blocks: [
      ...(simulated ? [{ type: 'alert', text: 'Pagamento SIMULATO di prova: nessun addebito è stato effettuato.' }] : []),
      { type: 'p', text: deliverOn
        ? `grazie per aver scelto Mary Beauty Expert Academy. Il tuo regalo verrà consegnato via email a ${to} il ${deliverOn}.`
        : `grazie per aver scelto Mary Beauty Expert Academy. Abbiamo appena inviato il tuo regalo via email a ${to}.` },
      { type: 'details', rows: [['Regalo', kind === 'course' ? `Corso: ${course}` : `Gift card da ${value}`], ['Destinataria', to], ['Consegna', deliverOn || 'Immediata'], ['Totale pagato', amount]] },
      ...(site && token ? [{ type: 'button', label: 'Vedi il riepilogo del regalo', href: link(site, `/regalo/${token}`), variant: 'pink' }] : []),
      { type: 'note', text: 'Questa email non è una fattura. Se la destinataria non trova il messaggio, chiedile di controllare la cartella spam o rispondi a questa email.' },
    ] } }),
  giftRequested: (s, { name, course, to }) => ({ subject: 'Abbiamo ricevuto la tua richiesta di regalo', mail: {
    preheader: `Ti scriveremo a breve con il prezzo di “${course}”.`, eyebrow: 'Richiesta ricevuta', title: 'Grazie per il tuo pensiero', greeting: hello(name), blocks: [
      { type: 'p', text: `abbiamo ricevuto la tua richiesta di regalare il corso "${course}"${to ? ` a ${to}` : ''}.` },
      { type: 'p', text: 'Mariangela ti scriverà a breve con il prezzo e il link per completare il pagamento. Il regalo verrà consegnato via email appena il pagamento sarà confermato.' },
      { type: 'note', text: 'Per qualsiasi domanda rispondi pure a questa email.' },
    ] } }),
  giftPaymentLink: (s, { name, course, to, amount, link: url }) => ({ subject: 'Il tuo regalo è pronto: completa il pagamento', mail: {
    preheader: `${course}: ${amount}.`, eyebrow: 'Il tuo regalo', title: 'Ecco il link per completare il regalo', greeting: hello(name), blocks: [
      { type: 'p', text: `il corso "${course}" che vuoi regalare${to ? ` a ${to}` : ''} è pronto. Puoi completare il pagamento in modo sicuro dal link qui sotto.` },
      { type: 'details', rows: [['Corso', course], ['Destinataria', to], ['Totale', amount]] },
      { type: 'button', label: 'Completa il regalo', href: url },
      { type: 'p', text: 'Dopo il pagamento il regalo verrà consegnato via email alla destinataria, con il suo codice personale.' },
    ] } }),
  giftRedeemed: (s, { name, to, kind, course }) => ({ subject: 'Il tuo regalo è stato riscattato', mail: {
    preheader: `${to} ha riscattato il tuo regalo.`, eyebrow: 'Buone notizie', title: 'Il tuo regalo è arrivato a destinazione', greeting: hello(name), blocks: [
      { type: 'p', text: kind === 'course' ? `${to} ha appena attivato il corso "${course}" che le hai regalato. Grazie per aver scelto la nostra Academy!` : `${to} ha iniziato a usare la gift card che le hai regalato. Grazie per aver scelto la nostra Academy!` },
    ] } }),
  // ---- Avviso interno a Mariangela ----
  adminNotice: (s, { what, who, course, link: url }) => ({ subject: `Nuova ${what}${course ? ` – ${course}` : ''}`, mail: {
    preheader: `${who}${course ? ` – ${course}` : ''}`, eyebrow: 'Gestionale', title: `${what[0].toUpperCase()}${what.slice(1)}`, signoff: false, blocks: [
      { type: 'p', text: `${what[0].toUpperCase() + what.slice(1)} da ${who}${course ? ` per "${course}"` : ''}.` },
      { type: 'button', label: 'Apri nel gestionale', href: url },
    ] } }),
  withdrawal: (s, { name, at, course, order }) => ({ subject: 'Conferma di ricezione della richiesta di recesso', mail: {
    preheader: `Richiesta registrata il ${at}.`, eyebrow: 'Recesso', title: 'Richiesta di recesso ricevuta', greeting: hello(name), blocks: [
      { type: 'p', text: `confermiamo di aver ricevuto la tua richiesta di recesso il ${at}.` },
      { type: 'details', rows: [['Corso', course], ['Ordine', order || '']] },
      { type: 'p', text: 'Ti contatteremo per completare la procedura.' },
    ] } }),
};

export const TEMPLATE_KEYS = Object.keys(defs);

// Compatibile con l'uso precedente: templates[key](settings, data) → { subject, body, html, sensitive }
export const templates = Object.fromEntries(Object.entries(defs).map(([key, fn]) => [key, (settings, data = {}, opts = {}) => {
  const d = fn(settings, data);
  const { html, text } = renderEmail(settings, d.mail, opts);
  return { subject: d.subject, sensitive: Boolean(d.sensitive), body: text, html };
}]));

export async function sendTemplate(db, config, settings, to, key, data) {
  if (!to) return { sent: false };
  const t = templates[key](settings, { site: config.publicBaseUrl || '', ...data });
  return queueEmail(db, config, { to, subject: t.subject, body: t.body, html: t.html, sensitive: Boolean(t.sensitive) });
}

// Avviso interno a Mariangela (all'email pubblica dell'Academy, se impostata)
export async function notifyAdmin(db, config, settings, data) {
  const to = settings.academy?.email;
  if (!to) return { sent: false };
  if (data.kind && settings.notifications && settings.notifications[data.kind] === false) return { sent: false };
  return sendTemplate(db, config, settings, to, 'adminNotice', data);
}

// Dati di esempio per l'anteprima dei modelli nel gestionale
export const SAMPLE_DATA = {
  verify: { name: 'Giulia', link: '#' }, reset: { name: 'Giulia', link: '#' }, invite: { name: 'Giulia', link: '#' },
  callRequested: { name: 'Giulia', when: '12/12/2026, 10:00', confirmed: true, mode: 'video', cancelLink: '#', site: '#' },
  callReminder: { name: 'Giulia', when: '12/12/2026, 10:00', mode: 'telefono' },
  callUpdated: { name: 'Giulia', when: '12/12/2026, 10:00', status: 'cancelled', site: '#' },
  infoReceived: { name: 'Giulia', course: 'Lami Advance' },
  certificate: { name: 'Giulia', course: 'Corso base di laminazione ciglia', site: '#' },
  purchase: { name: 'Giulia', course: 'Corso base di laminazione ciglia', amount: '390,00 €', method: 'Carta di credito', site: '#' },
  bankPending: { name: 'Giulia', what: 'il corso “Corso base di laminazione ciglia”', amount: '390,00 €', holder: 'Mary Beauty Expert Academy', iban: 'IT60X0542811101000000123456', reason: 'Ordine 128 - Corso base' },
  giftReceived: { name: 'Sara', from: 'Elena', kind: 'card', value: '150,00 €', code: 'MB-7K4P-QX9D', message: 'Buon compleanno! Era il corso di cui mi parlavi sempre: ora tocca a te.', until: '01/12/2027', redeemUrl: '#' },
  giftPurchased: { name: 'Elena', to: 'Sara Bianchi', kind: 'card', value: '150,00 €', amount: '150,00 €', deliverOn: '15/12/2026', site: '#', token: 'x' },
  giftRedeemed: { name: 'Elena', to: 'Sara Bianchi', kind: 'course', course: 'Corso base di laminazione ciglia' },
  giftRequested: { name: 'Elena', course: 'Lami Advance', to: 'Sara Bianchi' },
  giftPaymentLink: { name: 'Elena', course: 'Lami Advance', to: 'Sara Bianchi', amount: '290,00 €', link: '#' },
  adminNotice: { what: 'richiesta di consulenza', who: 'Giulia Rossi (12/12/2026, 10:00)', course: '', link: '#' },
  withdrawal: { name: 'Giulia', at: '01/12/2026, 11:00', course: 'Corso base di laminazione ciglia', order: '128' },
};

export const TEMPLATE_LABELS = {
  verify: 'Registrazione: benvenuto e conferma email', reset: 'Recupero password', invite: 'Invito all’area allieve',
  callRequested: 'Consulenza: richiesta / conferma', callReminder: 'Consulenza: promemoria', callUpdated: 'Consulenza: aggiornamento o annullamento',
  infoReceived: 'Richiesta informazioni: conferma alla persona',
  certificate: 'Attestato disponibile', purchase: 'Acquisto confermato', bankPending: 'Istruzioni per il bonifico',
  giftReceived: 'Regalo: email alla destinataria', giftPurchased: 'Regalo: conferma a chi regala', giftRedeemed: 'Regalo: avviso di riscatto a chi ha regalato',
  giftRequested: 'Regalo su richiesta: conferma a chi regala', giftPaymentLink: 'Regalo su richiesta: link di pagamento',
  adminNotice: 'Avviso interno a Mariangela', withdrawal: 'Recesso: conferma di ricezione',
};
