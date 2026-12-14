import { createApiClient, createModulesClient } from '../graphql';
import type { Endpoint, ProbeResult } from './doctor-report';
import type { OriginsBackend } from './ensure-origins';
import { refreshServerCopy, type RouteToucher } from './server-refresh';

const PROBE_TIMEOUT_MS = 10_000;

export type OriginsBackendTarget = {
  /** Platform control-plane API endpoint (`api.<domain>/graphql`). */
  apiEndpoint: string;
  /** Platform modules endpoint (`modules.<domain>/graphql`). */
  modulesEndpoint: string;
  /** Platform account bearer token (owns the database). */
  platformBearer: string;
  /** Tenant database id. */
  databaseId: string;
  /** Tenant app data endpoint (`api-<db>.<domain>/graphql`), needed to touch a route for cache refresh. */
  dataEndpoint?: string;
  /** Optional lazy provider returning the tenant app owner bearer token. */
  getOwnerToken?: () => Promise<string | null>;
};

export function createOriginsBackend(target: OriginsBackendTarget): OriginsBackend {
  const api = createApiClient(target.apiEndpoint, target.platformBearer);
  const modules = createModulesClient(target.modulesEndpoint, target.platformBearer);

  const ownerRoutes = async (): Promise<RouteToucher | null> => {
    if (!target.dataEndpoint || !target.getOwnerToken) return null;
    const token = await target.getOwnerToken();
    if (!token) return null;
    const db = createApiClient(target.dataEndpoint, token);
    return {
      async firstRoute() {
        const data = await db.route.findMany({ first: 1, select: { id: true, isActive: true } }).unwrap();
        return data.routes?.nodes?.[0] ?? null;
      },
      async touchRoute(id, isActive) {
        await db.route.update({ where: { id }, data: { isActive }, select: { id: true } }).unwrap();
      }
    };
  };

  return {
    async corsRow() {
      const res = await api.corsSetting
        .findMany({
          where: { databaseId: { equalTo: target.databaseId }, apiId: { isNull: true } },
          select: { id: true, allowedOrigins: true }
        })
        .unwrap();
      const row = res.corsSettings?.nodes?.[0];
      return row ? { id: row.id, allowedOrigins: row.allowedOrigins ?? null } : null;
    },
    async createCorsRow(origins) {
      await api.corsSetting
        .create({ data: { databaseId: target.databaseId, allowedOrigins: origins }, select: { id: true } })
        .unwrap();
    },
    async updateCorsRow(id, origins) {
      await api.corsSetting
        .update({ where: { id }, data: { allowedOrigins: origins }, select: { id: true } })
        .unwrap();
    },
    async storageModules() {
      const res = await modules.storageModule
        .findMany({
          where: { databaseId: { equalTo: target.databaseId } },
          select: { id: true, scope: true, allowedOrigins: true }
        })
        .unwrap();
      return (res.storageModules?.nodes ?? []).map((m) => ({
        id: m.id,
        scope: m.scope ?? null,
        allowedOrigins: m.allowedOrigins ?? null
      }));
    },
    async setStorageOrigins(id, origins) {
      await modules.storageModule
        .update({ where: { id }, data: { allowedOrigins: origins }, select: { id: true } })
        .unwrap();
    },
    async refreshServer() {
      return refreshServerCopy(ownerRoutes);
    }
  };
}

/** Browser CORS preflight check for one endpoint and origin; null when unreachable. */
export async function preflight(endpoint: string, origin: string): Promise<boolean | null> {
  try {
    const res = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type'
      },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
    return res.ok && res.headers.get('access-control-allow-origin') === origin;
  } catch {
    return null;
  }
}

/** Probes every origin against every endpoint in parallel. */
export async function probeOrigins(
  endpoints: Partial<Record<Endpoint, string>>,
  origins: string[]
): Promise<ProbeResult[]> {
  const keys = (Object.keys(endpoints) as Endpoint[]).filter((k) => Boolean(endpoints[k]));
  const pairs = origins.flatMap((origin) => keys.map((endpoint) => ({ origin, endpoint })));
  return Promise.all(
    pairs.map(async ({ origin, endpoint }) => ({
      origin,
      endpoint,
      allowed: await preflight(endpoints[endpoint]!, origin)
    }))
  );
}
