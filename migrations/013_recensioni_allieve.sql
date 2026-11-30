-- Recensioni fornite dalla titolare per la sezione pubblica "Dicono di noi".
-- Conserva voti, iniziali e testi originali; non altera le recensioni già presenti.
INSERT INTO reviews (author, body, authorized, published, created_at)
SELECT v.author, v.body, true, true, now() - v.position * interval '1 second'
FROM (VALUES
  (1, 'Giulia M.', $review$★★★★★
Finalmente un corso dove le cose vengono spiegate bene e senza dare nulla per scontato. Mi sono trovata davvero bene con Mariangela.$review$),
  (2, 'Francesca R.', $review$★★★★★
Partivo completamente da zero con la laminazione ciglia. Le spiegazioni sono semplici e molto dettagliate.$review$),
  (3, 'Martina C.', $review$★★★★★
Corso fatto veramente bene. Ho apprezzato soprattutto la possibilità di rivedere le lezioni quando volevo.$review$),
  (4, 'Alessia P.', $review$★★★★★
Mariangela è bravissima a trasmettere quello che sa. Si vede la passione che mette nel suo lavoro.$review$),
  (5, 'Chiara S.', $review$★★★★★
Avevo già fatto altri corsi di laminazione ma qui ho trovato tante informazioni che non conoscevo.$review$),
  (6, 'Valentina D.', $review$★★★★★
Mi sono regalata questo corso per iniziare qualcosa di nuovo. Sono molto contenta della scelta.$review$),
  (7, 'Sara L.', $review$★★★★★
Spiegazioni chiare e tanti piccoli consigli pratici che fanno la differenza.$review$),
  (8, 'Federica B.', $review$★★★★☆
Ho seguito il corso avanzato di laminazione. Molto interessante, soprattutto la parte dedicata alle diverse tecniche. Mi sarebbe piaciuto vedere ancora più esempi pratici.$review$),
  (9, 'Jessica T.', $review$★★★★★
All'inizio ero un po' titubante perché era un corso online, invece mi sono dovuta ricredere.$review$),
  (10, 'Roberta A.', $review$★★★★★
Ho scelto il percorso completo perché volevo approfondire sia le ciglia che le sopracciglia. Contenuti ben organizzati.$review$),
  (11, 'Ilaria F.', $review$★★★★★
Brava Mariangela! Riesce a spiegare anche le cose più complicate in modo semplice.$review$),
  (12, 'Elisa G.', $review$★★★★★
Lavoro già nel settore estetico e cercavo qualcosa per migliorare la mia preparazione. Il corso avanzato è quello che cercavo.$review$),
  (13, 'Noemi V.', $review$★★★★★
Mi è piaciuto molto il corso sulle sopracciglia e sulla tinta grafica. Spiegato passo passo, senza confusione.$review$),
  (14, 'Simona N.', $review$★★★★★
Ho due bambini e poco tempo a disposizione. Poter studiare da casa con i miei ritmi è stato fondamentale.$review$),
  (15, 'Claudia E.', $review$★★★★☆
Un bel percorso formativo, chiaro e professionale. Alcuni passaggi li ho rivisti più volte per memorizzare bene la tecnica.$review$),
  (16, 'Aurora Z.', $review$★★★★★
Non pensavo che dietro la laminazione ci fossero così tante cose da sapere. Davvero interessante!$review$),
  (17, 'Veronica M.', $review$★★★★★
Ho apprezzato il modo di spiegare di Mariangela, molto naturale e mai pesante.$review$),
  (18, 'Beatrice R.', $review$★★★★★
Il corso base è perfetto per chi, come me, vuole iniziare ad avvicinarsi a questo mondo.$review$),
  (19, 'Eleonora C.', $review$★★★★★
Mi è piaciuta soprattutto l'attenzione ai dettagli. Anche le piccole cose vengono spiegate con cura.$review$),
  (20, 'Antonella P.', $review$★★★★★
Una bella esperienza formativa. Cercavo un percorso serio per crescere professionalmente nel mondo beauty e ho trovato contenuti molto interessanti.$review$)
) AS v(position, author, body)
WHERE NOT EXISTS (
  SELECT 1 FROM reviews r
  WHERE r.course_id IS NULL AND r.author = v.author AND r.body = v.body
);
