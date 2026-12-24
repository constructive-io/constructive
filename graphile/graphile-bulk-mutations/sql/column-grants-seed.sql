-- A role with column-level grants: no INSERT on id, locked or secret, no SELECT on secret.
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;

CREATE SCHEMA bulk_grants;

CREATE TABLE bulk_grants.notes (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text,
  locked boolean NOT NULL DEFAULT false,
  secret text DEFAULT 'hidden'
);

COMMENT ON TABLE bulk_grants.notes IS E'@behavior +bulkInsert';
COMMENT ON COLUMN bulk_grants.notes.locked IS E'@behavior -insert';

GRANT USAGE ON SCHEMA bulk_grants TO authenticated;
GRANT SELECT (id, title, body, locked) ON bulk_grants.notes TO authenticated;
GRANT INSERT (title, body) ON bulk_grants.notes TO authenticated;
GRANT USAGE ON SEQUENCE bulk_grants.notes_id_seq TO authenticated;
