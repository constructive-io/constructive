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

it('matches qualified and unqualified objects in the effective creation schema', () => {
  const schemas = 'CREATE SCHEMA app; CREATE SCHEMA other;';
  const defaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO reader;';
  const path = "SET search_path TO missing, app, public;";
  const create = 'CREATE VIEW v AS SELECT 2 AS id;';
  const changes = [{ deploy: path + create, revert: 'DROP VIEW app.v;' }];
  const publicDefaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO reader;';
  const from = schemas + defaults + publicDefaults;
  const to = schemas + 'CREATE VIEW public.v AS SELECT 1 AS id;' + defaults + publicDefaults + path + create;

  reconcileCreationAcls(from, to, changes);

  expect(changes[0].deploy).toBe(path + create);
});

it('uses schema defaults and a qualified correction when CREATE uses search_path', () => {
  const schema = 'CREATE SCHEMA app;';
  const defaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO reader;';
  const create = 'SET search_path TO app, public; CREATE VIEW v AS SELECT 2 AS id;';
  const changes = [{ deploy: create, revert: 'DROP VIEW app.v;' }];

  reconcileCreationAcls(schema + defaults, schema + 'CREATE VIEW app.v AS SELECT 2 AS id;' + defaults, changes);

  expect(changes[0].deploy).toMatch(/REVOKE SELECT ON app\.v FROM reader/);
});

it.each(['0', '2026', '2.026', 'true'])('resolves the search_path entry %s as schema text', entry => {
  const schema = `CREATE SCHEMA "${entry}";`;
  const defaults = `ALTER DEFAULT PRIVILEGES IN SCHEMA "${entry}" GRANT SELECT ON TABLES TO reader;`;
  const create = `SET search_path TO ${entry}, public; CREATE VIEW v AS SELECT 2 AS id;`;
  const changes = [{ deploy: create, revert: `DROP VIEW "${entry}".v;` }];

  reconcileCreationAcls(schema + defaults, schema + `CREATE VIEW "${entry}".v AS SELECT 2 AS id;` + defaults, changes);

  expect(changes[0].deploy).toContain(`REVOKE SELECT ON "${entry}".v FROM reader`);
});
