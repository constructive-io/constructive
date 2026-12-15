-- A realtime module for the simple-pets database, registered the way the
-- generated one is (metaschema_modules_public.realtime_module and its private
-- schema), with a minimal runtime. It keeps the listener node lifecycle of the
-- generated functions (constructive-db's realtime_module generator):
-- touch_listener upserts the node, drain_changes refuses an unknown node, and
-- cleanup_ephemeral deletes the node. There are no sources, so drains return
-- no changes.
CREATE SCHEMA "simple-pets-realtime-private";
CREATE TABLE "simple-pets-realtime-private".listener_node (
  node_id text PRIMARY KEY,
  cursor_at timestamptz NOT NULL DEFAULT 'epoch',
  heartbeat_at timestamptz DEFAULT now()
);
CREATE FUNCTION "simple-pets-realtime-private".touch_listener(node_id text) RETURNS void AS $$
  INSERT INTO "simple-pets-realtime-private".listener_node (node_id) VALUES (touch_listener.node_id)
  ON CONFLICT ON CONSTRAINT listener_node_pkey DO UPDATE SET heartbeat_at = now();
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "simple-pets-realtime-private".drain_changes(node_id text, batch_limit integer) RETURNS SETOF jsonb AS $$
BEGIN
  PERFORM 1 FROM "simple-pets-realtime-private".listener_node AS ln WHERE ln.node_id = drain_changes.node_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown listener node: %', drain_changes.node_id;
  END IF;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;
CREATE FUNCTION "simple-pets-realtime-private".advance_cursor(node_id text, cursor_at timestamptz) RETURNS void AS $$
  UPDATE "simple-pets-realtime-private".listener_node AS ln SET cursor_at = greatest(ln.cursor_at, advance_cursor.cursor_at)
  WHERE ln.node_id = advance_cursor.node_id;
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "simple-pets-realtime-private".cleanup_ephemeral(node_id text) RETURNS void AS $$
  DELETE FROM "simple-pets-realtime-private".listener_node AS ln WHERE ln.node_id = cleanup_ephemeral.node_id;
$$ LANGUAGE sql VOLATILE SECURITY DEFINER;
CREATE FUNCTION "simple-pets-realtime-private".runtime_sources() RETURNS SETOF jsonb AS $$
  SELECT NULL::jsonb WHERE false;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

SET session_replication_role TO replica;
INSERT INTO metaschema_public.schema (id, database_id, name, schema_name, is_public)
VALUES ('6dba0003-0000-4000-8000-000000000001', '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', 'realtime_private', 'simple-pets-realtime-private', false);
INSERT INTO metaschema_modules_public.realtime_module (database_id, private_schema_id)
VALUES ('80a2eaaf-f77e-4bfe-8506-df929ef1b8d9', '6dba0003-0000-4000-8000-000000000001');
SET session_replication_role TO DEFAULT;
