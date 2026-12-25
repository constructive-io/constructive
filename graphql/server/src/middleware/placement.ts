import { ConstructiveError } from '@constructive-io/errors';
import type { ResolvedPlacement } from '@constructive-io/graphql-types';
import { svcCache } from '@pgpmjs/server-utils';
import { LRUCache } from 'lru-cache';
import type { Pool } from 'pg';
import { getPgPool, pgCache } from 'pg-cache';
import { getPgEnvOptions } from 'pg-env';

import type { ApiOptions, ApiStructure } from '../types';
import { validateServerLogin } from './api-roles';
import { evictServiceKey } from './cache-generation';
import { routerDatabasePool } from './routing';

type PlacementCode = 'PLACEMENT_NOT_FOUND' | 'PLACEMENT_INACTIVE' | 'PLACEMENT_INVALID' |
  'PLACEMENT_STALE' | 'PLACEMENT_UNAVAILABLE';

export class PlacementError extends ConstructiveError {
  constructor(code: PlacementCode) {
    super({ code, message: 'Tenant database placement is unavailable.', errorClass: 'public', http: 503 });
  }
}

class InactivePlacementError extends PlacementError {
  constructor(readonly generation?: string) {
    super('PLACEMENT_INACTIVE');
  }
}

interface PlacementState {
  placementGeneration: string;
  coordinates?: string;
  tenantPool?: Pool;
}

type PlacementTarget = PlacementState & { tenantPool: Pool; placementDatabase: string };

const placements = new WeakMap<ApiOptions, LRUCache<string, PlacementState>>();

const coordinatesOf = ({ host, port, dbname, tls, credential_secret_ref }: ResolvedPlacement): string =>
  JSON.stringify([host, port, dbname, tls, credential_secret_ref]);

const evictPlacementRoutes = (databaseId: string, invalidateSettings: (id: string) => void): void => {
  invalidateSettings(databaseId);
  const keys: string[] = [];
  svcCache.forEach((api: ApiStructure, key: string) => {
    if (api.databaseId === databaseId && api.placementGeneration !== undefined) keys.push(key);
  });
  for (const key of keys) evictServiceKey(key);
};

const readPlacement = async (opts: ApiOptions, databaseId: string): Promise<ResolvedPlacement> => {
  let rows: ResolvedPlacement[];
  try {
    const router = routerDatabasePool(opts);
    await validateServerLogin(router);
    ({ rows } = await router.query<ResolvedPlacement>(
      `SELECT database_id, host, port, dbname, tls, credential_secret_ref, generation, status
       FROM router_private.resolve_placement($1)`,
      [databaseId]
    ));
  } catch {
    throw new PlacementError('PLACEMENT_UNAVAILABLE');
  }

  if (!rows.length) throw new PlacementError('PLACEMENT_NOT_FOUND');
  const [row] = rows;
  const validGeneration = typeof row.generation === 'string' && /^[1-9]\d*$/.test(row.generation);
  if (row.status !== 'active') {
    throw new InactivePlacementError(
      rows.length === 1 && row.database_id === databaseId && validGeneration ? row.generation : undefined
    );
  }
  if (rows.length !== 1 || row.database_id !== databaseId ||
      typeof row.host !== 'string' || !row.host.trim() ||
      !Number.isInteger(row.port) || row.port < 1 || row.port > 65535 ||
      typeof row.dbname !== 'string' || !row.dbname.trim() ||
      typeof row.tls !== 'boolean' ||
      typeof row.credential_secret_ref !== 'string' || !row.credential_secret_ref.trim() ||
      !validGeneration) {
    throw new PlacementError('PLACEMENT_INVALID');
  }
  return row;
};

export const resolvePlacementTarget = async (
  opts: ApiOptions,
  databaseId: string,
  invalidateSettings: (id: string) => void
): Promise<PlacementTarget> => {
  let cache = placements.get(opts);
  if (!cache) {
    cache = new LRUCache({ max: svcCache.max });
    placements.set(opts, cache);
  }
  const startedUnder = cache.get(databaseId);
  try {
    const placement = await readPlacement(opts, databaseId);
    const coordinates = coordinatesOf(placement);
    const resolveCredentials = opts.routerPg?.resolvePlacementCredentials;
    const credentials = resolveCredentials
      ? await resolveCredentials(placement.credential_secret_ref, { ...placement })
      : getPgEnvOptions(opts.pg);
    if (typeof credentials?.user !== 'string' || !credentials.user.trim() ||
        (credentials.password !== undefined && typeof credentials.password !== 'string')) {
      throw new PlacementError('PLACEMENT_INVALID');
    }

    const previous = cache.get(databaseId);
    if (previous && (BigInt(placement.generation) < BigInt(previous.placementGeneration) ||
        (placement.generation === previous.placementGeneration &&
          previous.coordinates !== undefined && coordinates !== previous.coordinates))) {
      throw new PlacementError('PLACEMENT_STALE');
    }

    const tenantPool = getPgPool({
      ...opts.pg,
      host: placement.host,
      port: placement.port,
      database: placement.dbname,
      ssl: placement.tls,
      user: credentials.user,
      password: credentials.password ?? ''
    });
    if (previous?.placementGeneration === placement.generation && previous.tenantPool === tenantPool) {
      return { ...previous, tenantPool, placementDatabase: placement.dbname };
    }
    evictPlacementRoutes(databaseId, invalidateSettings);
    if (previous?.tenantPool && previous.tenantPool !== tenantPool) pgCache.deletePool(previous.tenantPool);
    const target = { placementGeneration: placement.generation, coordinates, tenantPool };
    cache.set(databaseId, target);
    return { ...target, placementDatabase: placement.dbname };
  } catch (error) {
    const current = cache.get(databaseId);
    const inactiveGeneration = error instanceof InactivePlacementError ? error.generation : undefined;
    const advancesGeneration = inactiveGeneration && (!current || BigInt(inactiveGeneration) > BigInt(current.placementGeneration));
    if (advancesGeneration || current === startedUnder) {
      evictPlacementRoutes(databaseId, invalidateSettings);
      if (current?.tenantPool) pgCache.deletePool(current.tenantPool);
      if (advancesGeneration) {
        cache.set(databaseId, { placementGeneration: inactiveGeneration, coordinates: undefined, tenantPool: undefined });
      } else if (current?.tenantPool) {
        cache.set(databaseId, { ...current, tenantPool: undefined });
      }
    }
    throw error instanceof PlacementError ? error : new PlacementError('PLACEMENT_UNAVAILABLE');
  }
};

export const isCurrentPlacement = (
  opts: ApiOptions,
  api: Pick<ApiStructure, 'databaseId' | 'placementGeneration' | 'tenantPool'>
): boolean => {
  const current = placements.get(opts)?.peek(api.databaseId);
  return current?.placementGeneration === api.placementGeneration && current?.tenantPool === api.tenantPool;
};
