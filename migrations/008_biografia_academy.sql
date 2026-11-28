-- Biografia della docente centrata sull'Academy: sostituisce il testo precedente solo se non è stato modificato.
UPDATE settings SET value = value || jsonb_build_object('teacher_bio', $bio$Mariangela è la fondatrice e la docente di Mary Beauty Expert Academy. Lavora nell'estetica da oltre quindici anni e dal 2020 è Master formatrice: insegna alle professioniste del settore le tecniche che applica ogni giorno con le sue clienti, più di mille fino a oggi.

Nel 2020 ha partecipato ai campionati internazionali online di estetica, classificandosi ai primi posti. Nel 2025 ha fondato l'Accademia online per portare la sua formazione a chi vuole crescere senza spostarsi: lezioni chiare, un metodo pratico e un percorso seguito passo dopo passo, dalle basi alle tecniche avanzate.

Al centro del suo insegnamento c'è l'aggiornamento continuo, perché un servizio di qualità nasce da una formazione che non si ferma mai.

«Ponetevi un obiettivo, impegnatevi ogni giorno e non smettete mai di formarvi.»$bio$::text)
 WHERE key = 'academy' AND (COALESCE(value->>'teacher_bio', '') = '' OR value->>'teacher_bio' = $old$Mariangela lavora nell'estetica da oltre quindici anni. Nel 2018 ha aperto a Barletta L'Angolo del Benessere insieme alla sorella Antonella; otto anni dopo ha rinnovato completamente il centro con un concept "Luxury Relax", e oggi le clienti soddisfatte sono più di mille.

Nel 2020 ha partecipato ai campionati internazionali online di estetica, classificandosi ai primi posti, e nello stesso anno ha iniziato a lavorare come Master, formando altre professioniste del settore. Da qui, nel 2025, è nata la sua Accademia online: accompagnare le nuove estetiste con lo stesso metodo costruito nel suo centro, fatto di formazione continua, innovazione e servizi sempre più qualificati.

«Ponetevi un obiettivo, impegnatevi ogni giorno e non smettete mai di formarvi.»$old$);
