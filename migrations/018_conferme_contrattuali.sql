-- Solo strutture aggiuntive: nessuna modifica a ordini, incassi o iscrizioni esistenti.
CREATE TABLE order_documents (
  order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL
);
CREATE TABLE digital_access_consents (
  order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  receipt_provided_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  first_resource text,
  snapshot jsonb NOT NULL,
  snapshot_hash text NOT NULL
);
