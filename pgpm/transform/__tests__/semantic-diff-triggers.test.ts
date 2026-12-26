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

it.each(['USER', 'ALL'])('projects bulk DISABLE TRIGGER %s with a named exception', (scope) => {
  const other = 'CREATE TRIGGER other_change AFTER INSERT ON app.t FOR EACH ROW EXECUTE FUNCTION app.f();';
  const from = schema + other + trigger('t', 'UPDATE');
  const to = from + `ALTER TABLE app.t DISABLE TRIGGER ${scope}; ALTER TABLE app.t ENABLE TRIGGER change;`;
  const { changes } = diffSchemas(from, to);
  const deploy = changes.map(change => change.deploy).join('\n');
  const revert = [...changes].reverse().map(change => change.revert).join('\n');
  expect(deploy).toMatch(new RegExp(`DISABLE TRIGGER ${scope}[\\s\\S]*ENABLE TRIGGER change`));
  expect(deploy).not.toContain('DISABLE TRIGGER other_change');
  expect(revert).toContain(`ENABLE TRIGGER ${scope}`);
});

it('emits bulk ALL even on a table with only internal FK triggers', () => {
  const base = schema + 'ALTER TABLE app.t ADD PRIMARY KEY (id); ALTER TABLE app.u ADD FOREIGN KEY (id) REFERENCES app.t(id);';
  const { changes } = diffSchemas(base, base + 'ALTER TABLE app.u DISABLE TRIGGER ALL;');
  expect(changes.map(change => change.deploy).join('\n')).toContain('ALTER TABLE app.u DISABLE TRIGGER ALL');
  expect(changes.map(change => change.revert).join('\n')).toContain('ALTER TABLE app.u ENABLE TRIGGER ALL');
});

it.each(['t', 'u'])('puts DISABLE TRIGGER ALL on app.%s before an authored later foreign key', table => {
  const from = schema + 'ALTER TABLE app.t ADD PRIMARY KEY (id);';
  const to = from + `ALTER TABLE app.${table} DISABLE TRIGGER ALL;`
    + 'ALTER TABLE app.u ADD CONSTRAINT parent FOREIGN KEY (id) REFERENCES app.t(id);';
  const deploy = diffSchemas(from, to).changes.map(change => change.deploy).join('\n');
  expect(deploy).toMatch(/DISABLE TRIGGER ALL[\s\S]*ADD CONSTRAINT parent FOREIGN KEY/);
});

it('preserves both the final ALL mode and a later USER mode, except for triggers created after both', () => {
  const from = schema + trigger('t', 'UPDATE');
  const to = from + 'ALTER TABLE app.t DISABLE TRIGGER ALL; ALTER TABLE app.t ENABLE TRIGGER USER;'
    + 'CREATE TRIGGER later AFTER DELETE ON app.t FOR EACH ROW EXECUTE FUNCTION app.f();';
  const { changes } = diffSchemas(from, to);
  const deploy = changes.map(change => change.deploy).join('\n');
  expect(deploy).toMatch(/CREATE TRIGGER later[\s\S]*DISABLE TRIGGER ALL[\s\S]*ENABLE TRIGGER USER/);
  expect(deploy).not.toMatch(/(?:DISABLE|ENABLE) TRIGGER later/);
});

it('does not disable a new trigger whose final mode was set by ENABLE TRIGGER USER', () => {
  const to = schema + trigger('t', 'INSERT') + 'ALTER TABLE app.t DISABLE TRIGGER change; ALTER TABLE app.t ENABLE TRIGGER USER;';
  const deploy = diffSchemas(schema, to).changes.map(change => change.deploy).join('\n');
  expect(deploy).toContain('CREATE TRIGGER change');
  expect(deploy).toMatch(/CREATE TRIGGER change[\s\S]*ENABLE TRIGGER USER/);
  expect(deploy).not.toMatch(/DISABLE TRIGGER/);
});

it('enables an existing trigger after its table row update', () => {
  const from = schema + trigger('t', 'INSERT') + 'ALTER TABLE app.t DISABLE TRIGGER change;';
  const to = from + 'INSERT INTO app.t VALUES (2); ALTER TABLE app.t ENABLE TRIGGER change;';
  const deploy = diffSchemas(from, to, { allowIncomplete: true }).changes.map(change => change.deploy).join('\n');
  expect(deploy).toMatch(/INSERT INTO app\.t[\s\S]*ENABLE TRIGGER change/);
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
