-- Landing: programmazione automatica di accensione/spegnimento
ALTER TABLE landings ADD COLUMN IF NOT EXISTS online_from timestamptz;
ALTER TABLE landings ADD COLUMN IF NOT EXISTS online_until timestamptz;
