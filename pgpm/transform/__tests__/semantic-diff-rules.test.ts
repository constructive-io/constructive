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
