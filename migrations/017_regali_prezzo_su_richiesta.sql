-- Regali di corsi senza prezzo pubblico: richiesta registrata senza importo,
-- l'Academy fissa il prezzo dal gestionale e invia a chi regala il link di pagamento.
ALTER TABLE gifts ALTER COLUMN amount_cents DROP NOT NULL;
ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_amount_cents_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_amount_cents_check CHECK (amount_cents IS NULL OR amount_cents > 0);
ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_amount_required;
ALTER TABLE gifts ADD CONSTRAINT gifts_amount_required CHECK (status = 'pending' OR amount_cents IS NOT NULL);
