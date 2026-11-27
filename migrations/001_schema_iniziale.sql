-- Schema iniziale Mary Beauty Expert Academy
-- Importi in centesimi di euro. Date in UTC (timestamptz).

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id bigserial PRIMARY KEY,
  email text NOT NULL,
  password_hash text,
  role text NOT NULL CHECK (role IN ('admin', 'student')),
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email_verified_at timestamptz,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE sessions (
  id_hash text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE auth_tokens (
  token_hash text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('reset', 'verify')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE files (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE categories (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  position integer NOT NULL DEFAULT 0
);

CREATE TABLE courses (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  category_id bigint REFERENCES categories(id) ON DELETE SET NULL,
  is_bundle boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  sales_open boolean NOT NULL DEFAULT true,
  featured boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  cover_file_id bigint REFERENCES files(id) ON DELETE SET NULL,
  video_url text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  program text NOT NULL DEFAULT '',
  duration text NOT NULL DEFAULT '',
  objectives text NOT NULL DEFAULT '',
  audience text NOT NULL DEFAULT '',
  requirements text NOT NULL DEFAULT '',
  materials text NOT NULL DEFAULT '',
  certificate_info text NOT NULL DEFAULT '',
  faq jsonb NOT NULL DEFAULT '[]',
  gallery jsonb NOT NULL DEFAULT '[]',
  before_after jsonb NOT NULL DEFAULT '[]',
  -- Dati riservati: mai esposti senza sblocco verificato dal server
  list_price_cents integer,
  offer_price_cents integer,
  offer_ends_at timestamptz,
  price_note text NOT NULL DEFAULT '',
  sale_mode text NOT NULL DEFAULT 'contact' CHECK (sale_mode IN ('online', 'contact', 'offer_link')),
  access_days integer,
  certificate_mode text NOT NULL DEFAULT 'manual' CHECK (certificate_mode IN ('manual', 'auto', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bundle_items (
  bundle_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (bundle_id, course_id),
  CHECK (bundle_id <> course_id)
);

CREATE TABLE reviews (
  id bigserial PRIMARY KEY,
  course_id bigint REFERENCES courses(id) ON DELETE CASCADE,
  author text NOT NULL,
  body text NOT NULL,
  authorized boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE modules (
  id bigserial PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  position integer NOT NULL DEFAULT 0
);

CREATE TABLE lessons (
  id bigserial PRIMARY KEY,
  module_id bigint NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  video_url text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT true
);

CREATE TABLE lesson_files (
  id bigserial PRIMARY KEY,
  lesson_id bigint NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  file_id bigint NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  title text NOT NULL,
  position integer NOT NULL DEFAULT 0
);

-- CRM
CREATE TABLE crm_statuses (
  id bigserial PRIMARY KEY,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false
);

CREATE TABLE contacts (
  id bigserial PRIMARY KEY,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  phone_norm text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  experience text NOT NULL DEFAULT '',
  business text NOT NULL DEFAULT '',
  status_id bigint REFERENCES crm_statuses(id) ON DELETE SET NULL,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  privacy_ack_at timestamptz,
  marketing_consent boolean NOT NULL DEFAULT false,
  marketing_consent_at timestamptz,
  agreed_price_cents integer,
  next_followup_at timestamptz,
  first_source text NOT NULL DEFAULT '',
  first_campaign text NOT NULL DEFAULT '',
  origin text NOT NULL DEFAULT 'web' CHECK (origin IN ('web', 'manuale', 'whatsapp', 'telefono', 'social', 'altro')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contacts_email ON contacts (lower(email));
CREATE INDEX contacts_phone ON contacts (phone_norm);

CREATE TABLE contact_events (
  id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('price_request', 'call_booked', 'note', 'status', 'manual', 'order', 'info_request')),
  course_id bigint REFERENCES courses(id) ON DELETE SET NULL,
  landing_id bigint,
  source_page text NOT NULL DEFAULT '',
  campaign text NOT NULL DEFAULT '',
  message text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_events_contact ON contact_events(contact_id);

CREATE TABLE price_unlocks (
  id bigserial PRIMARY KEY,
  token_hash text NOT NULL,
  contact_id bigint NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  course_id bigint REFERENCES courses(id) ON DELETE CASCADE, -- NULL = tutti i corsi
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_unlocks_token ON price_unlocks(token_hash);

-- Iscrizioni / accessi
CREATE TABLE enrollments (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'purchase', 'migration')),
  order_id bigint,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX enrollments_user ON enrollments(user_id);

CREATE TABLE lesson_progress (
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id bigint NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  completed_at timestamptz,
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE certificates (
  id bigserial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'issued', 'revoked')),
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);

-- Vendite (gestionale interno, NON fatturazione elettronica)
CREATE TABLE orders (
  id bigserial PRIMARY KEY,
  contact_id bigint REFERENCES contacts(id) ON DELETE SET NULL,
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  course_id bigint NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  list_price_cents integer,
  agreed_price_cents integer NOT NULL,
  discount_note text NOT NULL DEFAULT '',
  method text NOT NULL DEFAULT 'bonifico',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'refunded', 'cancelled')),
  payment_link text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  access_granted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id bigserial PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('payment', 'refund')),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  method text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now()
);

-- Calendario call
CREATE TABLE availability_rules (
  id bigserial PRIMARY KEY,
  weekday integer NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = domenica
  start_time text NOT NULL, -- HH:MM ora italiana
  end_time text NOT NULL
);

CREATE TABLE blackout_days (
  day date PRIMARY KEY,
  reason text NOT NULL DEFAULT ''
);

CREATE TABLE bookings (
  id bigserial PRIMARY KEY,
  contact_id bigint REFERENCES contacts(id) ON DELETE SET NULL,
  course_id bigint REFERENCES courses(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'done')),
  mode text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  outcome text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- Nessuna sovrapposizione tra prenotazioni attive (garantito dal database)
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&) WHERE (status <> 'cancelled')
);

-- Landing page
CREATE TABLE landings (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  template text NOT NULL DEFAULT 'elegante' CHECK (template IN ('elegante', 'essenziale', 'evidenza')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'disabled')),
  course_id bigint REFERENCES courses(id) ON DELETE SET NULL,
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}',
  cover_file_id bigint REFERENCES files(id) ON DELETE SET NULL,
  -- Riservati come i prezzi dei corsi
  promo_price_cents integer,
  promo_ends_at timestamptz,
  views integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE email_outbox (
  id bigserial PRIMARY KEY,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'not_sent',
  created_at timestamptz NOT NULL DEFAULT now()
);
