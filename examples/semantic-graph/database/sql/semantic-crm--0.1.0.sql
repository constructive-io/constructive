\echo Use "CREATE EXTENSION semantic-crm" to load this file. \quit
CREATE SCHEMA semantic_crm;

CREATE TABLE semantic_crm.memberships (
  actor_id text NOT NULL,
  entity_id text NOT NULL,
  sees_restricted boolean NOT NULL,
  PRIMARY KEY (actor_id, entity_id)
);

CREATE TABLE semantic_crm.contacts (
  entity_id text NOT NULL CHECK (entity_id ~ '^[a-z0-9-]+$'),
  id text NOT NULL CHECK (id ~ '^[a-z0-9-]+$'),
  first_name text NOT NULL,
  last_name text NOT NULL,
  restricted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (entity_id, id)
);

CREATE TABLE semantic_crm.companies (
  entity_id text NOT NULL CHECK (entity_id ~ '^[a-z0-9-]+$'),
  id text NOT NULL CHECK (id ~ '^[a-z0-9-]+$'),
  name text NOT NULL,
  restricted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (entity_id, id)
);

CREATE TABLE semantic_crm.contact_companies (
  entity_id text NOT NULL,
  contact_id text NOT NULL,
  company_id text NOT NULL,
  is_current boolean NOT NULL DEFAULT true,
  PRIMARY KEY (entity_id, contact_id, company_id),
  FOREIGN KEY(entity_id, contact_id)
    REFERENCES semantic_crm.contacts,
  FOREIGN KEY(entity_id, company_id)
    REFERENCES semantic_crm.companies
);

CREATE INDEX contact_companies_by_company ON semantic_crm.contact_companies (entity_id, company_id, contact_id) WHERE is_current;

ALTER TABLE semantic_crm.memberships 
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE semantic_crm.contacts 
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE semantic_crm.companies 
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE semantic_crm.contact_companies 
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY graph_viewer
  ON semantic_crm.memberships
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    actor_id = current_setting('semantic_crm.actor', true)
  );

CREATE POLICY graph_viewer
  ON semantic_crm.contacts
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1
    FROM semantic_crm.memberships AS m
    WHERE
      m.entity_id = contacts.entity_id
      AND (NOT (contacts.restricted)
      OR m.sees_restricted))
  );

CREATE POLICY graph_viewer
  ON semantic_crm.companies
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1
    FROM semantic_crm.memberships AS m
    WHERE
      m.entity_id = companies.entity_id
      AND (NOT (companies.restricted)
      OR m.sees_restricted))
  );

CREATE POLICY graph_viewer
  ON semantic_crm.contact_companies
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1
    FROM semantic_crm.contacts AS c
    WHERE
      (c.entity_id, c.id) = (contact_companies.entity_id, contact_companies.contact_id))
      AND EXISTS (SELECT 1
    FROM semantic_crm.companies AS o
    WHERE
      (o.entity_id, o.id) = (contact_companies.entity_id, contact_companies.company_id))
  );

CREATE VIEW semantic_crm.nodes WITH (security_invoker = 'true') AS SELECT
  (('urn:crm:' || entity_id) || ':person:') || id AS iri,
  'Person'::text AS kind,
  (first_name || ' ') || last_name AS name,
  entity_id,
  id
FROM semantic_crm.contacts
UNION
ALL
SELECT
  (('urn:crm:' || entity_id) || ':org:') || id,
  'Organization',
  name,
  entity_id,
  id
FROM semantic_crm.companies;

CREATE VIEW semantic_crm.edges WITH (security_invoker = 'true') AS SELECT
  (('urn:crm:' || link.entity_id) || ':person:') || link.contact_id AS source_iri,
  'http://schema.org/worksFor'::text AS predicate,
  (('urn:crm:' || link.entity_id) || ':org:') || link.company_id AS target_iri
FROM semantic_crm.contact_companies AS link
WHERE
  link.is_current;

GRANT USAGE ON SCHEMA semantic_crm TO authenticated;

GRANT SELECT ON semantic_crm.memberships, semantic_crm.contacts, semantic_crm.companies, semantic_crm.contact_companies, semantic_crm.nodes, semantic_crm.edges TO authenticated;

INSERT INTO semantic_crm.memberships VALUES
  ('member', 'atlas', false),
  ('lead', 'atlas', true),
  ('guest', 'beacon', false);

INSERT INTO semantic_crm.contacts (
  entity_id,
  id,
  first_name,
  last_name
) VALUES
  ('atlas', 'alice', 'Alice', 'Chen'),
  ('atlas', 'kai', 'Kai', 'Reed'),
  ('atlas', 'devon', 'Devon', 'Vale'),
  ('beacon', 'alice', 'Alice', 'Diaz');

INSERT INTO semantic_crm.companies (
  entity_id,
  id,
  name,
  restricted
) VALUES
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