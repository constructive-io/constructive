-- Verify semantic-crm:demo_records to pg

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM semantic_crm.companies
      WHERE entity_id = 'atlas' AND id = 'lab' AND restricted)
    OR (SELECT count(*) FROM semantic_crm.contact_companies
      WHERE entity_id = 'atlas' AND company_id = 'lab' AND is_current
        AND contact_id IN ('alice', 'devon')) <> 2 THEN
    RAISE EXCEPTION 'Expected a restricted two-hop path in the demo data';
  END IF;
END
$$;
