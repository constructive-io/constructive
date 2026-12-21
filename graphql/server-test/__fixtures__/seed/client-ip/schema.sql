-- Client-IP fixture: one query that echoes the `jwt.claims.ip_address`
-- pgSetting the server set for this transaction, so a test can see which
-- address a request was attributed to in the database.
--
-- Compose after app-schemas/simple-pets/schema.sql and scoped/test-data.sql.

CREATE FUNCTION "simple-pets-public".request_client_ip()
RETURNS text AS $$
  SELECT nullif(current_setting('jwt.claims.ip_address', true), '');
$$ LANGUAGE sql STABLE;

-- The `jwt.claims.user_id` the database sees for this request.
CREATE FUNCTION "simple-pets-public".request_user_id()
RETURNS text AS $$
  SELECT nullif(current_setting('jwt.claims.user_id', true), '');
$$ LANGUAGE sql STABLE;

-- The JIT threshold this request's session runs with (PostGraphile turns JIT
-- optimisation off for the server's connections).
CREATE FUNCTION "simple-pets-public".request_jit_optimize_above_cost()
RETURNS text AS $$
  SELECT current_setting('jit_optimize_above_cost');
$$ LANGUAGE sql STABLE;

-- Leaves a session-level `jwt.claims.user_id` on the connection the request
-- ran on, as any session-level setting (SET, set_config(..., false)) does, and
-- returns it.
CREATE FUNCTION "simple-pets-public".leave_session_claim()
RETURNS text AS $$
  SELECT set_config('jwt.claims.user_id', 'bbbbbbbb-0000-4000-8000-00000000aaaa', false);
$$ LANGUAGE sql VOLATILE;
