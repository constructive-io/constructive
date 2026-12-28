-- A role with column-level grants:
--   SELECT: id, email, title, body, note, locked (no secret)
--   INSERT: email, title, body, note (no id, locked, secret)
--   UPDATE: title, note (no id, email, body, locked, secret)
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;

CREATE SCHEMA bulk_grants;

CREATE TABLE bulk_grants.notes (
  id serial PRIMARY KEY,
  email text UNIQUE,
  title text NOT NULL,
  body text,
  note text,
  locked boolean NOT NULL DEFAULT false,
  secret text DEFAULT 'hidden'
);

COMMENT ON TABLE bulk_grants.notes IS E'@behavior +bulkInsert +bulkUpsert';
COMMENT ON COLUMN bulk_grants.notes.locked IS E'@behavior -insert -update';

GRANT USAGE ON SCHEMA bulk_grants TO authenticated;
GRANT SELECT (id, email, title, body, note, locked) ON bulk_grants.notes TO authenticated;
GRANT INSERT (email, title, body, note) ON bulk_grants.notes TO authenticated;
GRANT UPDATE (title, note) ON bulk_grants.notes TO authenticated;
GRANT USAGE ON SEQUENCE bulk_grants.notes_id_seq TO authenticated;
