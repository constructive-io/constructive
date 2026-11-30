-- Verify semantic-crm:crm_graph to pg

DO $$
BEGIN
  IF (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'semantic_crm' AND c.relname IN ('memberships', 'contacts', 'companies', 'contact_companies')
        AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION 'CRM source tables must use RLS';
  END IF;
  IF (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'semantic_crm' AND c.relname IN ('nodes', 'edges')
        AND c.reloptions @> ARRAY['security_invoker=true']) <> 2 THEN
    RAISE EXCEPTION 'CRM projections must use caller permissions';
  END IF;
  IF NOT has_table_privilege('authenticated', 'semantic_crm.edges', 'SELECT')
      OR has_table_privilege('authenticated', 'semantic_crm.contact_companies', 'INSERT') THEN
    RAISE EXCEPTION 'The graph role must be read-only';
  END IF;
END
$$;
