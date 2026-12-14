import { errorMessage } from '../graphql';
import { apiOrigins, type AppOrigins, storageOrigins, withOrigins } from './origins';
import type { ServerRefresh } from './server-refresh';

export type CorsRow = { id: string; allowedOrigins: string[] | null };
export type StorageModuleRow = {
  id: string;
  scope: string | null;
  allowedOrigins: string[] | null;
};

/** The backend calls the step makes, as the database owner. */
export type OriginsBackend = {
  /** The database-wide row (`api_id` null); null when there is none. */
  corsRow(): Promise<CorsRow | null>;
  createCorsRow(origins: string[]): Promise<void>;
  updateCorsRow(id: string, origins: string[]): Promise<void>;
  storageModules(): Promise<StorageModuleRow[]>;
  setStorageOrigins(id: string, origins: string[]): Promise<void>;
  /** Makes the GraphQL server read the CORS row again. */
  refreshServer(): Promise<ServerRefresh>;
};

export type OriginStatus = 'ok' | 'added' | 'needs-sign-in' | 'signed-out' | 'failed';

export type OriginFinding = {
  /** `app data`, or `files (<scope>)` for a storage module. */
  surface: string;
  status: OriginStatus;
  /** What this run added. */
  added: string[];
  /** The list as the backend holds it after this run. */
  origins: string[];
  message?: string;
  /** For the CORS row: whether the server was asked to read it again. */
  refresh?: ServerRefresh;
};

export const APP_DATA = 'app data';

export const filesSurface = (scope: string | null) => `files (${scope || 'app'})`;

const SIGNED_OUT_CODES = new Set([
  'UNAUTHENTICATED',
  'NOT_AUTHENTICATED',
  'INVALID_TOKEN',
  'EXPIRED_TOKEN'
]);

function errorCodes(err: unknown): string[] {
  const codes: string[] = [];
  const errors = (err as { errors?: Array<{ extensions?: { code?: unknown } }> } | null)?.errors;
  for (const e of Array.isArray(errors) ? errors : []) {
    if (typeof e.extensions?.code === 'string') codes.push(e.extensions.code);
  }
  return codes;
}

function refusalOf(err: unknown): Exclude<OriginStatus, 'ok' | 'added'> {
  const codes = errorCodes(err);
  const text = errorMessage(err);
  if (codes.some((c) => c.startsWith('STEP_UP_')) || /\bSTEP_UP_/.test(text)) {
    return 'needs-sign-in';
  }
  if (codes.some((c) => SIGNED_OUT_CODES.has(c))) return 'signed-out';
  return 'failed';
}

function refused(
  surface: string,
  origins: string[],
  wanted: string[],
  err: unknown
): OriginFinding {
  const missing = withOrigins(origins, wanted).added;
  return {
    surface,
    status: refusalOf(err),
    added: [],
    origins,
    message: `${errorMessage(err)}${missing.length ? ` (still missing: ${missing.join(', ')})` : ''}`
  };
}

async function ensureCorsRow(backend: OriginsBackend, wanted: string[]): Promise<OriginFinding> {
  let current: string[] = [];
  try {
    const row = await backend.corsRow();
    if (!row) {
      await backend.createCorsRow(wanted);
      return { surface: APP_DATA, status: 'added', added: wanted, origins: wanted };
    }
    current = row.allowedOrigins ?? [];
    const { next, added } = withOrigins(current, wanted);
    if (added.length === 0) return { surface: APP_DATA, status: 'ok', added, origins: next };
    await backend.updateCorsRow(row.id, next);
    return { surface: APP_DATA, status: 'added', added, origins: next };
  } catch (err) {
    return refused(APP_DATA, current, wanted, err);
  }
}

async function ensureStorageModule(
  backend: OriginsBackend,
  module: StorageModuleRow,
  wanted: string[]
): Promise<OriginFinding> {
  const surface = filesSurface(module.scope);
  const current = module.allowedOrigins ?? [];
  const { next, added } = withOrigins(current, wanted);
  if (added.length === 0) return { surface, status: 'ok', added, origins: next };
  try {
    await backend.setStorageOrigins(module.id, next);
    return { surface, status: 'added', added, origins: next };
  } catch (err) {
    return refused(surface, current, wanted, err);
  }
}

/**
 * Adds the app's origins to both CORS lists (`cors_settings` and storage modules).
 * Additive-only: existing origins are never removed.
 */
export async function ensureAppOrigins(
  backend: OriginsBackend,
  origins: AppOrigins,
  { staleServer = false }: { staleServer?: boolean } = {}
): Promise<OriginFinding[]> {
  const findings: OriginFinding[] = [];
  const forApi = apiOrigins(origins);
  if (forApi.length > 0) {
    const cors = await ensureCorsRow(backend, forApi);
    const listed = cors.status === 'added' || (cors.status === 'ok' && staleServer);
    findings.push(listed ? { ...cors, refresh: await backend.refreshServer() } : cors);
  }
  const forStorage = storageOrigins(origins);
  if (forStorage.length === 0) return findings;
  let modules: StorageModuleRow[];
  try {
    modules = await backend.storageModules();
  } catch (err) {
    return [...findings, refused(filesSurface(null), [], forStorage, err)];
  }
  for (const module of modules) {
    findings.push(await ensureStorageModule(backend, module, forStorage));
  }
  return findings;
}
