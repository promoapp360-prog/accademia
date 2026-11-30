import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPriceUnlocked } from '../src/services/contacts.js';

test('Il ruolo admin non rende visibile il prezzo nella pagina pubblica', async () => {
  const db = { query: async () => { throw new Error('Non deve leggere prezzi o sblocchi senza token'); } };
  for (const user of [null, { role: 'admin' }, { role: 'student' }]) {
    assert.equal(await isPriceUnlocked(db, { user, cookies: {} }, 2), false);
  }
});

test('Solo uno sblocco valido per il corso permette di mostrare il prezzo', async () => {
  let lookups = 0;
  const db = { query: async (sql, params) => {
    lookups++;
    assert.match(sql, /expires_at > now\(\)/);
    assert.equal(params[1], 2);
    return { rows: [{ '?column?': 1 }] };
  } };
  const ctx = { user: { role: 'admin' }, cookies: { mb_unlock: 'a'.repeat(40) } };
  assert.equal(await isPriceUnlocked(db, ctx, 2), true);
  assert.equal(lookups, 1);
  assert.equal(await isPriceUnlocked({ query: async () => ({ rows: [] }) }, ctx, 2), false);
});
