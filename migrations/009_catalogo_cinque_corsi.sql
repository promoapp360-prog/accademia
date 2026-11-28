-- Catalogo allineato ai corsi reali: 4 corsi + corso completo, con etichetta facoltativa sulla card.
-- I titoli e le descrizioni si aggiornano solo se sono ancora quelli iniziali (non tocca le modifiche fatte dal gestionale).
ALTER TABLE courses ADD COLUMN IF NOT EXISTS badge text NOT NULL DEFAULT '';

UPDATE courses SET title = 'Laminazione ciglia BASE', subtitle = 'Corso completo dalla teoria alla pratica. Punto di partenza per imparare la laminazione delle ciglia.', position = 0, updated_at = now()
 WHERE slug = 'corso-base-laminazione-ciglia' AND title = 'Corso base laminazione ciglia';

UPDATE courses SET title = 'Lami Advance', subtitle = 'Impara a gestire le difficoltà della laminazione base, prevenire gli errori e ottenere risultati ottimali.', position = 2, updated_at = now()
 WHERE slug = 'corso-laminazione-avanzato' AND title = 'Corso laminazione avanzato';

UPDATE courses SET title = 'Laminazione SOPRACCIGLIA', subtitle = 'Impara la laminazione sopracciglia e la tinta grafica, dalla preparazione alla pratica.', position = 3, updated_at = now()
 WHERE slug = 'corso-laminazione-sopracciglia-tinta-grafica' AND title = 'Corso laminazione sopracciglia e tinta grafica';

UPDATE courses SET title = 'Corso completo CIGLIA + SOPRACCIGLIA', subtitle = 'Tutti i corsi in un unico percorso: laminazione ciglia, Lami Advance e laminazione sopracciglia con tinta grafica.', badge = 'Più completo', position = 4, updated_at = now()
 WHERE slug = 'percorso-completo' AND title = 'Percorso completo';

-- Corso mancante: no colla e coreana (solo se non esiste già)
INSERT INTO courses(slug, title, subtitle, status, position, featured, category_id)
SELECT 'laminazione-ciglia-no-colla-coreana', 'Laminazione ciglia NO COLLA e COREANA',
  'Approfondisci la tecnica coreana e la variante senza colla, con un focus su come lavorare anche le ciglia più difficili da trattare.',
  'published', 1, true, (SELECT category_id FROM courses WHERE slug = 'corso-base-laminazione-ciglia')
WHERE NOT EXISTS (SELECT 1 FROM courses WHERE slug = 'laminazione-ciglia-no-colla-coreana')
  AND EXISTS (SELECT 1 FROM courses WHERE slug = 'corso-base-laminazione-ciglia'); -- solo su un catalogo già esistente: su un'installazione nuova lo crea il seed

-- Il corso completo include anche il nuovo corso
INSERT INTO bundle_items(bundle_id, course_id)
SELECT b.id, n.id FROM courses b, courses n
 WHERE b.slug = 'percorso-completo' AND b.is_bundle AND n.slug = 'laminazione-ciglia-no-colla-coreana'
ON CONFLICT DO NOTHING;
