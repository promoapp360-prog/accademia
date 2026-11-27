-- Calendario call gestito da Mariangela: orari straordinari per data e orari chiusi

CREATE TABLE availability_extra (
  id bigserial PRIMARY KEY,
  day date NOT NULL,
  start_time text NOT NULL, -- HH:MM ora italiana
  end_time text NOT NULL
);
CREATE INDEX availability_extra_day ON availability_extra(day);

CREATE TABLE slot_blocks (
  id bigserial PRIMARY KEY,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '',
  CHECK (ends_at > starts_at)
);
CREATE INDEX slot_blocks_range ON slot_blocks(starts_at);
