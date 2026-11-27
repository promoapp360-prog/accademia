-- Note interne sulle allieve, visitatrici uniche delle landing

CREATE TABLE user_notes (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_notes_user ON user_notes(user_id);

ALTER TABLE landings ADD COLUMN unique_views integer NOT NULL DEFAULT 0;
