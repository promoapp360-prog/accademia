-- Informazioni fornite dalla titolare per il solo corso Lami Advance.
-- Non modifica lo stato delle vendite, i pagamenti o la disponibilità del corso.
UPDATE courses SET
  subtitle = 'Cinque tecniche di laminazione per affrontare con sicurezza le difficoltà che incontri durante il trattamento, dalla teoria alla correzione dei risultati.',
  description = 'Lami Advance: impara a gestire le difficoltà della laminazione.

Hai già provato e ti sei trovata davanti a una difficoltà che non sapevi risolvere? Non sei sola.

Con questo percorso impari a capire cosa è successo, a correggerlo e a lavorare con più sicurezza.',
  objectives = 'Riconosci le cause delle difficoltà prima che diventino problemi.
Impari cinque tecniche diverse e capisci quando usare ciascuna.
Sai correggere una laminazione bruciata o eseguita male.',
  program = 'Tecnica No Glue, per lavorare senza colla e gestire il posizionamento delle ciglia.
Prima tecnica coreana.
Seconda tecnica coreana.
Tecnica coreana con colla e dettagli, incluso l’effetto ciglia a spiga.
Correzione della laminazione, per riparare una laminazione bruciata o eseguita in modo non corretto.',
  duration = 'Lezioni online, seguibili in autonomia, con accesso per 6 mesi.',
  materials = 'Affiancamento dedicato per 6 mesi tramite chat privata su Telegram.
Gruppo di confronto e condivisione, e gruppo aggiornamenti gestito dalla docente.
Dispensa teorica in PDF e lista di prodotti consigliati.',
  certificate_info = 'Due attestati di partecipazione: Laminazione Ciglia Avanzata e Tecniche Coreane di Laminazione.',
  audience = 'Per chi ha già frequentato il corso base e vuole diventare un’esperta.',
  requirements = 'Questa Masterclass non è per te se non hai già frequentato il corso base.',
  faq = '[{"q":"Come funziona l’iscrizione anticipata?","a":"Apertura a dicembre: la data esatta ti sarà comunicata a breve. Non paghi subito: il pagamento è richiesto all’apertura del corso, e puoi scegliere di pagare in 3 rate."},{"q":"Come posso iscrivermi alla Masterclass Lami Advance?","a":"Usa il pulsante «Scopri il prezzo» per accedere al prezzo riservato e alla richiesta di iscrizione. Ti scriveremo appena il corso sarà aperto."}]'::jsonb,
  list_price_cents = 26900,
  offer_price_cents = 23900,
  price_note = 'Iscrizione anticipata. Apertura a dicembre: la data esatta ti sarà comunicata a breve. Non paghi subito: il pagamento è richiesto all’apertura del corso, e puoi scegliere di pagare in 3 rate. Iscriviti oggi e blocca il tuo prezzo.',
  updated_at = now()
WHERE slug = 'corso-laminazione-avanzato';
