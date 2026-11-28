-- Biografia della docente (fonte: articolo BarlettaViva). Si applica solo se il campo è ancora vuoto.
UPDATE settings SET value = value || jsonb_build_object('teacher_bio', $bio$Mariangela lavora nell'estetica da oltre quindici anni. Nel 2018 ha aperto a Barletta L'Angolo del Benessere insieme alla sorella Antonella; otto anni dopo ha rinnovato completamente il centro con un concept "Luxury Relax", e oggi le clienti soddisfatte sono più di mille.

Nel 2020 ha partecipato ai campionati internazionali online di estetica, classificandosi ai primi posti, e nello stesso anno ha iniziato a lavorare come Master, formando altre professioniste del settore. Da qui, nel 2025, è nata la sua Accademia online: accompagnare le nuove estetiste con lo stesso metodo costruito nel suo centro, fatto di formazione continua, innovazione e servizi sempre più qualificati.

«Ponetevi un obiettivo, impegnatevi ogni giorno e non smettete mai di formarvi.»$bio$::text)
 WHERE key = 'academy' AND COALESCE(value->>'teacher_bio', '') = '';
UPDATE settings SET value = value || '{"teacher_name": "Mariangela Nevola"}'::jsonb
 WHERE key = 'academy' AND COALESCE(value->>'teacher_name', '') IN ('', 'Mariangela');
