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

-- ─── Step-up proof stand-in ──────────────────────────────────────────────────
-- The signed-in fixture session carries a session id so the plugin's stamp
-- has a caller session to name. The stand-in procedure records the method and
-- the claims the request lane supplies; it does not take a session argument.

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
    'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
    'bbbbbbbb-0000-4000-8000-000000000002'::uuid,
    'cccccccc-0000-4000-8000-000000000002'::uuid,
    'full'::text,
    'session'::text,
    NULL::uuid,
    NULL::uuid,
    NULL::uuid,
    NULL::text
  WHERE token_str = 'session-token';
$$ LANGUAGE sql STABLE;

CREATE TABLE "simple-pets-auth-private".stamped_proofs (
  id serial PRIMARY KEY,
  method text NOT NULL,
  user_id uuid,
  session_id uuid,
  principal_id uuid,
  origin text
);
GRANT SELECT, INSERT, DELETE ON "simple-pets-auth-private".stamped_proofs TO administrator, authenticated, anonymous;
GRANT USAGE ON SEQUENCE "simple-pets-auth-private".stamped_proofs_id_seq TO administrator, authenticated, anonymous;

CREATE FUNCTION "simple-pets-auth-private".stamp_session_proof(method text)
RETURNS boolean AS $$
DECLARE
  v_user_id uuid := nullif(current_setting('jwt.claims.user_id', true), '')::uuid;
  v_session_id uuid := nullif(current_setting('jwt.claims.session_id', true), '')::uuid;
BEGIN
  IF v_user_id IS NULL OR v_session_id IS NULL THEN
    RAISE EXCEPTION 'STEP_UP_SESSION_INVALID' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO "simple-pets-auth-private".stamped_proofs (method, user_id, session_id, principal_id, origin)
  VALUES (
    stamp_session_proof.method,
    v_user_id,
    v_session_id,
    nullif(current_setting('jwt.claims.principal_id', true), '')::uuid,
    nullif(current_setting('jwt.claims.origin', true), '')
  );
  RETURN true;
END;
$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER;

-- ─── Metaschema registration ─────────────────────────────────────────────────

SET session_replication_role TO replica;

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
   '6dba0001-0000-4000-8000-000000000001', '6dba0001-0000-4000-8000-000000000001', 'identity_providers')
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
