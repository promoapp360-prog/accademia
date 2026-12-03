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
    async function visit(route, jar, width = 375) {
      await call('Network.clearBrowserCookies');
      await call('Network.setCookies', { cookies: Object.entries(jar).map(([name, value]) => ({ name, value, url: base, path: '/', httpOnly: true, sameSite: 'Lax' })) });
      await call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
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
