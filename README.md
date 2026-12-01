# Mary Beauty Expert Academy

Piattaforma italiana, mobile-first, per la formazione online di estetiste: sito pubblico con catalogo, **prezzi riservati sbloccati solo dopo l'invio dei dati**, area allieve con corsi/progressi/attestati, gestionale con CRM, call, vendite, corsi e generatore di landing page.

> Prima versione funzionante (v0.1). Contenuti, prezzi, testi legali e diverse regole commerciali sono ancora da fornire da Mariangela: restano **segnaposto o impostazioni modificabili** dal gestionale (vedi “Decisioni aperte”).

---

## Stack e motivazione

| Parte | Scelta |
|---|---|
| Runtime | **Node.js 22** (modulo `nodejs-22` di Replit) |
| Dipendenze npm | **nessuna**: solo moduli integrati di Node (`http`, `crypto`, `tls`, `node:test`) |
| Database | **PostgreSQL 16** tramite `DATABASE_URL` (database integrato di Replit) |
| Pagine | HTML generato dal server, CSS proprio, font Jost (testi) e Cormorant Garamond (titoli) serviti in locale |
| Password | `scrypt` di `node:crypto` (sale casuale per utente, confronto a tempo costante) |
| Test | `node:test` contro un PostgreSQL reale |

Perché così: un solo processo, nessun build, nessun bundle JavaScript (i prezzi non possono finire nel codice del browser), un lockfile banale e riproducibile, nessun servizio esterno a pagamento. Il client PostgreSQL è un modulo interno (`src/db/pg.js`, protocollo v3 con SCRAM-SHA-256 e TLS) testato contro PostgreSQL 16; se in futuro si preferisce il driver `pg`, basta reimplementare `createPool()` con la stessa interfaccia (`query`, `tx`, `end`).

File caricati (copertine, gallerie, dispense PDF) sono salvati **nel database** (persistenti, niente filesystem effimero), con limite configurabile (`MAX_UPLOAD_MB`, default 8 MB). I **video** si collegano con link YouTube (non in elenco) o Vimeo: dove archiviarli è una decisione aperta.

---

## Avvio su Replit

1. **Repository**: il progetto usa `promoapp360-prog/accademia`, branch `main`. Per aggiornare un'app già importata: tab *Git* → *Pull*.
2. **Database**: usa il PostgreSQL 16 di sviluppo già associato al progetto. Replit fornisce `DATABASE_URL`.
3. **Secrets** (schermata *Secrets*, icona lucchetto): aggiungi
   - `ADMIN_PASSWORD` – password admin di almeno 10 caratteri (la sceglie il proprietario; non va scritta in nessun file)
4. Premi **Run** (esegue `npm start`). All'avvio l'app applica le migrazioni, inserisce i dati iniziali e crea l'amministratore dai Secrets. Nel log compare `In ascolto sulla porta 5000`.
5. Apri l'anteprima: `/` per la piattaforma online, `/accedi` per le allieve e `/admin` per il gestionale; l'accesso amministrativo chiede solo `ADMIN_PASSWORD`.

Nessuna installazione è necessaria (`npm install` non scarica nulla). Il file `.replit` contiene solo moduli Node 22 + PostgreSQL 16, comando Run e porta.

**Pubblicazione (deploy)**: non è stata fatta e non va fatta senza approvazione del cliente, perché ha un costo. Quando approvata: *Publish* da Replit, poi impostare il Secret `PUBLIC_BASE_URL` (es. `https://academy.dominio.it`). In produzione `NODE_ENV=production` attiva i cookie `Secure`.

### Verifiche consigliate dopo il primo avvio
- `/corsi/corso-base-laminazione-ciglia` → nessun prezzo visibile.
- In admin → *Corsi* → imposta un prezzo di listino → torna al sito, “Scopri il prezzo”, compila il modulo → il prezzo compare; la scheda è in *Contatti CRM*.
- In admin → *Call*: aggiungi fasce orarie e attiva la prenotazione → `/call`.

## Avvio in locale

