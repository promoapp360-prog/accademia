-- Contenuti approvati forniti dalla titolare: correzione editoriale e organizzazione.
-- Non modifica prezzi, pagamenti, accessi acquistati, URL, video o stato di pubblicazione.
UPDATE courses SET
  title = 'Laminazione ciglia Base',
  subtitle = 'Un percorso completo dalla teoria alla pratica, per imparare da zero o consolidare le tue conoscenze.',
  description = 'Impara a eseguire il trattamento di laminazione ciglia partendo dalle basi. Un percorso che unisce teoria e pratica per aiutarti a lavorare con maggiore autonomia e sicurezza.',
  program = 'Le basi teoriche della laminazione ciglia.
Due tecniche pratiche, con spiegazioni dettagliate e trattamento passo dopo passo.',
  duration = 'Lezioni online dalla teoria alla pratica.',
  objectives = 'Acquisire una base solida nella laminazione ciglia.
Comprendere la tecnica e le fasi del trattamento.
Gestire il trattamento con maggiore autonomia e sicurezza.',
  audience = 'Parti da zero e vuoi imparare la laminazione ciglia in modo chiaro e professionale.
Hai già esperienza, ma vuoi colmare alcune lacune e consolidare le tue conoscenze.',
  requirements = 'Il percorso è adatto anche a chi non ha una formazione precedente nella laminazione ciglia.',
  materials = 'Dispensa didattica in PDF scaricabile.
Lezioni bonus e contenuti aggiuntivi previsti dal percorso.
Accesso alla chat dedicata ai prodotti, con link diretti per acquistarli.
Affiancamento in chat privata per 3 mesi, direttamente con la docente, con aggiornamenti, confronto e supporto.',
  updated_at = now()
WHERE slug = 'corso-base-laminazione-ciglia';

UPDATE courses SET
  title = 'Laminazione ciglia no colla e coreana',
  subtitle = 'Due tecniche avanzate per ampliare le tue competenze e imparare a trattare anche le ciglia più difficili.',
  description = 'Approfondisci la laminazione ciglia con la tecnica senza colla e la tecnica coreana. Un percorso dedicato a chi conosce già le basi e vuole sviluppare nuove modalità di lavoro per affrontare anche i casi più complessi.',
  program = 'Teoria delle tecniche avanzate di laminazione ciglia.
Tecnica di laminazione senza colla.
Tecnica di laminazione coreana.
Lezioni pratiche dettagliate, con spiegazioni passo dopo passo.',
  duration = 'Lezioni online di teoria e pratica.',
  objectives = 'Ampliare le tue competenze nella laminazione ciglia.
Approfondire la tecnica senza colla e la tecnica coreana.
Imparare a gestire le ciglia difficili da trattare.',
  audience = 'Hai già le basi della laminazione e vuoi approfondire le tecniche avanzate.
Incontri difficoltà nel trattare alcune tipologie di ciglia.
Desideri ampliare le tue competenze professionali.',
  requirements = 'È necessaria una buona conoscenza delle basi della laminazione ciglia. Se non hai ancora frequentato un corso base o acquisito le competenze fondamentali, inizia dal corso Laminazione ciglia Base.',
  materials = 'Dispensa didattica in PDF scaricabile.
Accesso alla chat dedicata ai prodotti, con link diretti per acquistarli.
Affiancamento in chat privata per 3 mesi, direttamente con la docente, con aggiornamenti, confronto e supporto.',
  updated_at = now()
WHERE slug = 'laminazione-ciglia-no-colla-coreana';

UPDATE courses SET
  title = 'Lami Advance',
  subtitle = 'Masterclass online di 6 mesi: impara a riconoscere e gestire le difficoltà della laminazione ciglia con cinque tecniche.',
  description = 'Un percorso avanzato dedicato alle professioniste che vogliono affrontare con maggiore sicurezza le difficoltà del trattamento di laminazione ciglia.

Imparerai a riconoscere le cause dei problemi, scegliere la tecnica più adatta e intervenire anche su una laminazione bruciata o eseguita in modo non corretto. Un percorso per trasformare le difficoltà in nuove competenze professionali.',
  program = 'Tecnica No Glue, per lavorare senza colla e gestire il posizionamento delle ciglia.
Tecnica coreana senza colla.
Tecnica coreana con colla e dettagli, incluso l’effetto ciglia a spiga.
Tecnica True Lift.
Correzione della laminazione, per intervenire su ciglia bruciate o su un trattamento eseguito in modo non corretto.',
  duration = 'Lezioni online da seguire in autonomia, con accesso per 6 mesi.',
  objectives = 'Riconoscere le cause delle difficoltà durante il trattamento e gestire i casi complessi.
Utilizzare cinque tecniche differenti.
Capire quando scegliere una tecnica rispetto a un’altra.
Correggere una laminazione bruciata o eseguita in modo non corretto.
Lavorare con maggiore consapevolezza e sicurezza.',
  materials = 'Affiancamento dedicato per 6 mesi tramite chat privata.
