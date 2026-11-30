// Stato di una landing: online solo se pubblicata e dentro l'eventuale finestra di date.
export function landingState(l, now = new Date()) {
  if (!l || l.status === 'draft') return { online: false, reason: 'draft', label: 'Bozza' };
  if (l.status !== 'published') return { online: false, reason: 'off', label: 'Disattivata' };
  if (l.online_from && new Date(l.online_from) > now) return { online: false, reason: 'scheduled', label: 'Programmata' };
  if (l.online_until && new Date(l.online_until) <= now) return { online: false, reason: 'expired', label: 'Scaduta' };
  return { online: true, reason: 'online', label: 'Pubblicata' };
}

// Cosa vede chi apre il link di una landing offline
export const OFFLINE_MODES = {
  messaggio: 'Una pagina con un messaggio e i pulsanti verso corsi e consulenze',
  corso: 'Va alla pagina del corso collegato',
  catalogo: 'Va al catalogo dei corsi',
  call: 'Va alla prenotazione della consulenza gratuita',
  home: 'Va alla pagina iniziale del sito',
};

export const LANDING_ACCENTS = {
  rosa: 'Rosa Mary Beauty (predefinito)',
  oro: 'Oro e nero',
  cipria: 'Cipria',
  fucsia: 'Fucsia intenso',
};

export const LANDING_HEROES = {
  centrato: 'Titolo centrato, copertina sotto',
  diviso: 'Titolo a sinistra, copertina a destra',
  sfondo: 'Copertina a tutto schermo dietro al titolo',
};

// Sezioni standard: ordine predefinito e nome mostrato nel gestionale
export const LANDING_SECTIONS = [
  ['description', 'Il percorso (descrizione)'], ['benefits', 'Cosa imparerai'], ['form', 'Modulo nella pagina'], ['videos', 'Video'],
  ['blocks', 'Sezioni personalizzate'], ['program', 'Programma'], ['results', 'Risultati'], ['teacher', 'La docente'],
  ['showcase', 'Corsi in vetrina'], ['gallery', 'Galleria'], ['reviews', 'Recensioni'], ['ba', 'Prima e dopo'], ['faq', 'Domande frequenti'],
];
// Tre sezioni hanno già un proprio interruttore storico nel contenuto
export const SECTION_FLAGS = { form: 'show_form', teacher: 'show_teacher', reviews: 'show_reviews' };

export function sectionOrder(k = {}) {
  const keys = LANDING_SECTIONS.map(([x]) => x);
  const saved = (Array.isArray(k.order) ? k.order : []).filter((x) => keys.includes(x));
  return [...new Set([...saved, ...keys])];
}
export function sectionVisible(k = {}, key) {
  if (SECTION_FLAGS[key]) return Boolean(k[SECTION_FLAGS[key]]);
  return !(Array.isArray(k.hidden) && k.hidden.includes(key));
}
