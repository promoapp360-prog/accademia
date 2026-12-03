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
- Le query di riepilogo e catalogo sono in `src/services/student-area.js`.
- La presentazione usa `src/views/student-layout.js`, `src/views/student-dashboard.js` e `public/css/student-area.css`.
- Il catalogo utilizza il flusso di acquisto già presente, senza introdurre connettori di pagamento.
- Le copertine pubbliche e personali condividono `src/views/course-cover.js`.

## Area amministrativa

Il gestionale conserva `adminLayout` e i controlli `requireAdmin`. Il profilo amministrativo è `/admin/profilo`; la validazione dei dati è condivisa con il profilo allieva, ma accessi, impaginazione e destinazioni sono distinti.
