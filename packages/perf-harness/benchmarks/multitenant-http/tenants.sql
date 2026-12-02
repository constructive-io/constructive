-- Seed the same compiled Host routing structures exercised by server-test's scoped fixture.
-- Run only through fixture.mjs in its new pgsql-test database.
DO $fixture$
DECLARE
  n integer;
  tenant text;
  host_name text;
  db_id uuid;
  api uuid;
  ns uuid;
  domain_id uuid;
BEGIN
  FOR n IN 1..TENANT_COUNT LOOP
    tenant := 'cperf_' || n;
    host_name := 'tenant-' || n || '.perf.test';
    db_id := md5(tenant || ':database')::uuid;
    api := md5(tenant || ':api')::uuid;
    ns := md5(tenant || ':schema')::uuid;
    domain_id := md5(tenant || ':domain')::uuid;
    EXECUTE format('CREATE SCHEMA %I', tenant);
    EXECUTE format('CREATE TABLE %I.marker (id integer PRIMARY KEY, tenant text NOT NULL)', tenant);
    EXECUTE format('INSERT INTO %I.marker VALUES (1, %L)', tenant, host_name);
    EXECUTE format('CREATE FUNCTION %I.tenant_marker() RETURNS text LANGUAGE sql STABLE AS %L',
      tenant, format('SELECT tenant FROM %I.marker WHERE id = 1', tenant));
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO anonymous', tenant);
    EXECUTE format('GRANT SELECT ON %I.marker TO anonymous', tenant);

    INSERT INTO metaschema_public.database (id, name, hash) VALUES (db_id, tenant, db_id);
    INSERT INTO metaschema_public.schema (id, database_id, name, schema_name, is_public)
      VALUES (ns, db_id, tenant, tenant, true);
    INSERT INTO routing_public.apis (id, database_id, name, dbname, role_name, anon_role, is_published)
      VALUES (api, db_id, tenant, current_database(), 'authenticated', 'anonymous', true);
    INSERT INTO routing_public.api_schemas (id, database_id, schema_id, api_id)
      VALUES (ns, db_id, ns, api);
    INSERT INTO catalog_private.apis (id, owner_scope, owner_key, is_visible, database_id, name, dbname, role_name, anon_role, config)
      VALUES (api, 'database', db_id, true, db_id, tenant, current_database(), 'authenticated', 'anonymous', '{"is_public":true}')
      ON CONFLICT (id) DO UPDATE SET config = excluded.config;
    INSERT INTO routing_public.domains (id, database_id, hostname, managed, is_wildcard, verification_status, tls_status, is_published)
      VALUES (domain_id, db_id, host_name, false, false, 'verified', 'ready', true);
    INSERT INTO routing_public.routes (id, database_id, domain_id, target_api_id, path, priority, is_active)
      VALUES (api, db_id, domain_id, api, '/', 0, true);
    INSERT INTO routing_public.hostname_bindings (id, hostname, domain_id, is_wildcard, managed, verification_status, tls_status, updated_at)
      VALUES (md5(domain_id::text || '|' || host_name)::uuid, host_name, domain_id, false, false, 'verified', 'ready', now());
    INSERT INTO routing_public.route_bindings (id, domain_id, target_api_id, path, priority, is_active, updated_at)
      VALUES (api, domain_id, api, '/', 0, true, now());
  END LOOP;
END
$fixture$;
