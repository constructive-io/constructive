-- Compose after auth-cookie/schema.sql, which provides sign_in and sign_up.
-- Every stand-in records its call in gated_calls, so a suite can tell a
-- refused request from one that ran.

CREATE TABLE "simple-pets-auth-private".app_settings_auth (
  cookie_secure boolean NOT NULL DEFAULT false,
  cookie_samesite text NOT NULL DEFAULT 'strict',
  cookie_domain text,
  cookie_httponly boolean NOT NULL DEFAULT true,
  cookie_max_age interval,
  cookie_path text NOT NULL DEFAULT '/',
  remember_me_duration interval,
  enable_captcha boolean NOT NULL DEFAULT false,
  captcha_site_key text
);
GRANT SELECT ON "simple-pets-auth-private".app_settings_auth TO administrator, authenticated, anonymous;

INSERT INTO "simple-pets-auth-private".app_settings_auth (enable_captcha, captcha_site_key)
VALUES (true, 'site-key');

-- The same row as the server's login-only reader hands it out.
CREATE FUNCTION "simple-pets-auth-private".app_settings_auth_request_policy()
RETURNS jsonb AS $$
  SELECT jsonb_build_object(
    'cookie_secure', cookie_secure,
    'cookie_samesite', cookie_samesite,
    'cookie_domain', cookie_domain,
    'cookie_httponly', cookie_httponly,
    'cookie_max_age_seconds', extract(epoch FROM cookie_max_age)::int,
    'cookie_path', cookie_path,
    'remember_me_duration_seconds', extract(epoch FROM remember_me_duration)::int,
    'enable_captcha', enable_captcha,
    'captcha_site_key', captcha_site_key
  )
  FROM "simple-pets-auth-private".app_settings_auth
  LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE TABLE "simple-pets-auth-private".gated_calls (
  id serial PRIMARY KEY,
  name text NOT NULL
);
GRANT SELECT, INSERT, DELETE ON "simple-pets-auth-private".gated_calls TO administrator, authenticated, anonymous;
GRANT USAGE ON SEQUENCE "simple-pets-auth-private".gated_calls_id_seq TO administrator, authenticated, anonymous;

-- sign_up replaces the auth-cookie stand-in so that it records its call.

