import type { ProjectApi, ProjectApiEndpoint, ProjectScope, StoredProject } from '@agentic-kit/db-tools';
import { type ConfigStore, storeDirs } from '@agentic-kit/session';
import { createHash } from 'crypto';
import * as fs from 'fs';
import path from 'path';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const PLANES = ['api', 'auth', 'modules', 'agent', 'compute'] as const;

/** The desktop's opaque `scope.backend` hash: the five endpoints in a fixed order, SHA-256. */
function backendHash(context: Record<string, unknown>): string | null {
  const targets = isRecord(context.targets) ? context.targets : {};
  const endpoints = PLANES.map((plane) => {
    const target = isRecord(targets[plane]) ? targets[plane] : undefined;
    return target && typeof target.endpoint === 'string' ? target.endpoint : null;
  });
  return createHash('sha256').update(JSON.stringify(endpoints)).digest('hex');
}

type IndexedApp = { name: string; endpoints: ProjectApiEndpoint[]; ownerId?: string };

/** The apps of every stored context, keyed by `network/database-id`, before their `apps` arrays are stripped. */
function indexLegacyApps(contexts: Record<string, unknown>[]): Map<string, IndexedApp> {
  const index = new Map<string, IndexedApp>();
  for (const context of contexts) {
    const network = typeof context.name === 'string' ? context.name : undefined;
    if (!network || !Array.isArray(context.apps)) continue;
    for (const app of context.apps) {
      if (!isRecord(app) || typeof app.id !== 'string' || typeof app.name !== 'string' || !Array.isArray(app.endpoints)) continue;
      const endpoints = app.endpoints.filter((endpoint): endpoint is ProjectApiEndpoint =>
        isRecord(endpoint) && typeof endpoint.name === 'string' && typeof endpoint.url === 'string');
      index.set(`${network}/${app.id}`, {
        name: app.name,
        endpoints,
        ...(typeof app.ownerId === 'string' ? { ownerId: app.ownerId } : {}),
      });
    }
  }
  return index;
}

/** The network a legacy entry belongs to: its backend hash when a context matches it, else the link it carries. */
function networkFor(
  scope: Record<string, unknown> | undefined,
  hashes: Map<string, string>,
  apis: ProjectApi[],
  active: string | undefined,
  contexts: Record<string, unknown>[],
): string {
  const hash = typeof scope?.backend === 'string' ? hashes.get(scope.backend) : undefined;
  const firstContext = contexts.find((context) => typeof context.name === 'string')?.name as string | undefined;
  return hash ?? apis[0]?.network ?? active ?? firstContext ?? 'localnet';
}

function credentialUserId(store: ConfigStore, network: string | undefined): string | undefined {
  if (!network) return undefined;
  try {
    const userId = store.getCredentials(network)?.userId;
    return typeof userId === 'string' && userId !== '' ? userId : undefined;
  } catch {
    return undefined;
  }
}

/** Rewrite one context file without its `apps` array. The apps are harmless when left, so a failure here is ignored. */
function stripContextApps(store: ConfigStore, name: string): void {
  const file = path.join(storeDirs(store).config, 'contexts', `${name}.json`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return;
  }
  if (!isRecord(parsed) || !Object.hasOwn(parsed, 'apps')) return;
  const rest = { ...parsed };
  delete rest.apps;
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(rest, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // the temp file may not exist; the original context stays as it is
    }
  }
}

/**
 * The one-time pass from the old keyed project store to the array store with embedded endpoints. It reads the legacy
 * entries and the contexts' `apps` arrays first, then writes the whole store in one validated pass, then strips the
 * `apps` arrays. An entry whose owner or network cannot be resolved stops the pass before anything is written, so a
 * later run with a signed-in account can finish it. Returns the number of entries migrated.
 */
export function migrateProjects(store: ConfigStore): number {
  let legacy;
  try {
    legacy = store.readLegacyProjects();
  } catch {
    // A malformed store fails loud where it is read; it is not rewritten here.
    return 0;
  }
  const contexts = store.listContexts().map((context) => context as unknown as Record<string, unknown>);

  if (legacy === null) {
    for (const context of contexts) {
      if (typeof context.name === 'string' && Array.isArray(context.apps)) stripContextApps(store, context.name);
    }
    return 0;
  }

  const hashes = new Map<string, string>();
  for (const context of contexts) {
    if (typeof context.name !== 'string') continue;
    const hash = backendHash(context);
    if (!hashes.has(hash)) hashes.set(hash, context.name);
  }
  const apps = indexLegacyApps(contexts);
  const active = store.loadSettings().currentContext;

  const entries: StoredProject[] = [];
  for (const entry of legacy) {
    const desktop = isRecord(entry.desktop) ? entry.desktop : undefined;
    const legacyScope = isRecord(entry.scope) ? entry.scope : undefined;
    const scope = isRecord(desktop?.scope) ? desktop.scope : legacyScope;

    const apis: ProjectApi[] = [];
    const seen = new Set<string>();
    for (const ref of entry.apis) {
      const key = `${ref.network}/${ref.app}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const app = apps.get(key);
      apis.push({
        network: ref.network,
        app: ref.app,
        name: app?.name ?? entry.name,
        endpoints: app?.endpoints ?? [],
      });
    }

    const network = networkFor(scope, hashes, apis, active, contexts);
    const first = apis[0];
    const userId = (typeof scope?.userId === 'string' && scope.userId !== '' ? scope.userId : undefined)
      ?? (first ? apps.get(`${first.network}/${first.app}`)?.ownerId : undefined)
      ?? credentialUserId(store, network)
      ?? credentialUserId(store, active)
      ?? (typeof legacyScope?.userId === 'string' && legacyScope.userId !== '' ? legacyScope.userId : undefined);
    if (!userId) return 0;

    const createdAt = typeof desktop?.createdAt === 'number' && Number.isFinite(desktop.createdAt)
      ? desktop.createdAt
      : typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
        ? entry.createdAt
        : Date.now();

    const state: Record<string, unknown> = { ...(desktop ?? {}) };
    for (const promoted of ['scope', 'createdAt', 'parentId', 'branch']) delete state[promoted];
    for (const dying of ['databaseId', 'ownerId', 'databaseName', 'databaseState']) delete state[dying];

    const parentId = typeof desktop?.parentId === 'string' ? desktop.parentId : typeof entry.parentId === 'string' ? entry.parentId : undefined;
    const branch = typeof desktop?.branch === 'string' ? desktop.branch : typeof entry.branch === 'string' ? entry.branch : undefined;
    const projectScope: ProjectScope = { userId, network };
    entries.push({
      id: entry.id,
      name: entry.name,
      createdAt,
      scope: projectScope,
      ...(parentId ? { parentId } : {}),
      ...(branch ? { branch } : {}),
      apis,
      ...(Object.keys(state).length ? { desktop: state } : {}),
    });
  }

  store.replaceProjects(entries);
  for (const context of contexts) {
    if (typeof context.name === 'string' && Array.isArray(context.apps)) stripContextApps(store, context.name);
  }
  return entries.length;
}
