-- Minimal realtime fixture for testing listener registration and cleanup.
-- It has no event sources, so registered listeners receive no changes.
CREATE SCHEMA "example_realtime";
CREATE TABLE "example_realtime".listener_node (
  node_id text PRIMARY KEY,
  cursor_at timestamptz NOT NULL DEFAULT 'epoch',
  heartbeat_at timestamptz DEFAULT now()
);
CREATE FUNCTION "example_realtime".touch_listener(node_id text) RETURNS void AS $$
  INSERT INTO "example_realtime".listener_node (node_id) VALUES (touch_listener.node_id)
  ON CONFLICT ON CONSTRAINT listener_node_pkey DO UPDATE SET heartbeat_at = now();
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "example_realtime".drain_changes(node_id text, batch_limit integer) RETURNS SETOF jsonb AS $$
BEGIN
  PERFORM 1 FROM "example_realtime".listener_node AS ln WHERE ln.node_id = drain_changes.node_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown listener node: %', drain_changes.node_id;
  END IF;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;
CREATE FUNCTION "example_realtime".advance_cursor(node_id text, cursor_at timestamptz) RETURNS void AS $$
  UPDATE "example_realtime".listener_node AS ln SET cursor_at = greatest(ln.cursor_at, advance_cursor.cursor_at)
  WHERE ln.node_id = advance_cursor.node_id;
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "example_realtime".cleanup_ephemeral(node_id text) RETURNS void AS $$
  DELETE FROM "example_realtime".listener_node AS ln WHERE ln.node_id = cleanup_ephemeral.node_id;
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "example_realtime".runtime_sources() RETURNS SETOF jsonb AS $$
  SELECT NULL::jsonb WHERE false;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

SET session_replication_role TO replica;
INSERT INTO metaschema_public.schema (id, database_id, name, schema_name, is_public)
VALUES ('6dba0003-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', 'realtime_private', 'example_realtime', false);
INSERT INTO metaschema_modules_public.realtime_module (database_id, private_schema_id)
VALUES ('80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', '6dba0003-0000-4000-8000-000000000001');
SET session_replication_role TO DEFAULT;
