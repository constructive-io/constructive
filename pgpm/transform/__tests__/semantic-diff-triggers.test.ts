import { loadModule } from 'plpgsql-parser';

import { diffSchemas } from '../src/semantic-diff-driver';

beforeAll(async () => {
  await loadModule();
});

const schema = `
CREATE SCHEMA app;
CREATE TABLE app.t (id int);
CREATE TABLE app.u (id int);
CREATE FUNCTION app.f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
`;
const trigger = (table: string, event: string): string =>
  `CREATE TRIGGER change AFTER ${event} ON app.${table} FOR EACH ROW EXECUTE FUNCTION app.f();`;
const drop = 'DROP TRIGGER change ON app.t;';
const history = (event: string): string =>
  [trigger('t', 'INSERT'), "COMMENT ON TRIGGER change ON app.t IS 'obsolete';", drop, trigger('t', 'INSERT'),
    drop, trigger('t', event), trigger('u', 'DELETE')].join('\n');

it('projects only the surviving trigger lifetime when rebuilding and reverting', () => {
  const { changes } = diffSchemas(schema + history('UPDATE'), schema + history('DELETE'));
  for (const [phase, event] of [['deploy', 'DELETE'], ['revert', 'UPDATE']] as const) {
    const ordered = phase === 'deploy' ? changes : [...changes].reverse();
    const sql = ordered.map(change => change[phase]).join('\n').replace(/\s+/g, ' ');
    expect(sql.match(/DROP TRIGGER change ON app\.t/g)).toHaveLength(1);
    expect(sql.match(/CREATE TRIGGER change/g)).toHaveLength(1);
    expect(sql).toContain(`CREATE TRIGGER change AFTER ${event} ON app.t`);
    expect(sql).not.toMatch(/obsolete|app\.u/);
  }
});

it('treats a historical trigger dropped without a replacement as absent', () => {
  expect(diffSchemas(schema + trigger('t', 'UPDATE') + drop, schema).identical).toBe(true);
});

it('rebuilds a disabled trigger as enabled and restores its mode on revert', () => {
  const from = schema + trigger('t', 'UPDATE') + 'ALTER TABLE app.t DISABLE TRIGGER change;';
  const to = from + drop + trigger('t', 'DELETE');
  const { changes } = diffSchemas(from, to);
  const deploy = changes.map(change => change.deploy).join('\n');
  const revert = [...changes].reverse().map(change => change.revert).join('\n');
  expect(deploy).toContain('CREATE TRIGGER change AFTER DELETE');
  expect(deploy).not.toMatch(/(?:DISABLE|ENABLE) TRIGGER change/);
  expect(revert).toMatch(/CREATE TRIGGER change AFTER UPDATE[\s\S]*DISABLE TRIGGER change/);
});

it('updates the mode and comment of a trigger without rebuilding it', () => {
  const base = schema + trigger('t', 'UPDATE');
  const from = base + "COMMENT ON TRIGGER change ON app.t IS 'previous';";
  const to = base + "COMMENT ON TRIGGER change ON app.t IS 'new'; ALTER TABLE app.t ENABLE REPLICA TRIGGER change;";
  const { changes } = diffSchemas(from, to);
  const deploy = changes.map(change => change.deploy).join('\n');
  const revert = [...changes].reverse().map(change => change.revert).join('\n');
  expect(deploy).toContain("IS 'new'");
  expect(deploy).toContain('ENABLE REPLICA TRIGGER change');
  expect(deploy).not.toMatch(/(?:DROP|CREATE) TRIGGER/);
  expect(revert).toContain("IS 'previous'");
  expect(revert).toContain('ENABLE TRIGGER change');
});

it('retires a dropped trigger mode without retiring other commands in the same ALTER TABLE', () => {
  const another = 'CREATE TRIGGER other_change AFTER INSERT ON app.t FOR EACH ROW EXECUTE FUNCTION app.f();';
  const baseline = schema + another + trigger('t', 'UPDATE');
  const next = baseline + 'ALTER TABLE app.t DISABLE TRIGGER change, ENABLE ALWAYS TRIGGER other_change;'
    + drop + trigger('t', 'DELETE');
  const { changes } = diffSchemas(baseline, next);
  const deploy = changes.map(change => change.deploy).join('\n');
  expect(deploy).not.toContain('DISABLE TRIGGER change');
  expect(deploy).toContain('ENABLE ALWAYS TRIGGER other_change');
  const mode = changes.find(change => change.deploy.includes('ENABLE ALWAYS TRIGGER other_change'));
  expect(mode?.revert).toContain('ENABLE TRIGGER other_change');
});
