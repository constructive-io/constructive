-- Revert semantic-crm:demo_records from pg

DELETE FROM semantic_crm.contact_companies
  WHERE (entity_id, contact_id, company_id) IN (
    ('atlas', 'alice', 'fieldwork'), ('atlas', 'kai', 'fieldwork'), ('atlas', 'alice', 'lab'),
    ('atlas', 'devon', 'lab'), ('atlas', 'alice', 'old-office'), ('beacon', 'alice', 'fieldwork')
  );
DELETE FROM semantic_crm.companies WHERE (entity_id, id) IN (
  ('atlas', 'fieldwork'), ('atlas', 'lab'), ('atlas', 'old-office'), ('beacon', 'fieldwork')
);
DELETE FROM semantic_crm.contacts WHERE (entity_id, id) IN (
  ('atlas', 'alice'), ('atlas', 'kai'), ('atlas', 'devon'), ('beacon', 'alice')
);
DELETE FROM semantic_crm.memberships WHERE (actor_id, entity_id) IN (
  ('member', 'atlas'), ('lead', 'atlas'), ('guest', 'beacon')
);
