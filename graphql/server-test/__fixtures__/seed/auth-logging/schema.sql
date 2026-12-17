-- Auth-logging fixture: realistic auth procedures exercising public
-- `errors.raise_error`-style P0001 refusals (`INVITE_NOT_FOUND`,
-- `EMAIL_NOT_VERIFIED`, `INVALID_TOKEN`), successful auth with/without cookies,
-- internal PG failures (`42P01`), and `authenticate` returning 0 rows
-- (`UNAUTHENTICATED`), all through the real GraphQL server.
--
-- Compose after app-schemas/simple-pets/schema.sql and scoped/test-data.sql.

CREATE SCHEMA "simple-pets-auth-private";
GRANT USAGE ON SCHEMA "simple-pets-auth-private" TO administrator, authenticated, anonymous;

CREATE FUNCTION "simple-pets-auth-private".authenticate(token_str text)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  session_id uuid,
  access_level text,
  kind text,
  principal_id uuid,
  root_session_id uuid,
  parent_session_id uuid,
  intent text
) AS $$
  SELECT
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'bbbbbbbb-0000-4000-8000-000000000002'::uuid,
    NULL::uuid,
    'full'::text,
    'session'::text,
    NULL::uuid,
    NULL::uuid,
    NULL::uuid,
    NULL::text
  WHERE token_str = 'session-token';
$$ LANGUAGE sql STABLE;

CREATE TYPE "simple-pets-public".auth_token AS (
  access_token text
);

CREATE FUNCTION "simple-pets-public".sign_up(email text, password text, invite_token text DEFAULT NULL)
RETURNS "simple-pets-public".auth_token AS $$
BEGIN
  IF invite_token = 'bad-room-invite' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND'
      USING ERRCODE = 'P0001',
            DETAIL = jsonb_build_object('code', 'INVITE_NOT_FOUND', 'class', 'public', 'context', '{}'::jsonb)::text;
  END IF;
  RETURN ROW('session-token')::"simple-pets-public".auth_token;
END;
$$ LANGUAGE plpgsql VOLATILE;

CREATE FUNCTION "simple-pets-public".sign_in(email text, password text)
RETURNS "simple-pets-public".auth_token AS $$
BEGIN
  IF email = 'unverified@example.com' THEN
    RAISE EXCEPTION 'EMAIL_NOT_VERIFIED'
      USING ERRCODE = 'P0001',
            DETAIL = jsonb_build_object('code', 'EMAIL_NOT_VERIFIED', 'class', 'public', 'context', '{}'::jsonb)::text;
  END IF;
  IF email = 'broken@example.com' THEN
    EXECUTE 'SELECT 1 FROM "simple-pets-auth-private".nonexistent_internal_table';
  END IF;
  RETURN ROW('session-token')::"simple-pets-public".auth_token;
END;
$$ LANGUAGE plpgsql VOLATILE;

CREATE FUNCTION "simple-pets-public".verify_email(token text)
RETURNS boolean AS $$
BEGIN
  IF token = 'expired-verify-token' THEN
    RAISE EXCEPTION 'INVALID_TOKEN'
      USING ERRCODE = 'P0001',
            DETAIL = jsonb_build_object('code', 'INVALID_TOKEN', 'class', 'public', 'context', '{}'::jsonb)::text;
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- ─── Metaschema registration ─────────────────────────────────────────────────

SET session_replication_role TO replica;

INSERT INTO metaschema_public.schema (id, database_id, name, schema_name, is_public)
VALUES
  ('6dba0001-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', 'auth_private', 'simple-pets-auth-private', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO metaschema_public.function (id, database_id, schema_id, name)
VALUES
  ('6dba0002-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', '6dba0001-0000-4000-8000-000000000001', 'authenticate')
ON CONFLICT (id) DO NOTHING;

INSERT INTO routing_public.rls_settings
  (id, database_id, authenticate_schema_id, authenticate_function_id, authenticate_strict_function_id)
VALUES
  ('6dba0003-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9',
   '6dba0001-0000-4000-8000-000000000001', '6dba0002-0000-4000-8000-000000000001', '6dba0002-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

SET session_replication_role TO DEFAULT;
