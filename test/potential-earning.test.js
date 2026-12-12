import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePotentialRevenue, formatPotentialMoney } from '../public/js/potential-earning.js';
import { potentialEarningSection } from '../src/views/potential-earning.js';

test('calcola il fatturato indicativo per la laminazione ciglia', () => {
  assert.deepEqual(calculatePotentialRevenue({
    price: 45, clientsPerDay: 3, workdaysPerWeek: 5, weeksPerMonth: 4,
  }), { daily: 135, weekly: 675, monthly: 2700, yearly: 32400 });
});

test('calcola correttamente gli esempi per sopracciglia e combo', () => {
  assert.deepEqual(calculatePotentialRevenue({
    price: 20, clientsPerDay: 3, workdaysPerWeek: 5, weeksPerMonth: 4,
  }), { daily: 60, weekly: 300, monthly: 1200, yearly: 14400 });
  assert.deepEqual(calculatePotentialRevenue({
    price: 60, clientsPerDay: 3, workdaysPerWeek: 5, weeksPerMonth: 4,
  }), { daily: 180, weekly: 900, monthly: 3600, yearly: 43200 });
});

test('calcola anche prezzi personalizzati con centesimi senza errori di arrotondamento', () => {
  assert.deepEqual(calculatePotentialRevenue({
    price: 12.5, clientsPerDay: 2, workdaysPerWeek: 3, weeksPerMonth: 2,
  }), { daily: 25, weekly: 75, monthly: 150, yearly: 1800 });
});

test('formatta gli importi in euro con separatore delle migliaia italiano', () => {
  assert.match(formatPotentialMoney(2700), /2\.700/);
  assert.match(formatPotentialMoney(2700), /€/);
});

test('rifiuta valori non numerici o negativi nella simulazione', () => {
  assert.throws(() => calculatePotentialRevenue({
    price: -1, clientsPerDay: 3, workdaysPerWeek: 5, weeksPerMonth: 4,
  }), RangeError);
  assert.throws(() => calculatePotentialRevenue({
    price: 20, clientsPerDay: 2.5, workdaysPerWeek: 5, weeksPerMonth: 4,
  }), RangeError);
});

test('la sezione mostra schede, CTA e nota sulle stime indicative', () => {
  const section = String(potentialEarningSection());
  for (const text of [
    'Laminazione ciglia', 'Laminazione sopracciglia', 'Combo ciglia + sopracciglia',
    'Prenota una call gratuita', 'Scopri i nostri corsi',
    'Non costituiscono una promessa o una garanzia di guadagno.',
  ]) assert.ok(section.includes(text), `Manca: ${text}`);
});
