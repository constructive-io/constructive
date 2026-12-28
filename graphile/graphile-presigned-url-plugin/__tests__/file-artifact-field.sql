CREATE SCHEMA artifact_test;
GRANT USAGE ON SCHEMA artifact_test TO authenticated;

CREATE TABLE artifact_test.files (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  key text NOT NULL
);
COMMENT ON TABLE artifact_test.files IS
  E'@hasArtifacts {"artifactsTable": "files_artifacts", "parentFk": "files_id", "parentPk": "id"}';

CREATE TYPE artifact_test.artifact_status AS ENUM ('pending', 'ready', 'failed');

CREATE TABLE artifact_test.files_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  files_id uuid NOT NULL REFERENCES artifact_test.files (id) ON DELETE CASCADE,
  kind text NOT NULL,
  name text NOT NULL DEFAULT '',
  lang_code text NOT NULL,
  status artifact_test.artifact_status NOT NULL,
  content text,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  UNIQUE (files_id, kind, name, lang_code)
);

CREATE TABLE artifact_test.notes (
  id uuid PRIMARY KEY,
  title text NOT NULL
);

ALTER TABLE artifact_test.files_artifacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON artifact_test.files_artifacts FOR SELECT TO authenticated USING (NOT hidden);
GRANT SELECT ON ALL TABLES IN SCHEMA artifact_test TO authenticated;

INSERT INTO artifact_test.files (id, owner_id, key) VALUES
  ('00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'a-dog.png'),
  ('00000000-0000-0000-0000-000000000002', gen_random_uuid(), 'b-sheet.xlsx'),
  ('00000000-0000-0000-0000-000000000003', gen_random_uuid(), 'c-empty.bin');

INSERT INTO artifact_test.files_artifacts (files_id, kind, name, lang_code, status, content, hidden, created_at) VALUES
  ('00000000-0000-0000-0000-000000000001', 'description', '', 'french', 'ready', 'Un chien', false, '2026-01-02'),
  ('00000000-0000-0000-0000-000000000001', 'description', '', 'english', 'ready', 'A dog', false, '2026-01-01'),
  ('00000000-0000-0000-0000-000000000001', 'ocr', '', 'english', 'pending', NULL, false, '2026-01-01'),
  ('00000000-0000-0000-0000-000000000001', 'summary', '', 'english', 'ready', 'secret', true, '2026-01-01'),
  ('00000000-0000-0000-0000-000000000002', 'description', '', 'english', 'ready', 'A sheet', false, '2026-01-01'),
  ('00000000-0000-0000-0000-000000000002', 'table_schema', 'Costs', 'simple', 'ready', 'costs', false, '2026-01-01');
