// Regole di disponibilità, date di avvio lezioni e avvisi comuni dei 5 corsi.
// Quando un corso in preiscrizione viene riaperto dal gestionale (sales_open = true), diventa automaticamente acquistabile.
const AVAILABILITY_BY_SLUG = {
  'corso-base-laminazione-ciglia': {
    mode: 'immediate',
    statusLabel: 'Acquistabile da subito',
    availabilityNote: 'Acquistabile da subito, con accesso immediato alle lezioni per 3 mesi e assistenza privata per 3 mesi.',
    accessMonths: 3,
    supportMonths: 3,
    certificatesCount: 1,
  },
  'laminazione-ciglia-no-colla-coreana': {
    mode: 'immediate',
    statusLabel: 'Acquistabile da subito',
    availabilityNote: 'Acquistabile da subito, con accesso immediato alle lezioni per 3 mesi e assistenza post-corso per 3 mesi. Previsti 2 attestati di partecipazione.',
    koreanNote: 'Nota importante: chi acquista Lami Advance oppure Lami Express – Percorso completo ha già inclusa la tecnica coreana, senza doverla acquistare separatamente.',
    accessMonths: 3,
    supportMonths: 3,
    certificatesCount: 2,
  },
  'corso-laminazione-avanzato': {
    mode: 'scheduled',
    startsAt: '2026-12-28T00:00:00+01:00',
    startsLabel: '28 dicembre 2026',
    statusLabel: 'Iscrizione aperta · Lezioni dal 28 dicembre 2026',
    availabilityNote: 'Puoi iscriverti e pagare da subito: le lezioni saranno disponibili nella tua area riservata a partire dal 28 dicembre 2026 per 6 mesi, con assistenza post-corso per 6 mesi e 4 attestati di partecipazione.',
    koreanNote: 'Chi acquista Lami Advance ha già inclusa la tecnica coreana, senza doverla acquistare separatamente.',
    accessMonths: 6,
    supportMonths: 6,
    certificatesCount: 4,
  },
  'corso-laminazione-sopracciglia-tinta-grafica': {
    mode: 'preenrollment',
    activationLabel: 'gennaio 2027',
    statusLabel: 'Preiscrizione aperta · Attivazione gennaio 2027',
    availabilityNote: 'Puoi consultare da subito tutte le informazioni ed effettuare la preiscrizione. Il corso verrà attivato a gennaio 2027, con lezioni disponibili per 3 mesi e assistenza per 3 mesi.',
    accessMonths: 3,
    supportMonths: 3,
    certificatesCount: 1,
  },
  'percorso-completo': {
    mode: 'preenrollment',
    activationLabel: 'gennaio 2027',
    statusLabel: 'Preiscrizione aperta · Attivazione gennaio 2027',
    availabilityNote: 'Puoi consultare da subito tutte le informazioni ed effettuare la preiscrizione. Il percorso verrà attivato a gennaio 2027, con lezioni disponibili per 6 mesi, assistenza post-corso per 6 mesi e 7 attestati di partecipazione.',
    koreanNote: 'Chi acquista Lami Express – Percorso completo ha già inclusa la tecnica coreana, senza doverla acquistare separatamente.',
    accessMonths: 6,
    supportMonths: 6,
    certificatesCount: 7,
  },
};

export const COMMON_COURSE_GUARANTEES = {
  materials: 'Nella tua area riservata hai sempre a disposizione la dispensa teorica scaricabile in formato PDF e gli attestati di partecipazione previsti dal corso, anch’essi scaricabili in PDF.',
  updates: 'Hai diritto ad aggiornamenti continui e gratuiti per tutta la durata dell’assistenza prevista (3 o 6 mesi), a condizione di rimanere nella relativa chat di assistenza WhatsApp.',
};

export function courseAvailability(course, now = new Date()) {
  const slug = String(course?.slug || '');
  const info = AVAILABILITY_BY_SLUG[slug] || null;
  if (!info) return null;
  if (info.mode === 'preenrollment' && course?.sales_open) {
    return { ...info, mode: 'immediate', statusLabel: 'Acquistabile da subito' };
  }
  if (info.mode === 'scheduled' && info.startsAt && now >= new Date(info.startsAt)) {
    return {
      ...info,
      mode: 'immediate',
      startsAt: null,
      statusLabel: 'Acquistabile da subito',
      availabilityNote: `Acquistabile da subito, con accesso alle lezioni per ${info.accessMonths} mesi e assistenza post-corso per ${info.supportMonths} mesi.`,
    };
  }
  return info;
}

export function isPreenrollmentCourse(course, now = new Date()) {
  return courseAvailability(course, now)?.mode === 'preenrollment';
}

export function courseAccessStartDate(course, now = new Date()) {
  const info = courseAvailability(course, now);
  if (!info?.startsAt) return null;
  const dt = new Date(info.startsAt);
  return Number.isNaN(dt.getTime()) || dt <= now ? null : dt.toISOString();
}
