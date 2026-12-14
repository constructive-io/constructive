-- Deploy semantic-crm:demo_records to pg

INSERT INTO semantic_crm.memberships VALUES
  ('member', 'atlas', false),
  ('lead', 'atlas', true),
  ('guest', 'beacon', false);

INSERT INTO semantic_crm.contacts (entity_id, id, first_name, last_name) VALUES
  ('atlas', 'alice', 'Alice', 'Chen'),
  ('atlas', 'kai', 'Kai', 'Reed'),
  ('atlas', 'devon', 'Devon', 'Vale'),
  ('beacon', 'alice', 'Alice', 'Diaz');

INSERT INTO semantic_crm.companies (entity_id, id, name, restricted) VALUES
  ('atlas', 'fieldwork', 'Fieldwork Studio', false),
  ('atlas', 'lab', 'Signal Lab', true),
  ('atlas', 'old-office', 'Old Office', false),
  ('beacon', 'fieldwork', 'Beacon Works', false);

INSERT INTO semantic_crm.contact_companies VALUES
  ('atlas', 'alice', 'fieldwork', true),
  ('atlas', 'kai', 'fieldwork', true),
  ('atlas', 'alice', 'lab', true),
  ('atlas', 'devon', 'lab', true),
  ('atlas', 'alice', 'old-office', false),
  ('beacon', 'alice', 'fieldwork', true);
