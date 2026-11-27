// Codici sconto: validazione e utilizzo (conteggio atomico, rispetta il limite di utilizzi).
export class DiscountError extends Error {}

export function discountedPrice(code, baseCents) {
  if (code.kind === 'percent') return Math.max(0, Math.round(baseCents * (100 - code.value) / 100));
  return Math.max(0, baseCents - code.value);
}

export function describeCode(code) {
  return code.kind === 'percent' ? `-${code.value}%` : `-${(code.value / 100).toFixed(2).replace('.', ',')} €`;
}

// Da chiamare dentro una transazione: verifica il codice e ne registra un utilizzo.
export async function redeemCode(c, rawCode, courseId) {
  const code = (await c.query(`SELECT * FROM discount_codes WHERE upper(code) = upper($1) FOR UPDATE`, [String(rawCode || '').trim()])).rows[0];
  if (!code) throw new DiscountError('Codice sconto inesistente.');
  if (!code.active) throw new DiscountError('Codice sconto disattivato.');
  const now = new Date();
  if (code.valid_from && new Date(code.valid_from) > now) throw new DiscountError('Codice sconto non ancora valido.');
  if (code.valid_until && new Date(code.valid_until) < now) throw new DiscountError('Codice sconto scaduto.');
  if (code.course_id && Number(code.course_id) !== Number(courseId)) throw new DiscountError('Codice sconto non valido per questo corso.');
  if (code.max_uses !== null && code.uses >= code.max_uses) throw new DiscountError('Codice sconto esaurito.');
  await c.query('UPDATE discount_codes SET uses = uses + 1 WHERE id = $1', [code.id]);
  return code;
}
