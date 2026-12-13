// Verifica HTTP/SQL isolata: crea soltanto oggetti NON COMMITTATI e li annulla a fine test.
// Non invia email, non contatta circuiti di pagamento, non modifica record reali.
// Esecuzione esplicita: node scripts/verify-salon.js
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createPool } from '../src/db/pg.js';
import { migrate } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { bootstrapAdmin } from '../src/services/auth.js';
import { invalidateSettings } from '../src/services/settings.js';
import { Client, createStudent, VALID_FORM } from '../test/helpers.js';
import { salonBrowser } from './verify-salon-browser.js';
import { snapshotHash } from '../src/services/course-contracts.js';

const db = createPool(loadConfig().databaseUrl);
class TestRollback extends Error {}
let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };
try {
  await db.tx(async (connection) => {
    const schema = 'test_salone_' + crypto.randomBytes(8).toString('hex');
    await connection.query(`CREATE SCHEMA "${schema}"`);
    await connection.query(`SET LOCAL search_path TO "${schema}"`);
    let savepoint = 0;
    const isolated = {
      query: (sql, params) => connection.query(sql, params),
      async tx(fn) {
        const name = 'nested_' + (++savepoint);
        await connection.query(`SAVEPOINT ${name}`);
        try { const result = await fn(isolated); await connection.query(`RELEASE SAVEPOINT ${name}`); return result; }
        catch (e) { await connection.query(`ROLLBACK TO SAVEPOINT ${name}`); throw e; }
      },
    };
    await migrate(isolated); await seed(isolated); invalidateSettings();
    const config = loadConfig({ NODE_ENV: 'test' });
    config.adminPassword = crypto.randomBytes(24).toString('hex');
    await bootstrapAdmin(isolated, config);
    const student = await createStudent(isolated, 'salone.test@example.test');
    const stranger = await createStudent(isolated, 'altra.test@example.test');
    const stripeStudent = await createStudent(isolated, 'stripe.test@example.test');
    const switchStudent = await createStudent(isolated, 'switch.test@example.test');
    const course = (await isolated.query('SELECT id, slug FROM courses WHERE NOT is_bundle ORDER BY id LIMIT 1')).rows[0];
    const cartCourse = (await isolated.query('SELECT id, slug FROM courses WHERE NOT is_bundle AND id <> $1 ORDER BY id LIMIT 1', [course.id])).rows[0];
    if (!cartCourse) throw new Error('Per verificare il carrello servono almeno due corsi standard nel catalogo di prova.');
    await isolated.query(`UPDATE courses SET sale_mode='online', sales_open=true, status='published',
      list_price_cents=10000,offer_price_cents=NULL,video_url='https://youtu.be/Abcdefgh123' WHERE id=$1`, [course.id]);
    await isolated.query(`UPDATE courses SET sale_mode='contact', sales_open=true, status='published',
      list_price_cents=14500,offer_price_cents=NULL WHERE id=$1`, [cartCourse.id]);
    const module = (await isolated.query('INSERT INTO modules(course_id,title) VALUES ($1,$2) RETURNING id', [course.id, 'Modulo di prova'])).rows[0];
    const lesson = (await isolated.query(`INSERT INTO lessons(module_id,title,body,video_url,published)
      VALUES ($1,'Lezione di prova','CONTENUTO RISERVATO DI TEST','https://youtu.be/Abcdefgh123',true) RETURNING id`, [module.id])).rows[0];
    const file = (await isolated.query("INSERT INTO files(name,mime,size,data) VALUES ('test.txt','text/plain',4,$1) RETURNING id", [Buffer.from('TEST')])).rows[0];
    await isolated.query('INSERT INTO lesson_files(lesson_id,file_id,title) VALUES ($1,$2,$3)', [lesson.id, file.id, 'Materiale test']);
    const server = http.createServer(createApp({ db: isolated, config, log: { error: (...args) => console.error(...args) } }));
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    let browser;
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const client = new Client(base); const other = new Client(base); const admin = new Client(base); const guest = new Client(base);
      if (process.env.SALON_BROWSER_CHECK === '1') browser = await salonBrowser(base);
      await isolated.query("UPDATE users SET phone = '3331234567' WHERE id = $1", [student.id]);
      await client.login(student.email, student.password);
      await other.login(stranger.email, stranger.password);
      await admin.loginAdmin(config.adminPassword);
      check((await guest.get('/area/carrello')).status === 303, 'Il carrello richiede un account allieva autenticato');
      const adminCart = await admin.get('/area/carrello');
      check(adminCart.status === 303 && adminCart.headers.get('location') === '/admin', 'Il carrello non è accessibile al ruolo admin');
      const learnerCatalog = await other.get('/area/esplora');
      check(learnerCatalog.status === 200 && learnerCatalog.text.includes('/area/carrello/aggiungi/'),
        'L’allieva può acquistare dal catalogo riservato');
      const publicCourse = await other.get(`/corsi/${cartCourse.slug}`);
      check(publicCourse.status === 200 && !publicCourse.text.includes('145,00'),
        'Il prezzo resta nascosto nella pagina pubblica');
      check((await other.post(`/area/carrello/aggiungi/${cartCourse.slug}`, {})).status === 303,
        'Corso su richiesta aggiunto al carrello senza consulenza');
      check((await other.post(`/area/carrello/aggiungi/${course.slug}`, {})).status === 303,
        'Secondo corso aggiunto al carrello');
      const cartPage = await other.get('/area/carrello');
      check(cartPage.status === 200 && cartPage.text.includes('Pagamento presso il centro')
        && cartPage.text.includes('name="terms"') && cartPage.text.includes('145,00')
        && cartPage.text.includes('100,00'), 'Carrello riepiloga i corsi e richiede le condizioni');
      if (browser) await browser.studentCart(other.jar);
      check((await other.post('/area/carrello/checkout', {})).status === 303,
        'Ordine non creato senza accettazione delle condizioni');
      check((await isolated.query('SELECT id FROM orders WHERE user_id=$1', [stranger.id])).rows.length === 0,
        'La mancata accettazione non crea vendite');
      const cartCheckout = await other.post('/area/carrello/checkout', { terms: '1', provider: 'salone' });
      check(cartCheckout.status === 303 && cartCheckout.location === '/area/acquisti?ordine=ricevuto',
        'Carrello confermato senza una precedente consulenza');
      const cartOrders = (await isolated.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY id', [stranger.id])).rows;
      check(cartOrders.length === 2 && cartOrders.every((order) => order.status === 'pending'
        && order.method === 'salone' && order.provider === 'salone' && !order.checkout_token),
      'Ogni corso crea un ordine in attesa di saldo presso il centro');
      const cartDocuments = (await isolated.query(`SELECT count(*)::int AS total FROM order_documents
        WHERE order_id IN (SELECT id FROM orders WHERE user_id=$1)
          AND snapshot->>'accettazione_condizioni' = 'true'`, [stranger.id])).rows[0];
      check(cartDocuments.total === 2, 'Accettazione delle condizioni archiviata per entrambi gli ordini');
      check((await other.get('/area/acquisti?ordine=ricevuto')).text.includes('Attendi la contabilizzazione del saldo'),
        'Conferma spiega l’attesa e lo sblocco successivo');

      const savedPayments = config.payments;
      const originalFetch = globalThis.fetch;
      const webhookSecret = 'whsec_test_synthetic_only';
      let stripeSession;
      let stripeSessionNumber = 0;
      config.payments = { ...config.payments, stripe: {
        secretKey: 'sk_test_synthetic_only', webhookSecret, apiBase: 'https://api.stripe.com', testMode: true,
      } };
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        if (!String(url).startsWith('https://api.stripe.com/')) return originalFetch(input, init);
        const parsed = new URL(url);
        if (parsed.pathname === '/v1/checkout/sessions' && init.method === 'POST') {
          const form = new URLSearchParams(String(init.body || ''));
          const lineIndexes = [...new Set([...form.keys()].map((key) => key.match(/^line_items\[(\d+)\]\[price_data\]\[unit_amount\]$/)?.[1]).filter(Boolean))];
          const amount = lineIndexes.reduce((sum, index) => sum + Number(form.get(`line_items[${index}][price_data][unit_amount]`)), 0);
          stripeSession = {
            id: `cs_test_cart_verify_${++stripeSessionNumber}`, status: 'open', payment_status: 'unpaid',
            currency: 'eur', amount_total: amount, payment_intent: `pi_test_cart_verify_${stripeSessionNumber}`,
            client_reference_id: form.get('client_reference_id'),
            metadata: {
              cart_checkout: form.get('metadata[cart_checkout]'),
              cart_order_ids: form.get('metadata[cart_order_ids]'),
              cart_user_id: form.get('metadata[cart_user_id]'),
            },
          };
          return new Response(JSON.stringify({ id: stripeSession.id, url: `https://checkout.stripe.com/c/pay/${stripeSession.id}` }),
            { status: 200, headers: { 'content-type': 'application/json' } });
        }
        const match = parsed.pathname.match(/^\/v1\/checkout\/sessions\/(cs_[\w]+)(\/expire)?$/);
        if (match && init.method === 'POST' && match[2]) {
          stripeSession = { ...stripeSession, status: 'expired' };
          return new Response(JSON.stringify(stripeSession), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (match && init.method !== 'POST' && stripeSession?.id === match[1]) {
          return new Response(JSON.stringify(stripeSession), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ error: { code: 'unexpected_test_request' } }), {
          status: 400, headers: { 'content-type': 'application/json' },
        });
      };
      try {
        const stripeBuyer = new Client(base);
        await stripeBuyer.login(stripeStudent.email, stripeStudent.password);
        check((await stripeBuyer.post(`/area/carrello/aggiungi/${cartCourse.slug}`, {})).status === 303
          && (await stripeBuyer.post(`/area/carrello/aggiungi/${course.slug}`, {})).status === 303,
        'L’allieva può mettere più corsi nel carrello Stripe');
        const stripeCart = await stripeBuyer.get('/area/carrello');
        check(stripeCart.status === 200 && stripeCart.text.includes('Pagamento online con Stripe')
          && stripeCart.text.includes('Pagamento presso il centro'), 'Il carrello mostra Stripe e pagamento in sede');
        const stripeStart = await stripeBuyer.post('/area/carrello/checkout', { terms: '1', provider: 'stripe' });
        check(stripeStart.status === 303 && stripeStart.location === `https://checkout.stripe.com/c/pay/${stripeSession.id}`,
          'Il carrello avvia una singola sessione Stripe per tutti i corsi');
        const waitingStripe = (await isolated.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY id', [stripeStudent.id])).rows;
        check(waitingStripe.length === 2 && waitingStripe.every((order) => order.status === 'pending'
          && order.provider === 'stripe' && order.provider_session === stripeSession.id),
        'Gli ordini restano bloccati e collegati alla stessa sessione Stripe');
        check((await isolated.query('SELECT id FROM enrollments WHERE user_id=$1', [stripeStudent.id])).rows.length === 0,
          'Nessun corso si sblocca prima della conferma Stripe');

        const expectedCartAmount = stripeSession.amount_total;
        stripeSession = { ...stripeSession, status: 'complete', payment_status: 'paid', amount_total: expectedCartAmount + 1 };
        const mismatchedReturn = await stripeBuyer.get(`/area/carrello/esito?session_id=${stripeSession.id}`);
        check(mismatchedReturn.status === 303 && mismatchedReturn.headers.get('location') === '/area/carrello'
          && (await isolated.query('SELECT id FROM enrollments WHERE user_id=$1', [stripeStudent.id])).rows.length === 0,
        'Un importo Stripe non corrispondente non sblocca gli accessi');
        stripeSession = { ...stripeSession, amount_total: expectedCartAmount };
        const stripeReturn = await stripeBuyer.get(`/area/carrello/esito?session_id=${stripeSession.id}`);
        check(stripeReturn.status === 303 && stripeReturn.headers.get('location') === '/area/acquisti?ordine=pagato',
          'Il ritorno Stripe conferma il pagamento e porta agli acquisti');
        const paidStripe = (await isolated.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY id', [stripeStudent.id])).rows;
        check(paidStripe.every((order) => order.status === 'paid')
          && (await isolated.query('SELECT id FROM enrollments WHERE user_id=$1', [stripeStudent.id])).rows.length === 2,
        'Pagamento Stripe confermato, registrato una volta e accessi sbloccati');

        const eventBody = JSON.stringify({ type: 'checkout.session.completed', data: { object: stripeSession } });
        const timestamp = Math.floor(Date.now() / 1000);
        const signature = crypto.createHmac('sha256', webhookSecret).update(`${timestamp}.${eventBody}`).digest('hex');
        const webhookResponse = await originalFetch(`${base}/pagamenti/webhook/stripe`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` },
          body: eventBody,
        });
        check(webhookResponse.status === 200, 'Il webhook Stripe riconosce il pagamento già elaborato senza duplicarlo');
        check((await isolated.query('SELECT id FROM payments WHERE order_id IN (SELECT id FROM orders WHERE user_id=$1)', [stripeStudent.id])).rows.length === 2,
          'Il webhook non duplica gli incassi');

        const firstSessionId = stripeSession.id;
        const switchBuyer = new Client(base);
        await switchBuyer.login(switchStudent.email, switchStudent.password);
        check((await switchBuyer.post(`/area/carrello/aggiungi/${course.slug}`, {})).status === 303,
          'Aggiunta corso per verificare il cambio metodo');
        check((await switchBuyer.post('/area/carrello/checkout', { terms: '1', provider: 'stripe' })).status === 303,
          'Avvio checkout Stripe prima del cambio metodo');
        const abandonedSessionId = stripeSession.id;
        const switchToSalon = await switchBuyer.post('/area/carrello/checkout', { terms: '1', provider: 'salone' });
        check(switchToSalon.status === 303 && switchToSalon.headers.get('location') === '/area/acquisti?ordine=ricevuto'
          && stripeSession.status === 'expired', 'La sessione Stripe viene chiusa prima del passaggio al pagamento in sede');
        const switchedOrder = (await isolated.query('SELECT * FROM orders WHERE user_id=$1', [switchStudent.id])).rows[0];
        check(switchedOrder.provider === 'salone' && switchedOrder.provider_session === '' && switchedOrder.status === 'pending',
          'Il cambio metodo mantiene l’ordine in attesa senza una sessione Stripe attiva');
        check(abandonedSessionId !== firstSessionId, 'Il carrello crea una sessione distinta per l’ordine successivo');
      } finally {
        globalThis.fetch = originalFetch;
        config.payments = savedPayments;
      }
      check(!(await other.get('/area/carrello')).text.includes('145,00'),
        'Carrello svuotato dopo la conferma');
      check((await isolated.query(`SELECT id FROM bookings WHERE contact_id IN
        (SELECT id FROM contacts WHERE user_id=$1)`, [stranger.id])).rows.length === 0,
      'Acquisto diretto disponibile senza aver prenotato una call');
      for (const cartOrder of cartOrders) {
        check((await isolated.query('SELECT id FROM enrollments WHERE user_id=$1 AND course_id=$2 AND revoked_at IS NULL',
          [stranger.id, cartOrder.course_id])).rows.length === 0, 'Corso ancora bloccato prima del saldo');
        check((await admin.post(`/admin/vendite/${cartOrder.id}/conferma-salone`)).status === 303,
          'Admin conferma il saldo del singolo corso');
        check((await isolated.query('SELECT id FROM enrollments WHERE user_id=$1 AND course_id=$2 AND revoked_at IS NULL',
          [stranger.id, cartOrder.course_id])).rows.length === 1, 'Conferma admin sblocca soltanto il corso saldato');
      }
      const learnerArea = await client.get('/area');
      check(learnerArea.status === 200 && !learnerArea.text.includes('href="/recesso"')
        && !learnerArea.text.includes('>Recedi dal contratto<'), 'Footer area allieve senza pulsante di recesso');
      const quotePage = await client.get(`/corsi/${course.slug}/prezzo`);
      const accountInputs = [...quotePage.text.matchAll(/<input[^>]+name="(?:first_name|last_name|email)"[^>]*>/g)].map((match) => match[0]);
      check(quotePage.status === 200 && /name="first_name"[^>]*value="Test"[^>]*readonly/.test(quotePage.text)
        && /name="last_name"[^>]*value="Allieva"[^>]*readonly/.test(quotePage.text)
        && /name="email" type="email" value="salone\.test@example\.test"[^>]*readonly/.test(quotePage.text),
      `Richiesta prezzo precompilata con dati account non modificabili: ${JSON.stringify(accountInputs)}`);
      const forgedContact = { ...VALID_FORM, first_name: 'Persona', last_name: 'Diversa', email: stranger.email, phone: '333 9998888' };
      const invalidQuote = await client.post(`/corsi/${course.slug}/prezzo`, { ...forgedContact, privacy: '' });
      check(invalidQuote.status === 422 && /name="first_name"[^>]*value="Test"[^>]*readonly/.test(invalidQuote.text)
        && /name="email" type="email" value="salone\.test@example\.test"[^>]*readonly/.test(invalidQuote.text),
      'Dopo un errore il modulo conserva l’identità dell’account');
      const trustedQuote = await client.post(`/corsi/${course.slug}/prezzo`, forgedContact);
      check(trustedQuote.status === 303, 'Richiesta prezzo inviata da allieva autenticata');
      let studentContact = (await isolated.query('SELECT id, user_id, first_name, last_name, email FROM contacts WHERE user_id = $1 ORDER BY id LIMIT 1', [student.id])).rows[0];
      check(studentContact && studentContact.first_name === 'Test' && studentContact.last_name === 'Allieva' && studentContact.email === student.email,
        'CRM collega prezzo al profilo e ignora identità contraffatta');
      const contactPage = await client.get('/contatti');
      check(new RegExp(`name="email" type="email" value="${student.email}"[^>]*readonly`).test(contactPage.text), 'Modulo informazioni precompilato dal profilo');
      const contactRequest = await client.post('/contatti', { ...forgedContact, email: stranger.email, message: 'Richiesta di prova' });
      check(contactRequest.status === 303, 'Richiesta informazioni inviata');
      const infoEvent = (await isolated.query(`SELECT e.message, c.user_id FROM contact_events e JOIN contacts c ON c.id=e.contact_id
        WHERE e.kind='info_request' AND e.message='Richiesta di prova' ORDER BY e.id DESC LIMIT 1`)).rows[0];
      check(infoEvent?.user_id === student.id, 'Richiesta informazioni collegata allo stesso account');
      await isolated.query(`UPDATE settings SET value = value || '{"enabled":true,"min_notice_hours":1}'::jsonb WHERE key='booking'`);
      for (let weekday = 0; weekday < 7; weekday++) {
        await isolated.query("INSERT INTO availability_rules(weekday,start_time,end_time) VALUES ($1,'10:00','16:00')", [weekday]);
      }
      invalidateSettings();
      const callLanding = await client.get('/call');
      const slotLink = /<a class="time[^"]*" href="([^"]+ora=[^"]+)#dati">/.exec(callLanding.text)?.[1];
      check(Boolean(slotLink), 'Calendario call disponibile per il test');
      const slotUrl = new URL(slotLink.replaceAll('&amp;', '&'), base);
      if (browser) {
        const identityJar = { ...client.jar };
        delete identityJar.mb_unlock;
        await browser.studentContactForms(identityJar, course.slug);
      }
      const bookedCallPage = await client.get(slotUrl.pathname + slotUrl.search);
      check(new RegExp(`name="email" type="email" value="${student.email}"[^>]*readonly`).test(bookedCallPage.text), 'Prenotazione call precompilata dal profilo');
      const scheduledCall = await client.post('/call', { ...forgedContact, email: stranger.email, course_id: String(course.id),
        slot: slotUrl.searchParams.get('ora'), day: slotUrl.searchParams.get('giorno'), mode: 'telefono' });
      check(scheduledCall.status === 303, 'Prenotazione call accettata');
      const bookingOwner = (await isolated.query(`SELECT c.user_id, c.first_name, c.email FROM bookings b JOIN contacts c ON c.id=b.contact_id
        WHERE b.contact_id IN (SELECT id FROM contacts WHERE user_id=$1) ORDER BY b.id DESC LIMIT 1`, [student.id])).rows[0];
      check(bookingOwner?.user_id === student.id && bookingOwner.first_name === 'Test' && bookingOwner.email === student.email,
        'Prenotazione call associata all’allieva autenticata');
      const callback = await client.post('/call/richiamami', { ...forgedContact, email: stranger.email, course_id: String(course.id), when: 'mattina' });
      check(callback.status === 303, 'Richiesta di richiamata inviata');
      studentContact = (await isolated.query('SELECT user_id, first_name, email FROM contacts WHERE user_id=$1', [student.id])).rows[0];
      check(studentContact?.user_id === student.id && studentContact.first_name === 'Test' && studentContact.email === student.email,
        'Richiamata registrata sulla scheda CRM dell’allieva');
      invalidateSettings();
      check(!(await client.get('/')).text.includes('href="/recesso"'), 'Footer pubblico senza link al recesso');
      check((await client.get('/recesso')).status === 200, 'Modulo di recesso accessibile anche senza pulsante');
      check((await client.post('/recesso', {})).status === 422, 'Validazione del recesso attiva anche senza pulsante');
      for (const path of ['/privacy', '/cookie', '/termini']) {
        const page = await client.get(path);
        check(page.status === 200 && page.text.includes('08203910727') && page.text.includes('marynevola1990@gmail.com'), path);
      }
      check((await client.get('/area/lezioni/' + lesson.id)).status === 403, 'Nessuna lezione prima dell’acquisto');
      await client.post(`/corsi/${course.slug}/prezzo`, { ...VALID_FORM, email: student.email });
      const checkout = await client.get(`/acquista/${course.slug}`);
      check(checkout.status === 200 && checkout.text.includes('Pagamento in salone'), 'Metodo selezionabile');
      check(!checkout.text.includes('value="stripe"'), 'Stripe non attivato');
      const bought = await client.post(`/acquista/${course.slug}`, { provider: 'salone', terms: '1' });
      check(bought.status === 303 && bought.location.endsWith('/salone'), 'Ordine in salone creato');
      const order = (await isolated.query('SELECT * FROM orders WHERE user_id=$1', [student.id])).rows[0];
      check(order.status === 'pending' && !order.access_granted_at, 'Ordine non attiva il corso');
      const pending = await client.get(bought.location);
      check(pending.status === 200 && pending.text.includes('restano bloccate'), 'Istruzioni in attesa');
      check((await other.get(bought.location)).status === 403, 'Ordine privato');
      check((await client.post(`/admin/vendite/${order.id}/conferma-salone`)).status === 403, 'Allieva non può confermare incassi');
      check((await client.get('/area/lezioni/' + lesson.id)).status === 403, 'Ancora nessun accesso prima dell’incasso');
      const sale = await admin.get(`/admin/vendite/${order.id}`);
      check(sale.text.includes('Conferma pagamento e sblocca corso'), 'Pulsante in admin');
      if (browser) {
        await browser.admin(`/admin/vendite/${order.id}`, admin.jar);
        if (process.env.ADMIN_BROWSER_CHECK === '1') await browser.management(admin.jar, course.id, order.id);
      }
      check((await admin.post(`/admin/vendite/${order.id}/conferma-salone`)).status === 303, 'Conferma admin');
      await admin.post(`/admin/vendite/${order.id}/conferma-salone`);
      const counts = (await isolated.query(`SELECT (SELECT count(*)::int FROM payments WHERE order_id=$1) payments,
        (SELECT count(*)::int FROM enrollments WHERE order_id=$1) enrollments`, [order.id])).rows[0];
      check(counts.payments === 1 && counts.enrollments === 1, 'Conferma idempotente');
      const index = await client.get('/area/corsi/' + course.id);
      check(index.status === 200 && index.text.includes('Prima di iniziare'), 'Indice accessibile ma video ancora bloccato');
      check((await client.post(`/area/corsi/${course.id}/avvia`, { next: `/area/lezioni/${lesson.id}` })).status === 403, 'Nessun avvio senza consenso');
      let gate = await client.get('/area/lezioni/' + lesson.id);
      check(gate.text.includes('Prima di iniziare') && !gate.text.includes('CONTENUTO RISERVATO') && !gate.text.includes('data-video-src='), 'Video e testo protetti dal consenso');
      gate = await client.get('/area/file/' + file.id);
      check(gate.text.includes('Prima di iniziare'), 'Download diretto non aggira il consenso');
      if (browser) await browser.gate('/area/lezioni/' + lesson.id, client.jar);
      check((await client.post(`/area/corsi/${course.id}/consenso`, { consent_0: '1' })).status === 422, 'Due consensi distinti obbligatori per anticipo');
      const receipt = await client.post(`/area/corsi/${course.id}/consenso`, { consent_0: '1', consent_1: '1' });
      check(receipt.status === 200 && receipt.headers.get('content-disposition').includes('attachment') && receipt.text.includes('SHA-256'), 'Conferma conservabile');
      const storedReceipt = (await isolated.query('SELECT snapshot,snapshot_hash FROM digital_access_consents WHERE order_id=$1', [order.id])).rows[0];
      check(snapshotHash(storedReceipt.snapshot) === storedReceipt.snapshot_hash, 'Impronta riproducibile dopo la conservazione JSONB');
      check(!(await isolated.query('SELECT started_at FROM digital_access_consents WHERE order_id=$1', [order.id])).rows[0].started_at, 'Download conferma non avvia contenuti');
      check((await client.post(`/area/corsi/${course.id}/avvia`, { next: 'https://example.test/' })).status === 400, 'Nessun redirect esterno');
      const start = await client.post(`/area/corsi/${course.id}/avvia`, { next: `/area/lezioni/${lesson.id}` });
      check(start.status === 303, 'Avvio esplicito');
      const content = await client.get(start.location);
      check(content.text.includes('CONTENUTO RISERVATO DI TEST') && content.text.includes('data-video-src='), 'Contenuti disponibili dopo avvio');
      check(!content.text.includes('<iframe') && !content.text.includes('autoplay='), 'Nessuna connessione video senza scelta e niente autoplay');
      if (browser) await browser.lesson(start.location, client.jar);
      check((await client.get('/area/file/' + file.id)).text === 'TEST', 'Materiali accessibili dopo avvio');
      check((await other.get(`/area/acquisti/${order.id}/conferma.txt`)).status === 404, 'Altra allieva non vede conferme');
      check((await client.get(`/area/acquisti/${order.id}/conferma.txt`)).text.includes('Dichiarazioni accettate'), 'Conferma recuperabile');
      check((await admin.get(`/admin/vendite/${order.id}/documenti`)).text.includes('Avvio dei contenuti richiesto'), 'Evidenza amministrativa');
      await client.post('/consenso', { choice: 'preferences', media: '1', back: '/cookie' });
      const media = await client.get('/area/lezioni/' + lesson.id);
      check(media.text.includes('data-media-consent="yes"') && client.jar.mb_google === 'no' && client.jar.mb_meta === 'no' && client.jar.mb_stats === 'no', 'Video separati da marketing e statistiche');
      await client.post('/consenso', { choice: 'necessary' });
      check(client.jar.mb_media === 'no', 'Revoca consenso video');
      const withdrawal = await client.post('/recesso', { first_name: 'Test', last_name: 'Allieva', email: student.email, course: 'Corso test', order: String(order.id), confirm: '1', message: 'Richiesta sintetica di prova' });
      const download = /href="(\/recesso\/conferma\/[a-f0-9]{64})"/.exec(withdrawal.text)?.[1];
      check(withdrawal.status === 200 && download, 'Richiesta di recesso resta disponibile');
      check((await client.get(download)).text.includes('Richiesta sintetica di prova'), 'Ricevuta recesso comprende il contenuto');
      const status = (await isolated.query('SELECT status FROM orders WHERE id=$1', [order.id])).rows[0].status;
      check(status === 'paid', 'Richiesta non esegue rimborsi arbitrari');
      // Link predisposto dall'admin prima della creazione dell'account destinatario.
      const token = crypto.randomBytes(32).toString('base64url');
      const linked = (await isolated.query(`INSERT INTO orders(course_id,list_price_cents,agreed_price_cents,method,checkout_token)
        VALUES ($1,10000,10000,'salone',$2) RETURNING id`, [course.id, token])).rows[0];
      const claimed = await other.post(`/paga/${token}/avvia`, { terms: '1', provider: 'salone' });
      check(claimed.status === 303 && claimed.location.endsWith('/salone'), 'Il link admin collega l’account e conserva la conferma');
      await isolated.query("INSERT INTO payments(order_id,kind,amount_cents,method) VALUES ($1,'payment',2000,'contanti')", [linked.id]);
      await isolated.query("UPDATE orders SET status='partial' WHERE id=$1", [linked.id]);
      check((await admin.post(`/admin/vendite/${linked.id}/conferma-salone`)).status === 303, 'Conferma del saldo dopo acconto');
      const amounts = (await isolated.query('SELECT amount_cents FROM payments WHERE order_id=$1 ORDER BY amount_cents', [linked.id])).rows.map(p => p.amount_cents);
      check(JSON.stringify(amounts) === '[2000,8000]', 'Registrato solo il residuo');
      // Le modifiche alle condizioni correnti non riscrivono quelle già consegnate.
      await isolated.query("UPDATE settings SET value=jsonb_set(value,'{terms_html}',to_jsonb($1::text)) WHERE key='legal'", ['NUOVA VERSIONE DI PROVA']);
      invalidateSettings();
      check(!(await client.get(`/area/acquisti/${order.id}/conferma.txt`)).text.includes('NUOVA VERSIONE DI PROVA'), 'Copia contrattuale preservata');
      await isolated.query('UPDATE enrollments SET revoked_at=now() WHERE order_id=$1', [order.id]);
      check((await client.get('/area/lezioni/' + lesson.id)).status === 403, 'Revoca accesso effettiva');
      check((await client.get(`/area/acquisti/${order.id}/conferma.txt`)).status === 200, 'Le conferme restano scaricabili dopo la revoca');
      check(!(await isolated.query("SELECT 1 FROM email_outbox WHERE status='sent'")).rows.length, 'Nessuna email reale');
    } finally { if (browser) await browser.close(); await new Promise(r => server.close(r)); }
    throw new TestRollback();
  });
} catch (error) {
  if (!(error instanceof TestRollback)) throw error;
  console.log(`OK: ${checks} verifiche HTTP/SQL. Tutti gli oggetti e i dati sintetici annullati con ROLLBACK.`);
} finally { await db.end(); }
