-- BM25 search fixture (loaded after base/setup.sql)
--
-- One table with a pg_textsearch BM25 index on `body`. `title` only has a
-- btree index, which is not a BM25 index.

CREATE EXTENSION IF NOT EXISTS pg_textsearch;

CREATE SCHEMA IF NOT EXISTS "bm25_public";

GRANT USAGE ON SCHEMA "bm25_public" TO administrator, authenticated, anonymous;

CREATE TABLE "bm25_public".notes (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  title text NOT NULL,
  body text NOT NULL
);

CREATE INDEX notes_body_bm25_idx ON "bm25_public".notes
  USING bm25(body) WITH (text_config = 'english');

CREATE INDEX notes_title_idx ON "bm25_public".notes (title);

GRANT SELECT ON "bm25_public".notes TO administrator, authenticated, anonymous;

INSERT INTO "bm25_public".notes (title, body)
VALUES
  ('Postgres search', 'BM25 ranks documents by keyword relevance inside Postgres'),
  ('Typed APIs', 'GraphQL schemas describe typed APIs for clients'),
  ('Ranking', 'Keyword relevance decides the order of search results');
