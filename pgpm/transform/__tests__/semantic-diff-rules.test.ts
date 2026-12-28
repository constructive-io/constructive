import { loadModule } from 'plpgsql-parser';

import { diffSchemas } from '../src/semantic-diff-driver';

beforeAll(async () => {
  await loadModule();
});

it.each(['DISABLE', 'ENABLE REPLICA', 'ENABLE ALWAYS'])('restores %s RULE after rebuilding a rule that depends on a view', mode => {
  const side = (id: number): string => `
CREATE SCHEMA app;
CREATE TABLE app.t (id int);
CREATE VIEW app.v AS SELECT ${id} AS id;
CREATE RULE r AS ON INSERT TO app.t DO ALSO INSERT INTO app.t SELECT id FROM app.v WHERE false;
ALTER TABLE app.t ${mode} RULE r;`;
  const { changes } = diffSchemas(side(1), side(2));
  const deploy = changes.map(change => change.deploy).join('\n');
  const revert = [...changes].reverse().map(change => change.revert).join('\n');
  for (const plan of [deploy, revert]) {
    expect(plan.replace(/\s+/g, ' ')).toMatch(new RegExp(
      `DROP RULE r ON app\\.t.*DROP VIEW app\\.v.*CREATE VIEW app\\.v.*CREATE RULE r.*ALTER TABLE app\\.t ${mode} RULE r`
    ));
  }
});

it('reinstalls a disabled rule that reads a rebuilt view over its own table', () => {
  const side = (id: number): string => `
CREATE SCHEMA app;
CREATE TABLE app.t (id int);
CREATE TABLE app.audit (id int);
CREATE VIEW app.v AS SELECT id + ${id} AS id FROM app.t;
CREATE RULE r AS ON INSERT TO app.t DO ALSO INSERT INTO app.audit SELECT id FROM app.v;
ALTER TABLE app.t DISABLE RULE r;`;
  const { changes } = diffSchemas(side(1), side(2));
  for (const plan of [changes.map(c => c.deploy), [...changes].reverse().map(c => c.revert)]) {
    expect(plan.join(' ').replace(/\s+/g, ' ')).toMatch(
      /DROP RULE r ON app\.t.*DROP VIEW app\.v.*CREATE VIEW app\.v.*CREATE RULE r.*ALTER TABLE app\.t DISABLE RULE r/
    );
  }
});
