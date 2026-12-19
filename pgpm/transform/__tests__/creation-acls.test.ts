import { loadModule } from 'plpgsql-parser';

import { reconcileCreationAcls } from '../src/creation-acls';

beforeAll(async () => {
  await loadModule();
});

it('reduces an inherited ALL default without spelling MAINTAIN in the migration', () => {
  const schema = 'CREATE SCHEMA app;';
  const all = 'ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT ALL ON TABLES TO reader;';
  const select = 'ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO reader;';
  const create = 'CREATE VIEW app.v AS SELECT 1 AS id;';
  const changes = [{ deploy: create, revert: 'DROP VIEW app.v;' }];

  reconcileCreationAcls(schema + all, schema + select + create + all, changes);

  expect(changes[0].deploy).toMatch(/REVOKE ALL ON app\.v FROM reader/);
  expect(changes[0].deploy).toMatch(/GRANT SELECT ON app\.v TO reader/);
  expect(changes[0].deploy).not.toMatch(/\bMAINTAIN\b/);
});

it('does not remove the creator’s built-in privileges for a later CURRENT_USER default', () => {
  const schema = 'CREATE SCHEMA app;';
  const defaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO CURRENT_USER;';
  const create = 'CREATE VIEW app.v AS SELECT 2 AS id;';
  const changes = [{ deploy: create, revert: 'DROP VIEW app.v;' }];

  reconcileCreationAcls(schema + create.replace('2', '1') + defaults, schema + create + defaults, changes);

  expect(changes[0].deploy).toBe(create);
});
