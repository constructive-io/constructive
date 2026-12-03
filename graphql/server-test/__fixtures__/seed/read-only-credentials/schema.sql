-- Read-only credentials fixture: replaces the auth-cookie stand-in's
-- `authenticate` so that two API keys of the same user authenticate, one
-- `full_access` and one `read_only`, and a test can tell whether the server
-- keeps the read_only key from writing.
--
-- Compose after auth-cookie/schema.sql and csrf-rest-routes/schema.sql.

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
    CASE token_str
      WHEN 'read-only-key' THEN 'aaaaaaaa-0000-4000-8000-000000000004'
      ELSE 'aaaaaaaa-0000-4000-8000-000000000003'
    END::uuid,
    'bbbbbbbb-0000-4000-8000-000000000002'::uuid,
    NULL::uuid,
    CASE token_str WHEN 'read-only-key' THEN 'read_only' ELSE 'full_access' END,
    'api_key'::text,
    NULL::uuid,
    NULL::uuid,
    NULL::uuid,
    NULL::text
  WHERE token_str IN ('full-access-key', 'read-only-key');
$$ LANGUAGE sql STABLE;
