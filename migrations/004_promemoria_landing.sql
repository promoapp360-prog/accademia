-- Promemoria e annullamento online delle call, clic sulle landing

ALTER TABLE bookings ADD COLUMN reminder_sent_at timestamptz;
ALTER TABLE bookings ADD COLUMN cancel_token text;
CREATE UNIQUE INDEX bookings_cancel_token ON bookings(cancel_token) WHERE cancel_token IS NOT NULL;

ALTER TABLE landings ADD COLUMN clicks jsonb NOT NULL DEFAULT '{}';
