CREATE EXTENSION IF NOT EXISTS pg_textsearch;
CREATE SCHEMA app;
CREATE TABLE app.docs (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL
);
CREATE INDEX docs_body_bm25 ON app.docs USING bm25(body) WITH (text_config='english');
CREATE INDEX docs_title_btree ON app.docs (title);
INSERT INTO app.docs (title, body) VALUES ('alpha', 'alpha beta gamma');
