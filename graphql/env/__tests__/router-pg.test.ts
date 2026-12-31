import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { getEnvOptions, getGraphQLEnvVars, resolveRouterPgConfig } from '../src';

describe('router database configuration', () => {
  let cwd: string;

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'graphql-env-router-'));
  });

  afterEach(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it('parses router connection variables without changing the served database', () => {
    const opts = getEnvOptions({}, cwd, {
      PGDATABASE: 'served',
      ROUTER_PGHOST: 'router-host',
      ROUTER_PGPORT: '5433',
      ROUTER_PGUSER: 'router-user',
      ROUTER_PGPASSWORD: 'test-password',
      ROUTER_PGDATABASE: 'routing'
    });
    expect(opts.pg?.database).toBe('served');
    expect(opts.routerPg).toEqual({
      host: 'router-host',
      port: 5433,
      user: 'router-user',
      password: 'test-password',
      database: 'routing'
    });
  });

  it('merges defaults, file, environment and runtime overrides in order', () => {
    fs.writeFileSync(path.join(cwd, 'pgpm.json'), JSON.stringify({
      routerPg: { host: 'file-host', user: 'file-user', database: 'file-db', pool: { max: 2 } }
    }));
    const overrides = { routerPg: { user: 'runtime-user' } };
    expect(getEnvOptions(overrides, cwd, {}).routerPg).toEqual({
      host: 'file-host', database: 'file-db', user: 'runtime-user', pool: { max: 2 }
    });
    expect(getEnvOptions(overrides, cwd, {
      ROUTER_PGDATABASE: 'env-db',
      ROUTER_PGUSER: 'env-user'
    }).routerPg).toEqual({
      host: 'file-host', database: 'env-db', user: 'runtime-user', pool: { max: 2 }
    });
  });

  it('uses the served configuration when router overrides are absent or empty', () => {
    expect(getGraphQLEnvVars({})).not.toHaveProperty('routerPg');
    const opts = getEnvOptions({}, cwd, { PGDATABASE: 'served' });
    expect(opts).not.toHaveProperty('routerPg');
    expect(resolveRouterPgConfig(opts)).toBe(opts.pg);
    expect(resolveRouterPgConfig({ ...opts, routerPg: {} })).toBe(opts.pg);
  });

  it.each([['true', true], ['false', false]])('parses the shadow-read flag (%s)', (value, shadowRead) => {
    const opts = getEnvOptions({}, cwd, { PGDATABASE: 'served', ROUTER_PG_SHADOW_READ: value });
    expect(opts.routerPg).toEqual({ shadowRead });
    expect(resolveRouterPgConfig(opts)).toBe(opts.pg);
  });

  it('does not pass the shadow-read flag to the connection configuration', () => {
    const pg = { database: 'served', pool: { max: 5 } };
    expect(resolveRouterPgConfig({ pg, routerPg: { database: 'routing', shadowRead: true } }))
      .toEqual({ database: 'routing', pool: { max: 5 } });
  });

  it.each([['true', true], ['false', false]])('parses the placement-routing flag (%s)', (value, placementRouting) => {
    const opts = getEnvOptions({}, cwd, { PGDATABASE: 'served', ROUTER_PG_PLACEMENT_ROUTING: value });
    expect(opts.routerPg).toEqual({ placementRouting });
    expect(resolveRouterPgConfig(opts)).toBe(opts.pg);
  });

  it('retains the credential resolver in options but not in router connection configuration', () => {
    const resolvePlacementCredentials = () => ({ user: 'tenant-login' });
    const opts = getEnvOptions({ routerPg: { placementRouting: true, resolvePlacementCredentials } }, cwd, {
      PGDATABASE: 'served',
      ROUTER_PGDATABASE: 'router'
    });
    expect(opts.routerPg.resolvePlacementCredentials).toBe(resolvePlacementCredentials);
    expect(resolveRouterPgConfig(opts)).toEqual({ ...opts.pg, database: 'router', pool: {} });
    expect(resolveRouterPgConfig({ ...opts, routerPg: { resolvePlacementCredentials } })).toBe(opts.pg);
  });

  it('inherits served connection and pool settings when only some values are overridden', () => {
    const pg = { host: 'db', port: 5432, user: 'login', password: 'test-password',
      database: 'served', pool: { max: 5, queryTimeoutMillis: 30000 } };
    expect(resolveRouterPgConfig({ pg, routerPg: { database: 'routing', pool: { max: 2 } } }))
      .toEqual({ ...pg, database: 'routing', pool: { max: 2, queryTimeoutMillis: 30000 } });
  });

  it.each(['garbage', '5432.5', '0', '65536'])('rejects an invalid router port (%s)', (port) => {
    expect(() => getGraphQLEnvVars({ ROUTER_PGPORT: port })).toThrow('ROUTER_PGPORT must be an integer');
  });
});
