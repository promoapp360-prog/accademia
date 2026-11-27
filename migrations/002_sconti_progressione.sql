-- Lezioni in ordine progressivo (opzionale per corso) e codici sconto

ALTER TABLE courses ADD COLUMN sequential boolean NOT NULL DEFAULT false;

CREATE TABLE discount_codes (
  id bigserial PRIMARY KEY,
  code text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value integer NOT NULL CHECK (value > 0), -- percentuale (1-100) oppure centesimi
  course_id bigint REFERENCES courses(id) ON DELETE CASCADE, -- NULL = tutti i corsi
  valid_from timestamptz,
  valid_until timestamptz,
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  uses integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'percent' OR value <= 100)
);
CREATE UNIQUE INDEX discount_codes_code ON discount_codes (upper(code));

ALTER TABLE orders ADD COLUMN discount_code_id bigint REFERENCES discount_codes(id) ON DELETE SET NULL;
