-- A tenant-style API schema whose column and function use an @name-tagged
-- domain from a schema the API does not expose, the way tenant schemas use the
-- `@pgpm/types` domains (email, url, origin, ...).
CREATE SCHEMA api_scalar_types;
CREATE DOMAIN api_scalar_types.email AS text CHECK (VALUE ~ '@');
COMMENT ON DOMAIN api_scalar_types.email IS E'@name constructiveInternalTypeEmail';

CREATE SCHEMA api_app;
CREATE TABLE api_app.contacts (
  id integer PRIMARY KEY,
  email api_scalar_types.email NOT NULL
);
INSERT INTO api_app.contacts VALUES (1, 'ada@example.com'), (2, 'grace@example.com');

CREATE FUNCTION api_app.contact_email(contact_id integer) RETURNS api_scalar_types.email
  LANGUAGE sql STABLE AS $$ SELECT email FROM api_app.contacts WHERE id = contact_id $$;

GRANT USAGE ON SCHEMA api_scalar_types, api_app TO anonymous;
GRANT SELECT ON api_app.contacts TO anonymous;
GRANT EXECUTE ON FUNCTION api_app.contact_email(integer) TO anonymous;

-- A real schema that the test drops from the introspection result, to simulate
-- introspection returning an incomplete catalog.
CREATE SCHEMA api_omitted;
CREATE TABLE api_omitted.notes (id integer PRIMARY KEY);
GRANT USAGE ON SCHEMA api_omitted TO anonymous;
GRANT SELECT ON api_omitted.notes TO anonymous;
