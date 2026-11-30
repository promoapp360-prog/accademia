import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout } from '../src/views/layout.js';
import { html } from '../src/views/html.js';
import { renderCourseHero } from '../src/views/course-hero.js';
import { contactFields, errorSummary } from '../src/views/components.js';
import { templates } from '../src/services/email.js';
import { LANDING_HEADINGS } from '../src/views/landing.js';

const ctx = {
  settings: { academy: { name: 'Mary Beauty Expert Academy' }, tracking: {}, accounts: { registration_open: true } },
  url: new URL('https://academy.example.test/corsi'), cookies: {}, csrf: 'csrf-di-test',
};

test('Navigazione e piè di pagina usano testi italiani senza cambiare collegamenti e consensi', () => {
  const page = String(layout(ctx, { body: html`<h1>Corsi di laminazione</h1>` }));
  const visible = page.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(visible, /\bcall\b|newsletter|Privacy policy|Cookie policy|Scopri di più/i);
  assert.match(visible, /Consulenza gratuita/);
  assert.match(visible, /Aggiornamenti sui corsi/);
  assert.match(visible, /Informativa sulla privacy/);
  for (const href of ['/call', '/corsi', '/formazione', '/privacy', '/cookie', '/termini']) {
    assert.ok(page.includes(`href="${href}"`), href);
  }
  assert.match(page, /action="\/newsletter"/);
  assert.match(page, /name="marketing" value="1" required/);
  assert.match(page, /name="_csrf"/);
});

test('Le CTA descrivono la destinazione e non mostrano importi o pulsanti prezzo duplicati', () => {
  const c = { id: 1, slug: 'corso-prova', title: 'Lami Expert', list_price_cents: 12345 };
  const hero = String(renderCourseHero(c));
  assert.equal((hero.match(/>Vedi il prezzo<\/a>/g) || []).length, 1);
  assert.match(hero, /href="\/corsi\/corso-prova\/prezzo"/);
  assert.match(hero, /href="\/call\?corso=1"/);
  assert.doesNotMatch(hero, /12345|123,45|€/);
  assert.match(hero, /Lami Expert/);
  const callOnly = String(renderCourseHero(c, { callOnly: true }));
  assert.match(callOnly, />Prenota una consulenza<\/a>/);
  assert.doesNotMatch(callOnly, /\/prezzo/);
});

test('La revisione dei moduli conserva campi, consenso privacy e segnalazioni degli errori', () => {
  const fields = String(contactFields(ctx, {}));
  for (const name of ['first_name', 'last_name', 'email', 'phone', 'privacy', 'marketing', '_csrf']) {
    assert.ok(fields.includes(`name="${name}"`), name);
  }
  assert.match(fields, /Esperienza nel settore estetico/);
  assert.match(String(errorSummary({ email: 'Inserisci un indirizzo email valido.' })), /Controlla il campo indicato:/);
});

test('Conferme e promemoria restano coerenti con la consulenza, senza inviare email', () => {
  for (const [key, data] of [
    ['callRequested', { confirmed: true, cancelLink: 'https://academy.example.test/annulla' }],
    ['callRequested', { confirmed: false }],
    ['callReminder', { mode: 'video' }],
    ['callUpdated', { status: 'cancelled' }],
  ]) {
    const mail = templates[key](ctx.settings, { name: 'Allieva di prova', when: '1 dicembre alle 10:00', ...data });
    assert.doesNotMatch(mail.subject + mail.body, /\bcall\b/i);
    assert.match(mail.subject + mail.body, /consulenza/i);
    assert.match(mail.body, /1 dicembre alle 10:00/);
  }
  assert.match(LANDING_HEADINGS.final_text, /consulenza gratuita/);
});