Gruppo di confronto e condivisione.
Gruppo aggiornamenti.
Dispensa teorica in PDF.
Lista dei prodotti consigliati.',
  certificate_info = 'Tre attestati di partecipazione dedicati alla laminazione ciglia avanzata e alle tecniche coreane di laminazione.',
  audience = 'Professioniste con una formazione di base che vogliono approfondire la laminazione ciglia e imparare a gestire le difficoltà del trattamento.',
  requirements = 'È fondamentale avere basi solide nella laminazione ciglia. Se non hai ancora una formazione di base, inizia dal corso Laminazione ciglia Base per comprendere e sfruttare al meglio questo percorso avanzato.',
  faq = (SELECT COALESCE(jsonb_agg(CASE WHEN f->>'q' = 'Come posso iscrivermi alla Masterclass Lami Advance?'
    THEN jsonb_set(f, '{a}', to_jsonb('Usa il pulsante «Prenota una call» per ricevere tutte le informazioni sul corso e sull’iscrizione.'::text))
    ELSE f END ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(courses.faq) WITH ORDINALITY AS items(f, ord)),
  updated_at = now()
WHERE slug = 'corso-laminazione-avanzato';

UPDATE courses SET
  title = 'Masterclass sopracciglia: laminazione e tinta grafica',
  subtitle = 'Tre tecniche di laminazione, tinta grafica e progettazione per valorizzare ogni tipologia di sopracciglio.',
  description = 'Un percorso completo dedicato alla laminazione sopracciglia e alla tinta grafica. Impara a valorizzare ogni tipologia di sopracciglio attraverso tecniche diverse e risultati personalizzati.',
  program = 'Tre diverse tecniche di laminazione sopracciglia.
Le differenze tra le varie tipologie di tinta.
La tecnica di tinta grafica e la progettazione del sopracciglio.
La scelta della tecnica e dei prodotti in base al risultato desiderato.',
  duration = 'Lezioni online da seguire quando vuoi, con accesso al corso per 3 mesi.',
  objectives = 'Approfondire tecniche diverse per valorizzare le sopracciglia.
Personalizzare il trattamento in base al risultato desiderato.
Colmare eventuali lacune e ampliare le tue conoscenze.',
  audience = 'Parti da zero e vuoi imparare la laminazione sopracciglia e la tinta grafica.
Hai già frequentato corsi di laminazione sopracciglia e vuoi approfondire, imparare nuove tecniche o colmare alcune lacune.',
  requirements = 'Il corso è adatto sia a chi inizia da zero, sia a chi ha già esperienza.',
  materials = 'PDF teorico scaricabile.
Chat privata con supporto diretto della docente.
Consigli sui prodotti da utilizzare.',
  certificate_info = 'Attestato di partecipazione.',
  updated_at = now()
WHERE slug = 'corso-laminazione-sopracciglia-tinta-grafica';

UPDATE courses SET
  title = 'Lami Expert',
  subtitle = 'Il percorso completo: laminazione ciglia e sopracciglia, tinta grafica e progetto russo.',
  description = 'Tutti i corsi in un unico percorso, dalle basi alle tecniche avanzate. Una formazione completa per approfondire la laminazione ciglia e sopracciglia, perfezionare i risultati e crescere professionalmente.

Il percorso unisce preparazione tecnica e comunicazione: imparerai anche a valorizzare il tuo lavoro, promuovere i trattamenti e raggiungere nuove potenziali clienti.',
  program = 'Laminazione ciglia Base: teoria e pratica con due tecniche.
Lami Advance: teoria per gestire le difficoltà e perfezionare i risultati.
Cinque tecniche avanzate: laminazione senza colla, coreana senza colla, coreana con colla, True Lift e correzione delle ciglia bruciate o di una laminazione eseguita in modo non corretto.
Laminazione sopracciglia: tre tecniche, tinta grafica e approfondimento sulle tipologie di tinta.
Progetto russo.
Corso bonus dedicato a Instagram e all’acquisizione clienti: valorizzare il lavoro, comunicare in modo efficace e promuovere i trattamenti.',
  objectives = 'Approfondire la laminazione ciglia e sopracciglia, dalle basi alle tecniche avanzate.
Scegliere le tecniche in modo più consapevole e perfezionare i risultati.
Valorizzare il tuo lavoro sui social e comunicare i tuoi trattamenti.
Sviluppare competenze utili alla crescita della tua attività.',
  audience = 'Desideri investire in una formazione completa nella laminazione ciglia e sopracciglia.
Vuoi approfondire le tecniche e dedicare tempo allo studio e alla pratica.
Cerchi un percorso che unisca competenze tecniche e comunicazione del tuo lavoro.',
  requirements = 'Lami Expert richiede impegno, costanza e voglia di imparare. Ogni tecnica va studiata, compresa e messa in pratica con calma: non è un percorso da seguire di fretta o per ottenere risultati immediati senza studio e pratica.',
  materials = 'PDF teorici scaricabili.
Assistenza e supporto tramite chat.
Aggiornamenti formativi.
Corso bonus dedicato a Instagram e all’acquisizione clienti.',
  certificate_info = 'Attestati di partecipazione per ogni corso incluso.',
  updated_at = now()
WHERE slug = 'percorso-completo';