```bash
cp .env.example .env          # compila DATABASE_URL e ADMIN_PASSWORD
set -a; . ./.env; set +a      # carica le variabili nella shell
npm run migrate               # facoltativo: lo fa anche npm start
npm start                     # oppure: npm run dev (riavvio automatico)
```

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm start` | migrazioni + dati iniziali + admin dai Secrets + server |
| `npm run migrate` | applica solo le migrazioni (`migrations/NNN_*.sql`, tracciate in `schema_migrations`) |
| `npm run admin:init` | crea l'admin dal Secret `ADMIN_PASSWORD` se non esiste |
| `npm run admin:init -- --reset` | reimposta la password admin dal Secret `ADMIN_PASSWORD` (chiude le sessioni attive) |
| `npm test` | test automatici (richiede `TEST_DATABASE_URL`, **database dedicato che viene svuotato**) |
| `npm run check` | controllo sintattico di tutti i file |

Su Replit, per i test crea un secondo database (o un database separato in locale) e mettilo in `TEST_DATABASE_URL`: **mai** puntarlo al database con dati reali.

## Secrets / variabili d'ambiente (solo nomi)

| Nome | Obbligatorio | Note |
|---|---|---|
| `DATABASE_URL` | sì | creato da Replit con il database |
| `ADMIN_PASSWORD` | sì per il gestionale | password di almeno 10 caratteri; senza, l'app parte ma **nessun admin viene creato** (fallimento sicuro) |
| `TEST_DATABASE_URL` | solo test | database usa-e-getta |
| `PUBLIC_BASE_URL` | consigliato in produzione | usato nei link di attivazione e delle landing |
| `NODE_ENV`, `PORT`, `COOKIE_SECURE`, `MAX_UPLOAD_MB`, `TRUST_PROXY` | no | default sensati |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_FROM_NAME` | no | email di servizio (STARTTLS sulla 587, TLS con `SMTP_SECURE=1` sulla 465) |
| `EMAIL_SENDING_ENABLED` | no | **`1` = approvazione all'invio reale**. Senza, nessuna email parte anche con i dati SMTP presenti |
| `PAYMENTS_ENABLED` | no | **`1` = approvazione ai pagamenti online** con le chiavi sotto |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | no | Stripe Checkout; chiave `sk_test_` = modalità test |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV` | no | PayPal; `PAYPAL_ENV=sandbox` (default, prova) o `live` |
| `PAYMENTS_SIMULATION` | no | `1` = simulatore di pagamento per le prove; **ignorato in produzione** |

Regole: inserire solo credenziali degli account **del cliente dedicati a questo progetto**, solo nella schermata Secrets, mai in file del repository. `.env` è escluso da git; `.env.example` contiene solo nomi.

---

## Flussi principali

**Prezzi riservati**
1. La visitatrice vede corso o landing **senza prezzo** (anche metadati, anteprime social, robots e statici ne sono privi: le query pubbliche non leggono mai le colonne dei prezzi).
2. “Scopri il prezzo” → modulo: nome, cognome, email, cellulare obbligatori; città, esperienza, attività, messaggio configurabili (non mostrati / facoltativi / obbligatori). Presa visione privacy obbligatoria e **separata** dal consenso promozionale facoltativo.
3. In un'unica transazione: contatto CRM (con corso, pagina e campagna `utm_campaign`), evento “richiesta prezzo”, sblocco. Se un passaggio fallisce, nessuno sblocco e prezzo nascosto.
4. Il browser riceve un cookie tecnico casuale; il server ne conserva solo l'hash e verifica lo sblocco a **ogni** richiesta (URL diretti compresi).
5. Dopo lo sblocco: prezzo/offerta e azioni secondo la modalità del corso (richiesta iscrizione, call gratuita, WhatsApp).

Regole impostabili in *Impostazioni*: sblocco per **un corso** (default) o **tutti**; durata (default **30 giorni**, 0 = senza scadenza); riconoscimento dei contatti già presenti per email/telefono (default attivo: unisce la scheda CRM, ma il modulo va comunque inviato).

**Area allieve**: registrazione libera (disattivabile) o su invito dal gestionale con link di attivazione monouso; vede solo corsi acquistati/assegnati (il *Percorso completo* abilita i tre corsi inclusi); stati da iniziare / in corso / completato, percentuale, ripresa dall'ultima lezione, materiali scaricabili protetti lato server, storico acquisti, attestati PDF. Scadenza accesso per corso, proroghe, revoche; sospendere le vendite non tocca gli accessi.

**Gestionale** (`/admin`): dashboard con promemoria di ciò che manca; CRM con ricerca, filtri, export CSV, duplicati e unione, note, stati modificabili, prezzo concordato, prossimo ricontatto, inserimento manuale (WhatsApp/telefono/social), creazione account allieva; call (disponibilità settimanali, durata, pause, giorni chiusi, preavviso, conferma manuale/automatica, telefono/video, riprogrammazione, note ed esito; **doppie prenotazioni impedite dal database**); vendite (listino, concordato, sconto, incassi e rimborsi registrati, residuo, metodo, link di pagamento individuale, export; **l'accesso si attiva solo a ordine pagato**); codici sconto (percentuale o importo fisso, per corso o generali, date di validità, limite di utilizzi, applicati agli ordini); statistiche per periodo (contatti, richieste prezzo per corso/landing/campagna, call, ordini, incassi, conversione); corsi (scheda completa, prezzi riservati, modalità di vendita, durata accesso, attestato, bozza/pubblicato/archiviato, vendite sospese, duplicazione, ordinamento, categorie, moduli e lezioni ordinabili con video, testo e materiali; opzione lezioni in ordine progressivo); allieve e attestati; recensioni (visibili solo se autorizzate e pubblicate); landing; impostazioni (contatti, social, WhatsApp, banner, testi legali, regole sblocco, campi modulo, tracciamento); registro email non inviate; firma facoltativa (JPEG) sugli attestati e anteprima PDF degli attestati.

**Landing**: tre modelli (Elegante, Essenziale, In evidenza), bozza, anteprima, modifica, duplicazione, pubblicazione/disattivazione, link `/l/<slug>`; sezioni vuote nascoste; prezzo promozionale riservato e soggetto alle stesse regole; visite e richieste per landing. Pixel Meta / Google caricati **solo se configurati e dopo consenso** al banner cookie.

## Sicurezza in sintesi
Password con scrypt; sessioni su database (cookie HttpOnly, SameSite=Lax, Secure in produzione) ruotate al login; CSRF con token per ogni modulo + controllo Origin; rate limiting su login, registrazione, moduli; ruoli admin/allieva verificati su ogni rotta; CSP restrittiva con nonce, nessuno script inline di terze parti senza consenso; upload verificati sul contenuto reale; CSV protetti da formula injection; nessun segreto nel codice o nei log. Non è possibile impedire le registrazioni dello schermo: i materiali sono protetti da accessi non autorizzati, non da copie fatte da chi è autorizzato.

---

## Cosa funziona e cosa resta da configurare

**Funziona end-to-end (coperto dai test):** avvio e migrazioni, admin dai Secrets, autenticazione e ruoli, catalogo e schede, prezzi riservati con sblocco verificato dal server, landing, CRM, prenotazione call senza doppioni, ordini e attivazione accessi a pagamento confermato, area allieve, progressi, attestati PDF, gestione corsi/lezioni/upload, impostazioni.

**Email di servizio (implementate, spente di default):** conferma indirizzo alla registrazione, recupero password autonomo, conferma/aggiornamento call, link di attivazione per le allieve invitate o importate, attestato disponibile, avviso a Mariangela (all'email pubblica dell'Academy) per nuove richieste prezzo, call e informazioni. Per attivarle: inserire nei Secrets i dati SMTP dell'account email **del cliente** e `EMAIL_SENDING_ENABLED=1`. Finché sono spente i messaggi restano solo nel registro *Gestionale → Email* e il recupero password passa dal link generato dall'admin. I link personali non vengono mai salvati nel registro. L'SMTP rifiuta server senza cifratura o con certificati non validi.

**Acquisto online (implementato, spento di default):** per i corsi in modalità “Acquisto online”, dopo lo sblocco del prezzo compare “Acquista ora”. L'allieva accede (o si registra), può inserire un codice sconto, accetta i termini e paga con Stripe, PayPal o il simulatore. L'importo è sempre calcolato dal server; la conferma è verificata interrogando Stripe/PayPal (e con il webhook firmato di Stripe), registrata una sola volta e **attiva automaticamente il corso**, con email di conferma e avviso a Mariangela. Per le offerte individuali, dall'ordine nel gestionale si genera un **link di pagamento sul sito** (`/paga/...`). Rimborsi: si eseguono dal pannello Stripe/PayPal e si registrano nell'ordine.

Come provarlo:
1. **Simulatore** (nessun account): `PAYMENTS_SIMULATION=1`, poi imposta un corso su “Acquisto online” con un prezzo. Gli ordini simulati sono marcati “SIMULATO” e non contano negli incassi. Non funziona con `NODE_ENV=production`.
2. **Stripe in modalità test**: `STRIPE_SECRET_KEY=sk_test_...` + `PAYMENTS_ENABLED=1`; carta di prova 4242 4242 4242 4242, qualsiasi scadenza futura e CVC. Webhook (consigliato): in Stripe → Developers → Webhooks, URL `https://<dominio>/pagamenti/webhook/stripe`, evento `checkout.session.completed`, poi copia il segreto in `STRIPE_WEBHOOK_SECRET`.
3. **PayPal sandbox**: credenziali dell'app sandbox + `PAYPAL_ENV=sandbox` + `PAYMENTS_ENABLED=1`; paga con un account “personal” sandbox.
4. **Pagamenti reali**: solo con le chiavi live dell'account del cliente (`sk_live_...`, `PAYPAL_ENV=live`), dopo approvazione.

