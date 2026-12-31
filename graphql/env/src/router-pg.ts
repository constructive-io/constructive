import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { parseEnvBoolean } from '12factor-env';

export const getRouterPgEnv = (env: NodeJS.ProcessEnv): ConstructiveOptions['routerPg'] => {
  const { ROUTER_PGHOST, ROUTER_PGPORT, ROUTER_PGUSER, ROUTER_PGPASSWORD, ROUTER_PGDATABASE } = env;
  const shadowRead = parseEnvBoolean(env.ROUTER_PG_SHADOW_READ);
  const placementRouting = parseEnvBoolean(env.ROUTER_PG_PLACEMENT_ROUTING);
  const routerPg: NonNullable<ConstructiveOptions['routerPg']> = {
    ...(ROUTER_PGHOST !== undefined && { host: ROUTER_PGHOST }),
    ...(ROUTER_PGUSER !== undefined && { user: ROUTER_PGUSER }),
    ...(ROUTER_PGPASSWORD !== undefined && { password: ROUTER_PGPASSWORD }),
    ...(ROUTER_PGDATABASE !== undefined && { database: ROUTER_PGDATABASE }),
    ...(typeof shadowRead === 'boolean' && { shadowRead }),
    ...(typeof placementRouting === 'boolean' && { placementRouting })
  };

  if (ROUTER_PGPORT !== undefined) {
    const port = Number(ROUTER_PGPORT);
    if (!/^\d+$/.test(ROUTER_PGPORT.trim()) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('ROUTER_PGPORT must be an integer from 1 to 65535');
    }
    routerPg.port = port;
  }

  return Object.keys(routerPg).length ? routerPg : undefined;
};

export const resolveRouterPgConfig = (
  { pg, routerPg }: Pick<ConstructiveOptions, 'pg' | 'routerPg'>
): ConstructiveOptions['pg'] => {
  if (!routerPg) return pg;

  const { pool, ...connection } = routerPg;
  delete connection.shadowRead;
  delete connection.placementRouting;
  delete connection.resolvePlacementCredentials;
  if (pool === undefined && Object.keys(connection).length === 0) return pg;
  return {
    ...pg,
    ...connection,
    pool: {
      ...pg?.pool,
      ...pool,
      ...(pool?.sessionSettings && {
        sessionSettings: { ...pg?.pool?.sessionSettings, ...pool.sessionSettings }
      })
    }
  };
};