CREATE OR REPLACE FUNCTION "simple-pets-public".sign_up(email text, password text)
RETURNS "simple-pets-public".auth_token AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('sign_up');
  SELECT ROW('session-token')::"simple-pets-public".auth_token;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".forgot_password(email text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('forgot_password');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".request_magic_link(email text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('request_magic_link');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".send_sms_otp(phone text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('send_sms_otp');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".send_verification_email(email text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('send_verification_email');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".sign_up_magic_link(token text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('sign_up_magic_link');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".sign_up_sms(phone text, code text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('sign_up_sms');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".reset_password(role_id uuid, reset_token text, new_password text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('reset_password');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".verify_email(email_id uuid, token text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('verify_email');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".sign_in_sms_otp(phone text, code text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('sign_in_sms_otp');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".sign_in_magic_link(token text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('sign_in_magic_link');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

CREATE FUNCTION "simple-pets-public".send_mfa_challenge_code(user_id uuid, mfa_challenge_token text, mfa_method text)
RETURNS boolean AS $$
  INSERT INTO "simple-pets-auth-private".gated_calls (name) VALUES ('send_mfa_challenge_code');
  SELECT true;
$$ LANGUAGE sql VOLATILE;

-- ─── Step-up proof (real grants and procedure body) ──────────────────────────
-- The platform service role must exist before generated grants name it, as in
-- constructive-db's bootstrap. Concurrent seeders can race, so ignore a
-- duplicate role just as pgpm's bootstrap does.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'platform_service') THEN
    BEGIN
      CREATE ROLE platform_service NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
    EXCEPTION
      WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END
$$;

CREATE SCHEMA constructive_auth_private;
GRANT USAGE ON SCHEMA constructive_auth_private TO anonymous, authenticated, administrator;

CREATE TABLE constructive_auth_private.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  origin origin,
  expires_at timestamptz NOT NULL,
  proofs jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE constructive_auth_private.session_credentials (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES constructive_auth_private.sessions (id),
  token text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'session',
  principal_id uuid
);

CREATE TABLE constructive_auth_private.step_up_methods (
  method text PRIMARY KEY,
  attributes text[] NOT NULL DEFAULT '{}',
  server_verified boolean NOT NULL DEFAULT false
);

INSERT INTO constructive_auth_private.step_up_methods (method, attributes, server_verified)
VALUES
  ('turnstile', ARRAY['human'], true),
  ('password', ARRAY['fresh_auth'], false),
  ('totp', ARRAY['fresh_auth'], false);

-- One session per test so committed server writes cannot leak across tests.
INSERT INTO constructive_auth_private.sessions (id, user_id, origin, expires_at)
VALUES
  ('cccccccc-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000003', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000004', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000005', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000006', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000007', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000008', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('cccccccc-0000-4000-8000-000000000009', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z'),
  ('dddddddd-0000-4000-8000-000000000003', 'bbbbbbbb-0000-4000-8000-000000000002', NULL, '2099-01-01T00:00:00Z'),
  ('eeeeeeee-0000-4000-8000-000000000004', 'bbbbbbbb-0000-4000-8000-000000000002', 'https://example.com', '2099-01-01T00:00:00Z');

INSERT INTO constructive_auth_private.session_credentials (id, session_id, token, kind, principal_id)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000002', 'session-token', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'cccccccc-0000-4000-8000-000000000003', 'invalid-token-session', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'cccccccc-0000-4000-8000-000000000004', 'replay-token-session', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000005', 'cccccccc-0000-4000-8000-000000000005', 'unknown-method-session', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000006', 'cccccccc-0000-4000-8000-000000000006', 'testing-key-session', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000007', 'cccccccc-0000-4000-8000-000000000007', 'alias-session-token', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000008', 'cccccccc-0000-4000-8000-000000000008', 'sql-session-token', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000009', 'cccccccc-0000-4000-8000-000000000009', 'other-session-token', 'session', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000010', 'dddddddd-0000-4000-8000-000000000003', 'api-key-token', 'api_key', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000011', 'eeeeeeee-0000-4000-8000-000000000004', 'principal-token', 'session', '99999999-0000-4000-8000-000000000001');

CREATE TABLE constructive_auth_private.proof_audit (
  id serial PRIMARY KEY,
  session_id uuid NOT NULL,
  login name NOT NULL,
  user_id text,
  principal_id text,
  origin text
);

CREATE FUNCTION constructive_auth_private.proof_audit_tg()
RETURNS trigger AS $$
BEGIN
  IF NEW.proofs IS DISTINCT FROM OLD.proofs THEN
    INSERT INTO constructive_auth_private.proof_audit (session_id, login, user_id, principal_id, origin)
    VALUES (
      NEW.id,
      session_user,
      current_setting('jwt.claims.user_id', true),
      current_setting('jwt.claims.principal_id', true),
      current_setting('jwt.claims.origin', true)
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sessions_proof_audit_tg
  AFTER UPDATE ON constructive_auth_private.sessions
  FOR EACH ROW EXECUTE FUNCTION constructive_auth_private.proof_audit_tg();

CREATE OR REPLACE FUNCTION "simple-pets-auth-private".authenticate(token_str text)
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
    sc.id,
    s.user_id,
    s.id,
    'full'::text,
    sc.kind,
    sc.principal_id,
    NULL::uuid,
    NULL::uuid,
    NULL::text
  FROM constructive_auth_private.session_credentials AS sc
  JOIN constructive_auth_private.sessions AS s ON s.id = sc.session_id
  WHERE sc.token = token_str;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Verbatim body from constructive-db's generated stamp_session_proof
-- (constructive-planning#2657), with the regenerated IS DISTINCT FROM guard.
CREATE FUNCTION constructive_auth_private.stamp_session_proof(
  IN method text
) RETURNS boolean AS $$DECLARE
  v_session constructive_auth_private.sessions;
  v_session_id uuid;
  v_credential constructive_auth_private.session_credentials;
  v_method constructive_auth_private.step_up_methods;
BEGIN
  v_session_id := jwt_private.current_session_id();
  SELECT * INTO v_session
      FROM constructive_auth_private.sessions AS sess
  WHERE
    sess.id = v_session_id
    AND CASE sess.origin IS NULL 
    WHEN true THEN jwt_public.current_origin() IS NULL 
    ELSE sess.origin = jwt_public.current_origin() 
  END;
  IF NOT (found) THEN
      PERFORM errors.raise_error('STEP_UP_SESSION_INVALID', '{}', 'public');
  END IF;
  SELECT * INTO v_credential
      FROM constructive_auth_private.session_credentials AS sc
  WHERE
    sc.session_id = v_session_id;
  IF NOT (found) THEN
      PERFORM errors.raise_error('STEP_UP_SESSION_INVALID', '{}', 'public');
  END IF;
  IF v_credential.kind = 'api_key' THEN
      PERFORM errors.raise_error('FORBIDDEN', jsonb_build_object('reason', 'api_key_session'), 'public');
  END IF;
  IF jwt_public.current_principal_id() IS DISTINCT FROM jwt_public.current_user_id() THEN
      PERFORM errors.raise_error('FORBIDDEN', jsonb_build_object('reason', 'principal_caller'), 'public');
  END IF;
  SELECT * INTO v_method
      FROM constructive_auth_private.step_up_methods AS m
  WHERE
    m.method = stamp_session_proof.method;
  IF NOT (found) THEN
      PERFORM errors.raise_error('STEP_UP_INVALID_TYPE', jsonb_build_object('method', stamp_session_proof.method), 'public');
  END IF;
  IF NOT (v_method.server_verified) THEN
      PERFORM errors.raise_error('STEP_UP_INVALID_TYPE', jsonb_build_object('method', stamp_session_proof.method), 'public');
  END IF;
  UPDATE constructive_auth_private.sessions AS sess SET proofs = proofs || jsonb_build_object(stamp_session_proof.method, now()) WHERE sess.id = v_session_id
    AND CASE sess.origin IS NULL 
    WHEN true THEN jwt_public.current_origin() IS NULL 
    ELSE sess.origin = jwt_public.current_origin() 
  END RETURNING * INTO v_session;
  IF NOT (found) THEN
      PERFORM errors.raise_error('STEP_UP_SESSION_INVALID', '{}', 'public');
  END IF;
  RETURN true;
END$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER;

-- The generator's two grants: platform_service only.
GRANT EXECUTE ON FUNCTION constructive_auth_private.stamp_session_proof TO platform_service;
REVOKE EXECUTE ON FUNCTION constructive_auth_private.stamp_session_proof FROM PUBLIC, anonymous, authenticated, authenticated_client RESTRICT;

-- The server's login-only readers in the fixture auth module (as generated).
GRANT EXECUTE ON FUNCTION "simple-pets-auth-private".app_settings_auth_request_policy() TO platform_service;
GRANT EXECUTE ON FUNCTION "simple-pets-auth-private".authenticate(text) TO platform_service;

-- ─── Metaschema registration ─────────────────────────────────────────────────

SET session_replication_role TO replica;

INSERT INTO metaschema_public.schema (id, database_id, name, schema_name, is_public)
VALUES
  ('6dba0001-0000-4000-8000-000000000002', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', 'auth_private_constructive', 'constructive_auth_private', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO metaschema_public.table (id, database_id, schema_id, name)
VALUES
  ('6dba0004-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', '6dba0001-0000-4000-8000-000000000001', 'app_settings_auth')
ON CONFLICT (id) DO NOTHING;

INSERT INTO metaschema_modules_public.sessions_module
  (id, database_id, schema_id, auth_settings_table_id, auth_settings_table_name)
VALUES
  ('6dba0005-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9',
   '6dba0001-0000-4000-8000-000000000001', '6dba0004-0000-4000-8000-000000000001', 'app_settings_auth')
ON CONFLICT (id) DO NOTHING;

-- The auth surface resolves the private auth schema for server plugins.
INSERT INTO metaschema_modules_public.identity_providers_module
  (id, database_id, scope, schema_id, private_schema_id, table_name)
VALUES
  ('6dba0006-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', 'app',
   '6dba0001-0000-4000-8000-000000000001', '6dba0001-0000-4000-8000-000000000002', 'identity_providers')
ON CONFLICT (id) DO NOTHING;

INSERT INTO metaschema_modules_public.connected_accounts_module
  (id, database_id, schema_id, private_schema_id, table_name)
VALUES
  ('6dba0007-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9',
   '6dba0001-0000-4000-8000-000000000001', '6dba0001-0000-4000-8000-000000000001', 'connected_accounts')
ON CONFLICT (id) DO NOTHING;

INSERT INTO metaschema_modules_public.emails_module
  (id, database_id, schema_id, private_schema_id, table_name)
VALUES
  ('6dba0008-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9',
   '6dba0001-0000-4000-8000-000000000001', '6dba0001-0000-4000-8000-000000000001', 'emails')
ON CONFLICT (id) DO NOTHING;

SET session_replication_role TO DEFAULT;
