-- Titoli dei corsi senza parole tutte in maiuscolo (più leggibili con il font dei titoli).
-- Si aggiornano solo i titoli rimasti quelli iniziali: se l'Academy li ha già modificati dal gestionale, restano com'erano.
UPDATE courses SET title = 'Laminazione ciglia Base', updated_at = now()
 WHERE slug = 'corso-base-laminazione-ciglia' AND title = 'Laminazione ciglia BASE';
UPDATE courses SET title = 'Laminazione ciglia no colla e coreana', updated_at = now()
 WHERE slug = 'laminazione-ciglia-no-colla-coreana' AND title = 'Laminazione ciglia NO COLLA e COREANA';
UPDATE courses SET title = 'Laminazione sopracciglia', updated_at = now()
 WHERE slug = 'corso-laminazione-sopracciglia-tinta-grafica' AND title = 'Laminazione SOPRACCIGLIA';
UPDATE courses SET title = 'Corso completo ciglia + sopracciglia', updated_at = now()
 WHERE slug = 'percorso-completo' AND title = 'Corso completo CIGLIA + SOPRACCIGLIA';
