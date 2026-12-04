CREATE SCHEMA app;
CREATE TABLE app.docs (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL
);
CREATE INDEX docs_title_btree ON app.docs (title);
INSERT INTO app.docs (title, body) VALUES ('alpha', 'alpha beta gamma');
