// Browser reale opzionale per la verifica isolata. Usa Chromium già installato, senza dipendenze.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function salonBrowser(base) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-browser-'));
  const child = spawn('chromium', ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let socket;
  const pending = new Map(); let counter = 0;
  const events = new Map();
  try {
    let port;
    for (let i = 0; i < 100; i++) {
      try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(100); }
    }
    if (!port) throw new Error('Chromium non ha aperto la porta di test');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const waiter = pending.get(message.id); pending.delete(message.id);
        if (message.error) waiter?.reject(new Error(message.error.message)); else waiter?.resolve(message.result);
      } else events.get(message.method)?.forEach(fn => fn(message.params));
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++counter; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      return result.result.value;
    };
    await call('Page.enable'); await call('Network.enable');
    // Il test verifica la richiesta del player ma non contatta mai i servizi video reali.
    await call('Network.setBlockedURLs', { urls: ['*://*.youtube-nocookie.com/*', '*://player.vimeo.com/*'] });
    const requests = [];
    events.set('Network.requestWillBeSent', [event => requests.push(event.request.url)]);
    async function visit(route, jar, width = 375, height = 900) {
      await call('Network.clearBrowserCookies');
      await call('Network.setCookies', { cookies: Object.entries(jar).map(([name, value]) => ({ name, value, url: base, path: '/', httpOnly: true, sameSite: 'Lax' })) });
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      const loaded = new Promise(resolve => events.set('Page.loadEventFired', [resolve]));
      await call('Page.navigate', { url: base + route });
      await Promise.race([loaded, delay(10000).then(() => { throw new Error('Timeout caricamento browser'); })]);
      await delay(100);
    }
    async function screenshot(name) {
      await fs.mkdir('generated-artifacts', { recursive: true });
      const image = await call('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
      await fs.writeFile(`generated-artifacts/${name}.jpg`, Buffer.from(image.data, 'base64'));
    }
    return {
      async studentContactForms(jar, courseSlug) {
        for (const width of [375, 430, 1440]) {
          for (const route of [`/corsi/${courseSlug}/prezzo`, '/contatti']) {
            await visit(route, jar, width);
            const details = await evaluate(`({
              width:innerWidth,doc:document.documentElement.scrollWidth,
              form:Boolean(document.querySelector('input[name="first_name"][readonly]')&&document.querySelector('input[name="last_name"][readonly]')&&document.querySelector('input[name="email"][readonly]')),
              name:document.querySelector('input[name="first_name"]')?.value,
              surname:document.querySelector('input[name="last_name"]')?.value,
              email:document.querySelector('input[name="email"]')?.value,
              notice:document.body.innerText.includes('La richiesta verrà associata al tuo account')
            })`);
            assert.ok(details.doc <= details.width + 1, route + ' ' + JSON.stringify(details));
            assert.ok(details.form && details.name === 'Test' && details.surname === 'Allieva'
              && details.email === 'salone.test@example.test' && details.notice, route + ' ' + JSON.stringify(details));
          }
          await visit('/call', jar, width);
          const link = await evaluate(`document.querySelector('.call-times .time')?.getAttribute('href')`);
          assert.ok(link, 'Nessun orario visibile nel calendario');
          const destination = new URL(link, base);
          await visit(destination.pathname + destination.search, jar, width);
          const details = await evaluate(`({
            width:innerWidth,doc:document.documentElement.scrollWidth,
            form:Boolean(document.querySelector('input[name="first_name"][readonly]')&&document.querySelector('input[name="last_name"][readonly]')&&document.querySelector('input[name="email"][readonly]')),
            name:document.querySelector('input[name="first_name"]')?.value,
            surname:document.querySelector('input[name="last_name"]')?.value,
            email:document.querySelector('input[name="email"]')?.value
          })`);
          assert.ok(details.doc <= details.width + 1, '/call ' + JSON.stringify(details));
          assert.ok(details.form && details.name === 'Test' && details.surname === 'Allieva'
            && details.email === 'salone.test@example.test', '/call ' + JSON.stringify(details));
          if (width === 375 || width === 1440) await screenshot('richiesta-call-allieva-' + width);
        }
        console.log('OK browser allieva: identità confermata nei moduli di prezzo, contatto e call a 375/430/1440 px.');
      },
      async studentCart(jar) {
        for (const width of [375, 430, 1440]) {
          await visit('/area/carrello', jar, width);
          const metrics = await evaluate(`({
            width:innerWidth,doc:document.documentElement.scrollWidth,
            area:document.body.innerText.includes('Il tuo carrello'),
            terms:Boolean(document.querySelector('input[name="terms"][required]')),
            salon:document.body.innerText.includes('Pagamento presso il centro'),
            otherMethods:/Stripe|PayPal|Carta di credito/.test(document.body.innerText),
            button:[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Conferma ordine'))?.getBoundingClientRect().height
          })`);
          assert.ok(metrics.doc <= metrics.width + 1, '/area/carrello ' + JSON.stringify(metrics));
          assert.ok(metrics.area && metrics.terms && metrics.salon && !metrics.otherMethods
            && metrics.button >= 44, '/area/carrello ' + JSON.stringify(metrics));
          if (width === 375 || width === 1440) await screenshot('carrello-allieve-' + width);
        }
        console.log('OK browser carrello allieve: accesso, condizioni, metodo in salone e layout a 375/430/1440 px.');
      },
      async management(jar, courseId, orderId) {
        const pages = ['/admin', `/admin/corsi/${courseId}`, '/admin/vendite', '/admin/impostazioni'];
        const checkPage = async route => {
          const metrics = await evaluate(`({
            width:innerWidth,doc:document.documentElement.scrollWidth,
            admin:document.body.classList.contains('admin'),
            style:[...document.styleSheets].some(s=>s.href?.includes('/admin-area.css')),
            small:[...document.querySelectorAll('.admin-main .btn,.admin-main button,.admin-main summary')]
              .filter(e=>e.checkVisibility()&&!e.closest('details:not([open])'))
              .filter(e=>e.getBoundingClientRect().height<43).map(e=>e.textContent.trim().slice(0,40))
          })`);
          assert.ok(metrics.admin && metrics.style, route + ' ' + JSON.stringify(metrics));
          assert.ok(metrics.doc <= metrics.width + 1, route + ' ' + JSON.stringify(metrics));
          assert.deepEqual(metrics.small, [], route);
        };
        for (const width of [375, 430, 768, 1440]) {
          for (const route of pages) {
            await visit(route, jar, width); await checkPage(route);
            if (route === '/admin' && [375, 1440].includes(width)) await screenshot('gestionale-riepilogo-' + width);
            if (route === `/admin/corsi/${courseId}` && [375, 1440].includes(width)) await screenshot('gestionale-corso-' + width);
          }
        }
        for (const route of ['/admin/crm', '/admin/corsi', '/admin/call/calendario', '/admin/allieve', `/admin/vendite/${orderId}`]) {
          for (const width of [375, 1440]) { await visit(route, jar, width); await checkPage(route); }
        }
        await visit('/admin', jar, 375);
        await evaluate(`document.querySelector('.admin-header summary').click()`);
        assert.ok(await evaluate(`document.querySelector('.admin-header details').open`));
        const menu = await evaluate(`(()=>{const r=document.querySelector('.admin-nav-mobile').getBoundingClientRect();return {top:r.top,bottom:r.bottom,header:document.querySelector('.admin-header').getBoundingClientRect().bottom,height:innerHeight};})()`);
        assert.ok(menu.top >= menu.header - 1 && menu.bottom <= menu.height + 1, JSON.stringify(menu));
        assert.equal(await evaluate(`document.querySelectorAll('.admin-nav-mobile a').length`), 16);
        await screenshot('gestionale-menu-mobile');
        const loaded = new Promise(resolve => events.set('Page.loadEventFired', [resolve]));
        await evaluate(`document.querySelector('.admin-nav-mobile a[href="/admin/corsi"]').click()`);
        await Promise.race([loaded, delay(10000).then(() => { throw new Error('Timeout navigazione menu'); })]);
        assert.ok(await evaluate(`location.pathname==='/admin/corsi'`));
        await evaluate(`document.querySelector('.admin-main a, .admin-main button')?.focus()`);
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        assert.ok(await evaluate(`getComputedStyle(document.activeElement).outlineStyle!=='none'`));
        await visit('/admin', jar, 812, 390);
        await checkPage('/admin in orizzontale');
        await evaluate(`document.querySelector('.admin-header summary').click()`);
        assert.ok(await evaluate(`document.querySelector('.admin-nav-mobile').getBoundingClientRect().bottom<=innerHeight+1`));
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        assert.ok(await evaluate(`parseFloat(getComputedStyle(document.querySelector('.admin-nav a')).transitionDuration)<.001`));
        await call('Emulation.setEmulatedMedia', { features: [] });
        console.log('OK browser gestionale: 9 schermate, viewport 375/430/768/1440 e orizzontale, menu, tastiera e movimento ridotto.');
      },
      async gate(route, jar) {
        for (const width of [375, 430, 1440]) {
          await visit(route, { ...jar, mb_consent: 'necessary', mb_media: 'no' }, width);
          const metrics = await evaluate(`({width:innerWidth,doc:document.documentElement.scrollWidth,checks:document.querySelectorAll('input[name^="consent_"]').length,selected:document.querySelectorAll('input[name^="consent_"]:checked').length,iframe:document.querySelectorAll('iframe').length,small:[...document.querySelectorAll('.sa-content button')].some(b=>b.getBoundingClientRect().height<44)})`);
          assert.ok(metrics.doc <= metrics.width, JSON.stringify(metrics));
          assert.equal(metrics.checks, 2); assert.equal(metrics.selected, 0); assert.equal(metrics.iframe, 0); assert.equal(metrics.small, false);
          await screenshot('salone-consenso-' + width);
        }
        assert.ok(!requests.some(url => /youtube|vimeo/.test(url)), 'Nessuna richiesta video prima della scelta');
      },
      async lesson(route, jar) {
        await visit(route, { ...jar, mb_consent: 'necessary', mb_media: 'no' });
        assert.equal(await evaluate(`document.querySelectorAll('iframe').length`), 0);
        assert.ok(await evaluate(`Boolean(document.querySelector('[data-load-video]'))`));
        await evaluate(`document.querySelector('[data-load-video]').click()`);
        const src = await evaluate(`document.querySelector('iframe')?.src`);
        assert.ok(src?.startsWith('https://www.youtube-nocookie.com/embed/'));
        assert.ok(!src.includes('autoplay'));
        await screenshot('salone-lezione-mobile');
      },
      async admin(route, jar) {
        await visit(route, { ...jar, mb_consent: 'necessary' }, 1440);
        assert.ok(await evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Conferma pagamento e sblocca corso'))`));
        await screenshot('salone-conferma-admin');
      },
      async close() { socket.close(); child.kill('SIGTERM'); await fs.rm(profile, { recursive: true, force: true, maxRetries: 5 }); },
    };
  } catch (error) {
    socket?.close(); child.kill('SIGTERM'); await fs.rm(profile, { recursive: true, force: true, maxRetries: 5 }); throw error;
  }
}
