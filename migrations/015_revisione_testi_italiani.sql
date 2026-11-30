-- Revisione editoriale: non modifica prezzi, accessi, consensi, pagamenti o recensioni.
-- Le sostituzioni puntuali preservano le altre informazioni inserite dal gestionale.
UPDATE courses SET
  subtitle = replace(subtitle, 'Masterclass online di 6 mesi', 'Percorso avanzato di 6 mesi'),
  duration = replace(duration, 'Lezioni online', 'Lezioni a distanza'),
  description = replace(description, ' Un percorso per trasformare le difficoltà in nuove competenze professionali.', ''),
  materials = replace(replace(replace(replace(replace(replace(materials,
    'Affiancamento in chat privata', 'Affiancamento tramite messaggi privati'),
    'tramite chat privata', 'tramite messaggi privati'),
    'Chat privata con supporto diretto della docente.', 'Assistenza diretta della docente tramite messaggi privati.'),
    'Accesso alla chat dedicata ai prodotti', 'Accesso al gruppo dedicato ai prodotti'),
    'Assistenza e supporto tramite chat.', 'Assistenza tramite messaggi.'),
    'link diretti per acquistarli', 'collegamenti per acquistarli'),
  faq = (SELECT COALESCE(jsonb_agg(CASE WHEN f ? 'a' THEN
    jsonb_set(f, '{a}', to_jsonb(replace(replace(f->>'a',
      'Prenota una call', 'Prenota una consulenza'),
      'call gratuita', 'consulenza gratuita'))) ELSE f END ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(courses.faq) WITH ORDINALITY AS items(f, ord)),
  updated_at = now()
WHERE slug IN ('corso-base-laminazione-ciglia', 'laminazione-ciglia-no-colla-coreana',
  'corso-laminazione-avanzato', 'corso-laminazione-sopracciglia-tinta-grafica', 'percorso-completo');

UPDATE courses SET
  subtitle = replace(subtitle,
    'Un percorso completo dalla teoria alla pratica, per imparare da zero o consolidare le tue conoscenze.',
    'Basi teoriche e due tecniche pratiche per iniziare con la laminazione ciglia.'),
  description = replace(description,
    'Impara a eseguire il trattamento di laminazione ciglia partendo dalle basi. Un percorso che unisce teoria e pratica per aiutarti a lavorare con maggiore autonomia e sicurezza.',
    'Studia le basi della laminazione ciglia ed esercitati con due tecniche spiegate passo dopo passo. Il corso è pensato per chi inizia o vuole consolidare le conoscenze già acquisite.')
WHERE slug = 'corso-base-laminazione-ciglia';

UPDATE courses SET
  subtitle = replace(subtitle,
    'Due tecniche avanzate per ampliare le tue competenze e imparare a trattare anche le ciglia più difficili.',
    'Tecnica senza colla e tecnica coreana per chi conosce già le basi della laminazione ciglia.'),
  description = replace(description,
    'Approfondisci la laminazione ciglia con la tecnica senza colla e la tecnica coreana. Un percorso dedicato a chi conosce già le basi e vuole sviluppare nuove modalità di lavoro per affrontare anche i casi più complessi.',
    'Approfondisci due modalità di lavoro: tecnica senza colla e tecnica coreana. Le dimostrazioni passo dopo passo ti aiutano ad affrontare le ciglia difficili da trattare.')
WHERE slug = 'laminazione-ciglia-no-colla-coreana';

UPDATE courses SET description = replace(description,
  'Un percorso avanzato dedicato alle professioniste che vogliono affrontare con maggiore sicurezza le difficoltà del trattamento di laminazione ciglia.',
  'Cinque tecniche per affrontare le difficoltà della laminazione ciglia, con accesso alle lezioni e affiancamento per 6 mesi.')
WHERE slug = 'corso-laminazione-avanzato';

UPDATE courses SET
  subtitle = replace(subtitle,
    'Tre tecniche di laminazione, tinta grafica e progettazione per valorizzare ogni tipologia di sopracciglio.',
    'Tre tecniche di laminazione sopracciglia, scelta delle tinte e progettazione della tinta grafica.'),
  description = replace(description,
    'Un percorso completo dedicato alla laminazione sopracciglia e alla tinta grafica. Impara a valorizzare ogni tipologia di sopracciglio attraverso tecniche diverse e risultati personalizzati.',
    'Studia tre tecniche di laminazione e impara a progettare il sopracciglio con la tinta grafica. Il corso approfondisce le differenze tra le tinte e la scelta dei prodotti in base al risultato desiderato.')
WHERE slug = 'corso-laminazione-sopracciglia-tinta-grafica';

UPDATE courses SET
  subtitle = replace(subtitle,
    'Il percorso completo: laminazione ciglia e sopracciglia, tinta grafica e progetto russo.',
    'Tutti i corsi di laminazione ciglia e sopracciglia, con tinta grafica, progetto russo e un corso su Instagram.'),
  description = replace(description,
    $$Tutti i corsi in un unico percorso, dalle basi alle tecniche avanzate. Una formazione completa per approfondire la laminazione ciglia e sopracciglia, perfezionare i risultati e crescere professionalmente.

Il percorso unisce preparazione tecnica e comunicazione: imparerai anche a valorizzare il tuo lavoro, promuovere i trattamenti e raggiungere nuove potenziali clienti.$$,
    $$Il percorso riunisce tutti i corsi: dalla laminazione ciglia Base alle tecniche avanzate di Lami Advance, fino alle sopracciglia con tinta grafica e progetto russo.

Include anche un corso su Instagram e sull’acquisizione clienti, per presentare i trattamenti e comunicare il tuo lavoro.$$)
WHERE slug = 'percorso-completo';

UPDATE settings SET
  value = jsonb_set(value, '{tagline}', to_jsonb('Corsi di laminazione ciglia e sopracciglia, dalle basi alle tecniche avanzate.'::text)),
  updated_at = now()
WHERE key = 'academy' AND (coalesce(value->>'tagline','') = ''
  OR value->>'tagline' = '[Testo da fornire] Frase di presentazione dell''Academy');

WITH edited AS (
  SELECT key, replace(replace(replace(value->>'teacher_bio',
    $$Lavora nell'estetica da oltre quindici anni e dal 2020 è Master formatrice: insegna$$,
    $$Lavora nell’estetica da oltre quindici anni. Dal 2020 insegna$$),
    $$campionati internazionali online di estetica$$, $$campionati internazionali di estetica a distanza$$),
    $$Nel 2025 ha fondato l'Accademia online per portare la sua formazione a chi vuole crescere senza spostarsi: lezioni chiare, un metodo pratico e un percorso seguito passo dopo passo, dalle basi alle tecniche avanzate.

Al centro del suo insegnamento c'è l'aggiornamento continuo, perché un servizio di qualità nasce da una formazione che non si ferma mai.$$,
    $$Nel 2025 ha fondato l’accademia di formazione a distanza. I corsi uniscono teoria, dimostrazioni pratiche e accompagnamento durante lo studio, dalle basi alle tecniche avanzate.$$) AS bio
  FROM settings WHERE key = 'academy' AND value->>'teacher_bio' IS NOT NULL
)
UPDATE settings s SET value = jsonb_set(s.value, '{teacher_bio}', to_jsonb(e.bio)), updated_at = now()
FROM edited e WHERE s.key = e.key;