**Completamento dei requisiti del documento operativo:** pagina *Formazione* nel menu (percorsi e corsi singoli, testo introduttivo modificabile); catalogo raggruppato per categorie; risultati prima/dopo dei corsi in evidenza in homepage; link *Admin* nel piè di pagina; call con **promemoria email** (ore prima configurabili, controllo ogni 10 minuti dentro il server, nessun servizio esterno) e **annullamento online** con link personale entro un preavviso configurabile; area allieve con pagina *Materiali didattici* e immagini mostrate nelle lezioni; filtri allieve per pagamenti da saldare e attività; modello dell'attestato modificabile (con avvertenza fissa “non costituisce certificazione ufficiale”) e anteprima PDF; preferenze degli avvisi email a Mariangela; landing con **modulo dati nella pagina**, conteggio dei clic sui pulsanti, vendite attribuite e eventi Meta/Google *Lead* e *Purchase* inviati **solo con consenso cookie**.

**Prenota una call (punto principale di acquisizione contatti):** pagina in tre passaggi senza dipendenze esterne: calendario del mese con i giorni disponibili → orari del giorno → dati e conferma, con riepilogo sempre visibile, scelta telefono/videochiamata, corso di interesse preselezionato dalla pagina di provenienza, campagna registrata nel CRM; pagina di conferma con file .ics per il calendario e link di annullamento (se consentito); se il calendario è chiuso o al completo compare il modulo “Ti richiamiamo noi” (contatto salvato come “Da ricontattare”). Nel gestionale **Calendario call**: apertura/chiusura delle prenotazioni con un clic, orari settimanali, **orari straordinari** per singole date, **chiusura e riapertura di singoli orari o intere giornate** (le call già prenotate restano), conferma e annullamento rapidi con email alla persona.

