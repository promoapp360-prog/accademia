-- Regali: corso in regalo o gift card a importo, pagati online (Stripe, PayPal, bonifico, simulatore)
-- e consegnati via email alla destinataria con un codice da riscattare.

CREATE TABLE IF NOT EXISTS gifts (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('course', 'card')),
  course_id bigint REFERENCES courses(id) ON DELETE RESTRICT,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),     -- totale pagato (= valore della gift card)
  balance_cents integer NOT NULL DEFAULT 0 CHECK (balance_cents >= 0), -- credito residuo della gift card
  code text NOT NULL UNIQUE,
  buyer_contact_id bigint REFERENCES contacts(id) ON DELETE SET NULL,
  buyer_first_name text NOT NULL DEFAULT '',
  buyer_last_name text NOT NULL DEFAULT '',
  buyer_email text NOT NULL,
  buyer_phone text NOT NULL DEFAULT '',
  recipient_first_name text NOT NULL DEFAULT '',
  recipient_last_name text NOT NULL DEFAULT '',
  recipient_email text NOT NULL,
  message text NOT NULL DEFAULT '',
  deliver_on date,                       -- NULL = consegna immediata dopo il pagamento
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'used', 'cancelled')),
  checkout_token text NOT NULL UNIQUE,
  provider text NOT NULL DEFAULT '',
  provider_session text NOT NULL DEFAULT '',
  provider_ref text,
  simulated boolean NOT NULL DEFAULT false,
  site_base text NOT NULL DEFAULT '',    -- indirizzo del sito per i link nelle email programmate
  paid_at timestamptz,
  sent_at timestamptz,
  redeemed_at timestamptz,
  redeemed_user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'course' OR course_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gifts_status ON gifts(status);
-- lo stesso pagamento del fornitore non può attivare due regali
CREATE UNIQUE INDEX IF NOT EXISTS gifts_provider_ref ON gifts(provider, provider_ref) WHERE provider_ref IS NOT NULL;

-- Utilizzi della gift card (anche parziali) sugli ordini dei corsi
CREATE TABLE IF NOT EXISTS gift_redemptions (
  id bigserial PRIMARY KEY,
  gift_id bigint NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  order_id bigint REFERENCES orders(id) ON DELETE SET NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE enrollments DROP CONSTRAINT IF EXISTS enrollments_source_check;
ALTER TABLE enrollments ADD CONSTRAINT enrollments_source_check CHECK (source IN ('manual', 'purchase', 'migration', 'gift'));
ALTER TABLE contact_events DROP CONSTRAINT IF EXISTS contact_events_kind_check;
ALTER TABLE contact_events ADD CONSTRAINT contact_events_kind_check CHECK (kind IN ('price_request', 'call_booked', 'note', 'status', 'manual', 'order', 'info_request', 'gift'));
