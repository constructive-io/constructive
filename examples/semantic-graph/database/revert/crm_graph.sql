-- Revert semantic-crm:crm_graph from pg

DROP VIEW semantic_crm.edges;
DROP VIEW semantic_crm.nodes;
DROP TABLE semantic_crm.contact_companies;
DROP TABLE semantic_crm.companies;
DROP TABLE semantic_crm.contacts;
DROP TABLE semantic_crm.memberships;
DROP SCHEMA semantic_crm;