**Gestionale e landing (revisione pag. 6–7):** azioni rapide sui corsi (pubblica/bozza, sospendi/riapri vendite), categorie rinominabili e riordinabili, recensioni gestibili dalla scheda corso; copertina della homepage sostituibile dal gestionale; allieve con modifica anagrafica, note interne, ricerca e filtro per note; ordini modificabili, filtri per stato/corso/metodo/periodo/cliente con totali ed export coerente; **bonifico** come metodo di pagamento sul sito (istruzioni con IBAN, attivazione del corso quando l'incasso viene registrato); attivazione/disattivazione dei metodi di pagamento dal gestionale; **calendario settimanale** delle call e **call fissate da Mariangela** dalla scheda contatto (senza sovrapposizioni); “esci da tutti i dispositivi”; dashboard con ultime richieste e ultimi contatti. Landing: **sezioni personalizzate** (fino a 10, con titolo, testo, immagine, video e pulsante verso la pagina o il prezzo di un corso scelto, la call, WhatsApp, il catalogo, il modulo o un link https), **più video**, **corsi in vetrina** scelti, destinazione del pulsante principale, testi dei pulsanti, scadenza dell'offerta visibile (solo data), landing senza corso con modulo “Richiedi informazioni” (es. centro benessere), **link per campagne** per canale con risultati per campagna, visitatrici uniche, pulsante “Copia link”. Tutte le destinazioni dei pulsanti sono risolte dal server (nessun reindirizzamento libero) e i prezzi restano sempre bloccati.

**Altre funzioni aggiunte:** importazione allieve da CSV con anteprima obbligatoria (per riconoscere gli acquisti Stan Store, origine “migrazione”, senza duplicati); foto della docente, video introduttivo e galleria per homepage e pagina Academy; sitemap (`/sitemap.xml`), URL canonici e anteprima social con la copertina del corso (con `PUBLIC_BASE_URL` impostato).

**Non implementato (punti di integrazione, nessuna simulazione):**
- Uso dei codici sconto da parte delle allieve sul sito (oggi li applica l'Academy agli ordini; servirà con il pagamento online).
- Migrazione da **Stan Store**: non effettuata; nessun dato di clienti toccato. Gli accessi possono essere inseriti manualmente (origine “migrazione” prevista nel database) dopo verifica.
- Landing per il centro benessere (non inclusa, da confermare).

## Regala un corso / Gift card

Pagina pubblica **`/regala`** (nel menu “Regala”, nel piè di pagina e con il link “Regala questo corso” nelle schede dei corsi regalabili):

1. **Cosa regalare**: uno dei corsi pubblicati con vendite aperte e prezzo definito, oppure una **gift card** con importi proposti o importo libero (limiti in *Gestionale → Regali*).
2. **Dati di chi regala** (nome, cognome, email, cellulare: la scheda entra nel CRM con l'evento “regalo”).
3. **Dati della destinataria**: nome, cognome facoltativo, **email obbligatoria e ripetuta**, messaggio personale (max 400 caratteri), **data di consegna** facoltativa (fino a un anno).
4. **Riepilogo** `/regalo/<token>`: il prezzo compare solo qui, dopo l'invio dei dati (stessa regola dei prezzi riservati); anteprima dell'email che riceverà; “Modifica i dati”.
5. **Pagamento** con gli stessi metodi del sito (Stripe, PayPal, bonifico, simulatore). Il regalo si attiva solo con pagamento verificato dal server (anche via webhook Stripe) o, per il bonifico, quando l'Academy registra l'incasso in *Gestionale → Regali*.

Dopo il pagamento: email grafica alla destinataria con il **codice** (`MB-XXXX-XXXX`), conferma a chi regala, avviso a Mariangela. Con una data futura la consegna parte in automatico quel giorno (controllo ogni 10 minuti nel server, solo con email attive).

**Riscatto** `/riscatta`: la destinataria inserisce il codice (o apre il link dell'email). Corso in regalo → accede o si registra e il corso si attiva sul suo account (accesso con origine “regalo”). Gift card → al checkout di qualsiasi corso compare il campo “Gift card”: l'importo viene scalato, l'eventuale residuo resta sulla card, se copre tutto il corso si attiva subito; funziona anche sui link di pagamento `/paga/...`.

**Gestionale → Regali**: elenco con filtri e totali, codice, stato, credito residuo, utilizzi, “Registra pagamento ricevuto (bonifico)”, reinvio dell'email, correzione dell'email della destinataria, annullamento; impostazioni (sezione attiva, importi, minimo/massimo, validità del codice, default 365 giorni). I codici non vengono mai salvati nel registro email.

## Email di servizio (grafica)

Tutte le email automatiche hanno una versione HTML coordinata con il sito (intestazione nera con logo incorporato, titoli serif, dettagli su fondo cipria, pulsanti) più la versione solo testo: registrazione (benvenuto + conferma email), recupero password, invito allieva, consulenza richiesta/confermata/promemoria/annullata, acquisto confermato, **istruzioni per il bonifico** (nuova), attestato disponibile, recesso, regalo (destinataria, chi regala, regalo riscattato), avvisi a Mariangela. Anteprima con dati di esempio in *Gestionale → Email → Anteprima dei modelli email*.

## Decisioni aperte per Mariangela
Validità dei codici regalo e testo sulle gift card nelle condizioni di vendita; prezzi, programmi, durata e materiali dei quattro percorsi (in particolare le **cinque tecniche** del corso avanzato); campi obbligatori del modulo; sblocco per corso o per tutti e sua durata; acquisto diretto o contatto per ciascun corso; durata, giorni e fasce delle call, telefono o video, conferma automatica/manuale, regole di cancellazione e promemoria; durata degli accessi; rilascio attestati (automatico/manuale) e firma; lezioni libere o progressive; dove archiviare i video; eventuali corsi in presenza; biografia, foto, recensioni e prima/dopo autorizzate; testi privacy, termini e cookie approvati; dati aziendali; dominio; account Stripe/PayPal ed email di servizio; elenco allieve Stan Store da riconoscere.

Dati di esempio: il catalogo iniziale contiene solo titoli e sottotitoli confermati nel documento operativo. Nessun utente, recensione, prezzo o testo legale inventato.

## Struttura
```
src/server.js            avvio
src/http/                micro-framework (router, cookie, form, sicurezza)
src/db/                  client PostgreSQL, migrazioni, dati iniziali
src/services/            auth, contatti/prezzi, accessi, call, PDF, impostazioni
src/routes/              sito pubblico, account, area allieve, gestionale (admin/)
src/views/               template HTML con escaping automatico
migrations/              SQL versionato
public/                  CSS, font Jost e Cormorant Garamond, logo, piccolo JS del gestionale
assets/                  logo originale fornito
test/                    test automatici
```

## Piè di pagina (footer) e SEO

Il footer del sito pubblico è costruito in automatico, senza interventi manuali:

- **Fascia invito**: l'immagine del calendario con il pulsante "Prenota una call gratuita".
- **Contattaci**: logo e icone rotonde per telefono, WhatsApp, email e call. I recapiti si prendono da Impostazioni → Academy.
- **Newsletter**: email più consenso promozionale obbligatorio. Il contatto finisce nel CRM con la fonte "newsletter".
- **Riquadri**:
  - Call gratuita;
  - Come funziona;
  - Social (Instagram, Facebook, TikTok, WhatsApp, solo se compilati);
  - Metodi di pagamento: compaiono solo quelli realmente attivi, cioè carta, PayPal e bonifico.
- **Colonne di link ai corsi pubblicati**, raggruppati per categoria (massimo 4 gruppi), più i link dell'Academy. Servono ai collegamenti interni per Google e si aggiornano da soli entro un minuto da ogni modifica ai corsi.
- **Barra legale nera**:
  - © anno, nome e dati aziendali (`company_info`);
  - Privacy, Cookie, Condizioni di vendita, "Preferenze cookie" (se il tracciamento è configurato) e Admin;
  - pulsante **Recedi dal contratto**.
- Nell'area allieve e nel gestionale compare solo la barra legale.

**Recesso online** (`/recesso`):
- il modulo registra la richiesta nella scheda CRM con data e ora, invia una conferma di ricezione (se l'email è attiva) e avvisa l'amministrazione;
- si attiva o disattiva da Impostazioni → Testi legali;
- termini e condizioni del recesso vanno verificati con il consulente.

**Dati strutturati (schema.org)**: con `PUBLIC_BASE_URL` impostato, ogni pagina include l'organizzazione (EducationalOrganization) e ogni pagina corso il relativo `Course`. **Non contengono mai i prezzi**, che restano riservati.

## Landing: online/offline, condivisione e opzioni

- **Interruttore Online/Offline**: si trova nella lista delle landing e in cima a ogni landing. Il colore indica lo stato:
  - verde: online;
  - grigio: offline;
  - giallo: programmata o scaduta.
- **Date facoltative** "Online dal / fino al": fuori da queste date la pagina si spegne da sola, anche se l'interruttore è su Online.
- **Quando è offline**, chi apre il link vede una di queste cose, a scelta:
  - un messaggio personalizzabile con i pulsanti Corsi e Call (risposta 410, non indicizzata);
  - la pagina del corso collegato;
  - il catalogo;
  - la call;
  - la home.

  Una bozza non è mai raggiungibile.
- **Condividi il link**: link da copiare e pulsanti WhatsApp, Facebook, Telegram, Email e "Condividi…" da telefono. Ogni canale aggiunge `utm_campaign`, così il CRM registra da dove arriva la richiesta. Restano anche i link separati per campagna.
- **Anteprima social**: titolo, testo e immagine che compaiono su WhatsApp e sui social (meta og:). Se non vengono impostati, si usano titolo, sottotitolo e copertina.
- **Aspetto**:
  - colore principale: rosa, oro, cipria o fucsia;
  - apertura della pagina: centrata, copertina a destra, copertina a tutto schermo;
  - pagina senza menu del sito, con il footer ridotto alla sola barra legale;
  - pulsante fisso da telefono attivabile o no;
  - esclusione da Google.
- **Struttura della pagina**: per ogni sezione si sceglie se mostrarla e in che ordine.
