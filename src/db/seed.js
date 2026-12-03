// Dati iniziali NON personali: impostazioni di default, stati CRM e catalogo confermato.
// Viene eseguito solo su tabelle vuote: non sovrascrive mai dati esistenti.

export const DEFAULT_SETTINGS = {
  academy: {
    name: 'Mary Beauty Expert Academy',
    tagline: 'Corsi di laminazione ciglia e sopracciglia, dalle basi alle tecniche avanzate.',
    about: '',
    teacher_name: 'Mariangela Nevola',
    teacher_bio: "Mariangela è la fondatrice e la docente di Mary Beauty Expert Academy. Lavora nell’estetica da oltre quindici anni. Dal 2020 insegna alle professioniste del settore le tecniche che applica ogni giorno con le sue clienti, più di mille fino a oggi.\n\nNel 2020 ha partecipato ai campionati internazionali di estetica a distanza, classificandosi ai primi posti. Nel 2025 ha fondato l’accademia di formazione a distanza. I corsi uniscono teoria, dimostrazioni pratiche e accompagnamento durante lo studio, dalle basi alle tecniche avanzate.\n\n«Ponetevi un obiettivo, impegnatevi ogni giorno e non smettete mai di formarvi.»",
    email: '',
    phone: '',
    whatsapp: '', // numero in formato internazionale, es. 39333...
    instagram: '',
    facebook: '',
    tiktok: '',
    banner: '',
    company_info: '',
    teacher_photo_file_id: null,
    intro_video_url: '',
    home_gallery: [],
    training_text: '',
  },
  legal: {
    privacy_html: '',
    terms_html: '',
    cookie_html: '',
    withdrawal_button: true, // pulsante "Recedi dal contratto" nel piè di pagina
  },
  price_unlock: {
    scope: 'course', // 'course' = solo il corso richiesto, 'all' = tutti i corsi
    duration_days: 30, // 0 = senza scadenza
    dedupe: 'email_or_phone', // 'email_or_phone' | 'none'
  },
  price_form: {
    // campi facoltativi configurabili: 'off' | 'optional' | 'required'
    city: 'optional',
    experience: 'optional',
    business: 'optional',
    message: 'optional',
  },
  booking: {
    enabled: false,
    slot_minutes: 30,
    buffer_minutes: 0,
    days_ahead: 21,
    min_notice_hours: 24,
    confirmation: 'manual', // 'manual' | 'auto'
    modes: ['telefono'], // 'telefono', 'video'
    reminder_hours: 0, // ore prima della call per il promemoria email (0 = nessun promemoria)
    cancel_hours: 0, // annullamento online consentito fino a N ore prima (0 = non consentito)
  },
  tracking: {
    meta_pixel_id: '',
    google_tag_id: '',
  },
  accounts: {
    registration_open: true,
  },
  certificate: {
    signature_file_id: null, // immagine JPEG della firma, se fornita
    heading: 'ATTESTATO DI COMPLETAMENTO',
    intro: 'Si attesta che',
    middle: 'ha completato il percorso formativo',
    footer: 'Documento rilasciato da {academy} a conferma della formazione svolta.',
  },
  home: {
    poster_file_id: null, // immagine di copertina caricata dal gestionale (vuoto = grafica predefinita)
    poster_alt: '',
  },
  payment_methods: {
    // attivabili dal gestionale; Stripe e PayPal funzionano solo se configurati nei Secrets
    stripe: true,
    paypal: true,
    bank: false,
    salon: true, // incasso confermato manualmente nel gestionale prima dello sblocco
  },
  bank: {
    holder: '',
    iban: '',
    bank_name: '',
    instructions: '',
  },
  gifts: {
    // sezione "Regala un corso": corso in regalo o gift card a importo
    enabled: true,
    amounts: [50, 100, 150, 250], // importi proposti per la gift card (euro)
    min_euro: 25, // importo libero: minimo e massimo
    max_euro: 1000,
    validity_days: 365, // validità del codice dal pagamento (0 = senza scadenza)
  },
  notifications: {
    // avvisi email a Mariangela (all'email pubblica dell'Academy)
    price_request: true,
    call: true,
    info: true,
    sale: true,
  },
};

export const DEFAULT_STATUSES = [
  'Nuovo contatto', 'Da ricontattare', 'Contattato', 'Interessato', 'Call effettuata',
  'Prezzo/offerta comunicati', 'In attesa di pagamento', 'Vendita conclusa', 'Non interessato',
];

const COURSES = [
  { slug: 'corso-base-laminazione-ciglia', title: 'Laminazione ciglia Base', subtitle: 'Corso completo dalla teoria alla pratica. Punto di partenza per imparare la laminazione delle ciglia.' },
  { slug: 'laminazione-ciglia-no-colla-coreana', title: 'Laminazione ciglia no colla e coreana', subtitle: 'Approfondisci la tecnica coreana e la variante senza colla, con un focus su come lavorare anche le ciglia più difficili da trattare.' },
  { slug: 'corso-laminazione-avanzato', title: 'Lami Advance', subtitle: 'Impara a gestire le difficoltà della laminazione base, prevenire gli errori e ottenere risultati ottimali.' },
  { slug: 'corso-laminazione-sopracciglia-tinta-grafica', title: 'Laminazione sopracciglia', subtitle: 'Impara la laminazione sopracciglia e la tinta grafica, dalla preparazione alla pratica.' },
];

export async function seed(db, { log = () => {} } = {}) {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.query('INSERT INTO settings(key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, value]);
  }
  const st = await db.query('SELECT count(*)::int AS n FROM crm_statuses');
  if (st.rows[0].n === 0) {
    for (let i = 0; i < DEFAULT_STATUSES.length; i++) {
      await db.query('INSERT INTO crm_statuses(label, position, is_default) VALUES ($1, $2, $3)', [DEFAULT_STATUSES[i], i, i === 0]);
    }
    log('Stati CRM iniziali creati');
  }
  const cs = await db.query('SELECT count(*)::int AS n FROM courses');
  if (cs.rows[0].n === 0) {
    const ids = [];
    for (let i = 0; i < COURSES.length; i++) {
      const c = COURSES[i];
      const r = await db.query(
        `INSERT INTO courses(slug, title, subtitle, status, position, featured) VALUES ($1,$2,$3,'published',$4,true) RETURNING id`,
        [c.slug, c.title, c.subtitle, i]);
      ids.push(r.rows[0].id);
    }
    const b = await db.query(
      `INSERT INTO courses(slug, title, subtitle, status, position, featured, is_bundle) VALUES ($1,$2,$3,'published',$4,true,true) RETURNING id`,
      ['percorso-completo', 'Corso completo ciglia + sopracciglia', 'Tutti i corsi in un unico percorso: laminazione ciglia, Lami Advance e laminazione sopracciglia con tinta grafica.', COURSES.length]);
    await db.query(`UPDATE courses SET badge = 'Più completo' WHERE id = $1`, [b.rows[0].id]);
    for (const id of ids) await db.query('INSERT INTO bundle_items(bundle_id, course_id) VALUES ($1,$2)', [b.rows[0].id, id]);
    log('Catalogo iniziale creato (5 corsi, contenuti e prezzi da completare in admin)');
  }
}
