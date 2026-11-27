-- Pagamenti online (Stripe, PayPal, simulatore di prova) e link di pagamento sul sito

ALTER TABLE orders ADD COLUMN checkout_token text;
ALTER TABLE orders ADD COLUMN provider text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN provider_session text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN simulated boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN source text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'online'));
CREATE UNIQUE INDEX orders_checkout_token ON orders(checkout_token) WHERE checkout_token IS NOT NULL;

ALTER TABLE payments ADD COLUMN provider text NOT NULL DEFAULT '';
ALTER TABLE payments ADD COLUMN provider_ref text;
-- Lo stesso pagamento del fornitore non può essere registrato due volte (webhook ripetuti, ritorni multipli)
CREATE UNIQUE INDEX payments_provider_ref ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;
