// Dati pubblici forniti dall'attività. Le informative restano modificabili nelle Impostazioni.
export const BUSINESS = {
  name: 'Mary Beuty Accademy di Mariangela Nevola',
  vat: '08203910727',
  address: 'Via Madonna della Croce 42, Barletta (BT)',
  email: 'marynevola1990@gmail.com',
};
export const COMPANY_INFO = `${BUSINESS.name} · P. IVA ${BUSINESS.vat} · Sede: ${BUSINESS.address}`;
export const LEGAL_NOTICE = 'Bozza informativa da sottoporre alla verifica di un professionista legale/privacy. Non costituisce consulenza legale.';
export const DIGITAL_CONSENTS = [
  'Chiedo espressamente che la fornitura dei contenuti digitali inizi prima della scadenza del termine di recesso.',
  'Riconosco che, con l’inizio della fornitura dei contenuti digitali, perderò il relativo diritto di recesso ai sensi dell’art. 59, comma 1, lettera o), del Codice del consumo. Restano salvi i diritti per difetti o mancata conformità e quelli relativi a eventuali servizi diversi dai contenuti digitali.',
];

export function legalDocuments(settings) {
  const email = settings.academy?.email || BUSINESS.email;
  const company = settings.academy?.company_info || COMPANY_INFO;
  return {
    privacy_html: `INFORMATIVA SUL TRATTAMENTO DEI DATI PERSONALI
Ai sensi degli articoli 13 e 14 del Regolamento (UE) 2016/679 (GDPR) e del D.lgs. 196/2003, come modificato.

1. Titolare e contatti
Il titolare del trattamento è ${company}. Per richieste sui dati personali, esercizio dei diritti e comunicazioni: ${email}. PromoApp realizza e mantiene il software: non è il venditore dei corsi né il destinatario dei pagamenti.

2. Dati trattati
Trattiamo nome, cognome, email, recapiti e informazioni che scegli di fornire nei moduli; dati dell’account, password conservate mediante hashing, iscrizioni e autorizzazioni; ordini, importi, conferme di incasso, rimborsi e richieste di recesso; progressi, lezioni aperte, completamenti e attestati; consensi e copie delle condizioni accettate. Nei sistemi tecnici possono essere trattati indirizzo IP, dati di connessione e informazioni necessarie alla sicurezza. Non inserire nei moduli dati sanitari o altre categorie particolari non richieste.

3. Finalità e basi giuridiche
Rispondere a richieste, prenotare consulenze, creare l’account, gestire ordini e accesso ai corsi: esecuzione del contratto o misure precontrattuali (art. 6.1.b GDPR).
Adempimenti fiscali, contabili e obblighi di legge: obbligo legale (art. 6.1.c).
Sicurezza, prevenzione degli abusi e difesa dei diritti: legittimo interesse del titolare, nel rispetto dei diritti dell’interessata (art. 6.1.f).
Newsletter, comunicazioni promozionali e strumenti non necessari: consenso facoltativo e revocabile (art. 6.1.a). La revoca non pregiudica i trattamenti precedenti e non impedisce di acquistare o usare l’account. Il consenso commerciale è distinto dall’accettazione delle condizioni.

4. Conferimento dei dati
I campi obbligatori sono necessari alla richiesta o al servizio indicato. Senza questi dati potremmo non poter gestire il servizio. Gli altri campi e il marketing sono facoltativi. Non adottiamo decisioni esclusivamente automatizzate con effetti giuridici ai sensi dell’art. 22 GDPR.

5. Destinatari e servizi tecnici
Possono accedere ai dati le persone autorizzate dall’attività e i fornitori incaricati per hosting, database, manutenzione e assistenza, nei limiti delle rispettive funzioni. La piattaforma è ospitata su Replit, con database PostgreSQL; PromoApp può fornire assistenza tecnica per conto del titolare. I rapporti di responsabile del trattamento vanno disciplinati ai sensi dell’art. 28 GDPR.
YouTube/Google e Vimeo: caricando volontariamente un video incorporato, il browser si collega al relativo fornitore, che riceve almeno informazioni di connessione e può trattare dati secondo le proprie condizioni. I lettori esterni non sono caricati prima della scelta. Informative: https://policies.google.com/privacy e https://vimeo.com/privacy.
Google e Meta: strumenti di analisi/pubblicità eventualmente configurati sono caricati soltanto dopo il consenso pertinente. Informative: https://policies.google.com/privacy e https://www.facebook.com/privacy/policy/.
Il pagamento in salone non trasmette dati della carta attraverso questo sito. Stripe e PayPal sono utilizzabili sul sito soltanto se effettivamente configurati e abilitati: in quel caso trattano i dati necessari al pagamento secondo https://stripe.com/it/privacy e https://www.paypal.com/it/legalhub/privacy-full. Il sito non conserva i numeri completi delle carte.
Le email automatiche vengono inviate soltanto se è configurato e abilitato un servizio di invio; il relativo fornitore e i rapporti contrattuali devono essere verificati prima dell’attivazione. Scrivendo direttamente all’indirizzo Gmail del titolare, il messaggio è trattato anche dal servizio di posta Google.

6. Trasferimenti e sicurezza
Alcuni fornitori possono trattare dati fuori dallo Spazio economico europeo. Il titolare deve verificare localizzazione, destinatari e garanzie effettivamente applicabili, quali decisioni di adeguatezza e/o clausole contrattuali standard ai sensi degli artt. 44 e seguenti GDPR. Puoi richiedere informazioni e copia delle garanzie al recapito indicato. Sono adottati controlli di accesso, connessioni protette e misure organizzative proporzionate; nessun sistema può garantire sicurezza assoluta.

7. Conservazione
I dati dell’account e didattici sono conservati per la gestione del rapporto e delle relative richieste. I documenti fiscali e contabili soggetti a obbligo sono conservati per i termini di legge, di norma dieci anni ove applicabile. I dati delle richieste sono conservati per il tempo necessario a gestirle; quelli promozionali fino alla revoca, salvo la prova dei consensi e le esigenze di difesa. Log e dati tecnici sono conservati per esigenze proporzionate di sicurezza. Il titolare deve definire e applicare tempi di cancellazione specifici per ciascuna categoria: questa informativa non attiva cancellazioni automatiche.

8. Diritti
Puoi chiedere accesso, rettifica, cancellazione nei casi previsti, limitazione, opposizione e portabilità quando applicabile (artt. 15–22 GDPR), oltre a revocare il consenso, scrivendo a ${email}. Il titolare risponde nei termini dell’art. 12 GDPR. Puoi proporre reclamo al Garante per la protezione dei dati personali: https://www.garanteprivacy.it. Non è richiesta la rinuncia ai diritti per usare il servizio.

9. Minori e aggiornamenti
Il sito non richiede intenzionalmente dati di minori per finalità promozionali. Per iscrizioni di minori o dati inseriti senza i necessari presupposti, contatta il titolare: saranno valutate le condizioni applicabili, senza presumere il consenso del genitore.
La versione corrente è disponibile in questa pagina; le modifiche rilevanti sono comunicate con modalità adeguate. Le copie contrattuali già rilasciate restano conservabili dall’allieva.`,
    terms_html: `CONDIZIONI DI VENDITA E FRUIZIONE DEI CORSI

1. Venditore e assistenza
${company}. Email per assistenza, reclami e recesso: ${email}. Il marchio del sito è Mary Beauty Expert Academy. PromoApp è il fornitore del software, non il venditore.

2. Oggetto e informazioni prima dell’acquisto
Il sito presenta percorsi formativi di estetica. Contenuti, programma, requisiti, modalità, durata dell’accesso, materiali e tipo di attestato sono quelli indicati nella scheda del percorso e nel riepilogo dell’ordine. L’acquisto di un corso digitale consente l’accesso personale alle lezioni riservate. Eventuali lezioni in presenza, consulenze o servizi individuali seguono le specifiche condizioni comunicate prima dell’ordine: non sono equiparati automaticamente ai contenuti digitali.
L’attestato documenta la formazione svolta e non sostituisce abilitazioni professionali o titoli riconosciuti richiesti dalla legge. Non sono garantiti risultati economici o professionali.

3. Prezzi, ordine e account
I prezzi restano riservati fino alla procedura prevista sul sito. Prima della conferma sono mostrati il totale in euro e gli eventuali sconti o crediti applicabili, comprensivi delle imposte se dovute. Non sono previsti rinnovi automatici dei corsi acquistati una tantum. L’invio dell’ordine comporta l’obbligo di pagare l’importo indicato; la scelta del pagamento in salone non equivale a un pagamento già ricevuto.
L’allieva deve fornire dati corretti e custodire le credenziali, senza condividerle o redistribuire video e materiali. Per informazioni contrattuali inesatte o mancanti, contatta l’attività prima di confermare.

4. Pagamento in salone e altri metodi
Puoi scegliere il pagamento in salone presso ${BUSINESS.address}. Le modalità concrete di incasso sono concordate con l’attività. L’ordine resta in attesa e non abilita i contenuti finché un’amministratrice non conferma l’incasso del saldo. Dopo la conferma, il corso compare tra quelli accessibili nell’area allieve. Un eventuale acconto non equivale al saldo.
Gli altri metodi sono utilizzabili soltanto se disponibili nella pagina di pagamento e correttamente configurati. L’eventuale presenza di loghi nel sito non assicura che ogni circuito o pagamento rateale sia attivo. Una simulazione, disponibile soltanto negli ambienti di prova, non è un incasso reale. I documenti fiscali sono gestiti dall’attività secondo legge: il riepilogo del sito non è una fattura.

5. Fruizione e requisiti tecnici
Servono una connessione Internet e un browser aggiornato compatibile con i video incorporati. Non è previsto l’avvio automatico dei video. I fornitori video sono indicati nell’informativa privacy; puoi autorizzarne il caricamento separatamente dal marketing. Per problemi tecnici o incompatibilità contatta ${email}. L’accesso dura quanto indicato per il corso e decorre dall’attivazione, salvo diverse condizioni comunicate prima dell’ordine.

6. Diritto di recesso del consumatore
Per i contratti a distanza il consumatore dispone normalmente di 14 giorni dalla conclusione del contratto per comunicare il recesso senza motivazione, ai sensi degli artt. 52 e seguenti del D.lgs. 206/2005, salvo eccezioni di legge. Se le informazioni obbligatorie mancano, si applicano le estensioni previste dalla legge. Pagare in salone un ordine concluso a distanza non elimina, da solo, tali diritti.
Puoi usare la funzione “Recedi dal contratto” nel sito oppure inviare una dichiarazione esplicita a ${email}, indicando nome, corso, ordine se disponibile e recapito per la conferma. Non è obbligatorio usare un modello particolare. Il sito registra data, ora e contenuto della comunicazione e mette a disposizione una copia scaricabile; l’eventuale email automatica richiede un servizio di invio attivo. Se l’email non arriva, conserva la copia e contatta l’attività.
L’attività valuta la richiesta e, quando il recesso è dovuto, rimborsa nei termini e con le modalità dell’art. 56 del Codice del consumo, senza costi aggiuntivi non consentiti. Non è previsto un rimborso automatico da parte del software.

7. Avvio anticipato dei contenuti digitali
Per i contenuti digitali forniti su supporto non materiale, l’eccezione al recesso dell’art. 59, comma 1, lettera o), del Codice del consumo richiede tutte le condizioni di legge: previo consenso espresso a iniziare la fornitura nel periodo di recesso, riconoscimento della conseguente perdita del diritto e conferma del contratto e del consenso su supporto durevole ai sensi dell’art. 51, comma 7 (o art. 50, comma 2, ove pertinente).
Prima dell’accesso anticipato ai contenuti a pagamento il sito richiede due dichiarazioni non preselezionate e fornisce una conferma scaricabile. Solo dopo tale passaggio l’allieva può avviare la fornitura. L’apertura della home, della scheda pubblica o del semplice indice del corso non costituisce rinuncia. L’avvio è registrato con data e ora; anche l’accesso a materiali didattici riservati può costituire avvio della fornitura digitale.
Se non vuoi iniziare prima, puoi attendere la scadenza del termine ordinario indicato nell’area personale oppure contattare l’attività per esercitare il recesso, se ancora spettante. Nessuna spunta implica rinuncia a diritti inderogabili.
Questa eccezione riguarda esclusivamente la componente digitale: non elimina automaticamente il recesso per prestazioni in presenza, consulenze o altri servizi. Restano applicabili le specifiche norme sui servizi, inclusa, dove pertinente, la completa esecuzione richiesta dall’art. 59, comma 1, lettera a).

8. Garanzie, difetti e reclami
La perdita del recesso non esclude i rimedi per mancata fornitura o difetto di conformità dei contenuti e servizi digitali previsti dagli artt. 135-octies e seguenti del Codice del consumo, né gli altri diritti inderogabili. Per un problema scrivi a ${email}, indicando ordine e descrizione. Il solo uso del corso non comporta una clausola generale “nessun rimborso”.

9. Proprietà intellettuale e sospensioni
Video, dispense e marchi restano dei rispettivi titolari. È consentito l’uso personale per lo studio; sono vietati diffusione non autorizzata, rivendita degli accessi e abusi della piattaforma. Eventuali limitazioni per abusi devono essere proporzionate e non pregiudicano i diritti inderogabili né le richieste di assistenza o rimborso previste dalla legge.

10. Legge applicabile e controversie
Si applica la legge italiana, fatto salvo il livello di tutela inderogabile spettante al consumatore. Per le controversie con consumatori è competente il giudice del luogo di residenza o domicilio del consumatore, ove previsto. È sempre possibile inviare un reclamo al venditore; eventuali procedure ADR sono valutate secondo le norme applicabili. Non sono previste limitazioni di responsabilità contrarie alla legge.

Riferimenti: D.lgs. 206/2005, artt. 49, 51–59, 54-bis e 135-octies e seguenti; Regolamento (UE) 2016/679. La corretta applicazione delle clausole e delle conferme deve essere verificata da un professionista.`,
    cookie_html: `INFORMATIVA SUI COOKIE E SUI CONTENUTI ESTERNI

1. Titolare
${company}. Contatto: ${email}. Questa informativa integra quella sulla privacy, secondo il GDPR, l’art. 122 del D.lgs. 196/2003 e le Linee guida del Garante del 10 giugno 2021.

2. Cookie necessari
Il sito usa cookie propri per sessione, sicurezza CSRF, messaggi temporanei, riconoscimento dello sblocco dei prezzi e preferenze. Non richiedono il consenso quando strettamente necessari al servizio richiesto. Non vanno confusi con cookie pubblicitari.
mb_session: sessione autenticata, fino a 14 giorni; mb_csrf: protezione dei moduli, fino a 30 giorni; mb_flash: messaggi temporanei, fino a 60 secondi e rimossi dopo la lettura. mb_unlock riconosce per il periodo configurato dall’attività (30 giorni come impostazione iniziale) l’accesso al prezzo richiesto. mb_cart conserva per 30 giorni il carrello dell’area allieve. mb_onetime è un’autorizzazione tecnica limitata a una specifica pagina amministrativa e dura fino a 5 minuti.
mb_consent, mb_stats, mb_google, mb_meta e mb_media ricordano le preferenze per 186 giorni; il browser può cancellarli prima. Le scelte possono essere revocate o modificate in qualsiasi momento dal piè di pagina.

3. Statistiche, analisi e pubblicità facoltative
Le statistiche interne delle pagine promozionali, inclusi visualizzazioni e clic, vengono registrate solo dopo la scelta della relativa casella. mb_lv ricorda per 24 ore le pagine promozionali già visitate, così da conteggiare le visite uniche. Senza consenso queste statistiche non vengono aggiornate.
Google Tag, che in base all’ID configurato può svolgere funzioni di Analytics oppure di misurazione Google Ads, viene caricato solo dopo la scelta “Google Tag”. Meta Pixel viene caricato solo dopo la scelta “Meta Pixel”. La configurazione effettiva è visibile nelle preferenze; gli strumenti non configurati non vengono caricati. mb_ev è un identificatore temporaneo di conversione, conservato fino a 120 secondi e creato solo quando è stato dato il consenso a Google o Meta. I fornitori possono impostare propri identificatori e ricevere informazioni sulla navigazione e sulle conversioni autorizzate. Per nomi e durate dei cookie di terze parti consulta https://policies.google.com/technologies/cookies e https://www.facebook.com/privacy/policies/cookies/. Le impostazioni effettive e gli eventuali trasferimenti devono essere verificati prima di attivare questi servizi.

4. Video esterni
YouTube (lettore youtube-nocookie.com) e Vimeo possono ricevere indirizzo IP, dati del browser e dell’interazione una volta caricati i lettori. La modalità avanzata di privacy di YouTube non equivale all’assenza di ogni trattamento di dati.
Per impostazione iniziale il sito mostra un riquadro senza collegarsi al fornitore video. Puoi scegliere di caricare solo il singolo video oppure ricordare il consenso ai contenuti esterni nelle preferenze. Questa scelta è distinta dal marketing. I video non partono automaticamente. Informative: https://policies.google.com/privacy e https://vimeo.com/privacy.

5. Scelta e revoca
Alla prima visita puoi accettare tutti gli strumenti facoltativi, rifiutarli o personalizzare la scelta. Il pulsante di chiusura del banner rifiuta gli strumenti facoltativi e lascia attivi solo quelli necessari. Nessuna casella facoltativa è preselezionata. Nelle preferenze puoi scegliere separatamente statistiche interne, Google Tag, Meta Pixel e memorizzazione del consenso ai video. La scelta viene ricordata per 186 giorni; puoi modificarla o revocarla in ogni momento dal collegamento “Preferenze sui cookie” nel piè di pagina. Per rimuovere cookie già impostati da terzi usa anche i comandi del browser e i siti dei fornitori.
Puoi anche caricare un singolo video senza memorizzare il consenso generale: la scelta vale solo per quel lettore e quella pagina e non attiva Google Analytics o Meta Pixel. I video non partono automaticamente.

6. Gestione tramite browser
Puoi visualizzare o eliminare cookie e dati dei siti nelle impostazioni di Chrome, Safari, Firefox o Edge. Bloccare i cookie necessari può impedire autenticazione e invio dei moduli. L’informativa deve essere aggiornata e verificata dal titolare quando cambiano strumenti o configurazioni.`,
  };
}
