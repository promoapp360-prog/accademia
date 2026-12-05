# Mary Beauty Expert Academy

Applicazione Node.js con pagine HTML renderizzate sul server e PostgreSQL. Non usa React né Tailwind.

## Avvio e verifiche

- Workflow: `Start application`, comando `npm start`, porta 5000.
- Controllo sintattico: `npm run check`.
- Test senza database: `node --test $(rg --files-without-match 'helpers\.js' test/*.test.js)`.
- La suite completa richiede `TEST_DATABASE_URL` dedicato: `test/helpers.js` svuota lo schema di quel database. Non indirizzarla mai al database di sviluppo o di produzione.

## Area allieve

- `/area`: dashboard, riepilogo personale e ripresa dell’ultima lezione autorizzata.
- `/area/corsi`, `/area/esplora`, `/area/acquisti`, `/area/materiali`, `/area/attestati`, `/area/profilo`, `/area/assistenza`.
- `/area/carrello`: carrello per allieve registrate, con pagamento presso il centro o Stripe quando Stripe è configurato e attivo.
- Le query di riepilogo e catalogo sono in `src/services/student-area.js`.
- La presentazione usa `src/views/student-layout.js`, `src/views/student-dashboard.js` e `public/css/student-area.css`.
- Il catalogo utilizza il flusso di acquisto già presente, senza introdurre connettori di pagamento.
- Le copertine pubbliche e personali condividono `src/views/course-cover.js`.

## Area amministrativa

Il gestionale conserva `adminLayout` e i controlli `requireAdmin`. Il profilo amministrativo è `/admin/profilo`; la validazione dei dati è condivisa con il profilo allieva, ma accessi, impaginazione e destinazioni sono distinti.

- Gli stili del gestionale sono isolati in `public/css/admin-area.css`, caricato solo da `adminLayout`: non applicarli al sito pubblico o all’area allieve.
- `SALON_BROWSER_CHECK=1 ADMIN_BROWSER_CHECK=1 node scripts/verify-salon.js` verifica anche nove schermate amministrative con dati sintetici isolati, menu mobile, tastiera e viewport 375/430/768/1440 px e orizzontale.
- Nei moduli pubblici di preventivo, contatto e consulenza, nome, cognome ed email di un’allieva autenticata provengono dalla sessione lato server; la scheda CRM è collegata all’ID account. Il cellulare resta modificabile per poter indicare un recapito alternativo.

## Pagamento in salone e documenti

- Il metodo è attivabile in **Impostazioni → Metodi di pagamento**. Non richiede Stripe né cambia le modalità commerciali dei singoli corsi.
- Un’allieva registrata può acquistare dal catalogo i corsi pubblicati, con vendite aperte e prezzo definito, anche senza consulenza e indipendentemente dalla modalità commerciale impostata. I prezzi compaiono solo nell’area autenticata; le pagine pubbliche non li mostrano.
- Il carrello consente il pagamento presso il centro o, quando configurato e attivo, Stripe. Richiede l’accettazione delle condizioni e registra un ordine per ogni corso selezionato. Con Stripe gli ordini vengono saldati insieme in un’unica sessione verificata lato server; con il pagamento in sede restano bloccati finché l’amministrazione non conferma il saldo in Vendite.
- Per vendite concordate fuori dal carrello, il gestionale può continuare a creare un ordine con prezzo concordato e generare un link privato.
- L’ordine in salone resta in attesa. In **Vendite → Ordine**, «Conferma pagamento e sblocca corso» registra il residuo e attiva l’iscrizione nella stessa transazione. Un doppio clic non duplica incasso o accesso.
- Le copie contrattuali e i consensi sono conservati separatamente dalle impostazioni modificabili. Durante il termine ordinario di recesso, i contenuti acquistati richiedono due dichiarazioni esplicite, la consegna di una conferma scaricabile e una richiesta separata di avvio. Il controllo comprende pacchetti, video e file didattici. La registrazione dell’avvio non certifica quanti secondi di video siano stati visti.
- Privacy, cookie e condizioni sono bozze modificabili in **Impostazioni → Testi legali**, da validare con un consulente prima dell’uso commerciale. Verificare anche contratti con i fornitori, trasferimenti e tempi effettivi di conservazione. Le bozze non configurano cancellazioni automatiche.
- Le ricevute sono scaricabili anche senza SMTP. L’invio email reale resta subordinato alla configurazione dedicata e all’abilitazione esplicita già prevista.
- I lettori YouTube/Vimeo non vengono caricati prima della scelta per il singolo video o del consenso ai contenuti esterni, distinto dal marketing. Mai autoplay.
- `node scripts/verify-salon.js`: controlli HTTP/SQL con dati sintetici e strutture isolate **all’interno di un’unica transazione annullata a fine prova**. Verifica anche che preventivi, consulenze e richieste contatto inviate da un’allieva autenticata restino associati al suo account e non a nome/email contraffatti. Non usa il reset di `test/helpers.js`, non modifica dati reali e non invia email.
- `SALON_BROWSER_CHECK=1 node scripts/verify-salon.js` aggiunge le verifiche Chromium a 375, 430 e 1440 px; blocca le connessioni ai fornitori video e conserva le immagini di prova solo in `generated-artifacts/`, esclusa da Git e dalla pubblicazione.
- La migrazione `018` aggiunge soltanto le strutture per le conferme. Nelle pubblicazioni lo schema resta gestito da Publish: non aggiungere un secondo migratore all’avvio.
