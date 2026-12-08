import { derivePlaneEndpoints, type ProjectApi, projectApiEntry } from '@agentic-kit/db-tools';
import { openStore } from '@agentic-kit/session';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEST_USER = 'u1';

/**
 * The database entry a test binding stores. The endpoints are derived from the chosen context's api endpoint; a
 * backend on an IP host cannot carry per-database vhosts, so that link keeps an empty endpoint list, as a migration
 * leaves an entry whose app was not found.
 */
function apiFor(store: ReturnType<typeof openStore>, network: string, id: string, name: string): ProjectApi {
  const context = store.loadContext(network);
  const apiEndpoint = context?.targets?.api?.endpoint ?? context?.endpoint ?? 'http://api.localhost:3000/graphql';
  try {
    return projectApiEntry(network, id, name, derivePlaneEndpoints(apiEndpoint, name));
  } catch {
    return { network, app: id, name, endpoints: [] };
  }
}

/** Writes a store-side test binding: the folder keeps the project id and local config, projects.json keeps the entry. */
export function writeBinding(project: string, file: Record<string, unknown>, network?: string, stashDir?: string): void {
  const raw = file as Record<string, any>;
  const database = raw.database && typeof raw.database === 'object' ? raw.database : undefined;
  const clean: Record<string, unknown> = { ...raw };
  delete clean.database;
  delete clean.backend;
  delete clean.ownerId;

  if (database?.id && typeof database.id === 'string') {
    const existingFile = path.join(project, '.constructive', 'project.json');
    let existingId: string | undefined;
    try {
      const existing = JSON.parse(fs.readFileSync(existingFile, 'utf8')) as { id?: unknown };
      if (typeof existing.id === 'string' && UUID.test(existing.id)) existingId = existing.id;
    } catch {
      existingId = undefined;
    }
    const projectId = typeof raw.id === 'string' && UUID.test(raw.id) ? raw.id : existingId ?? randomUUID();
    clean.id = projectId;
    const storeDir = stashDir ?? process.env.CONSTRUCTIVE_STASH_DIR;
    if (storeDir) {
      const store = openStore(storeDir);
      const chosen = network ?? store.getCurrentContext()?.name ?? 'localnet';
      const name = database.name ?? path.basename(project);
      const existing = store.getProject(projectId);
      const apis = (existing?.apis ?? []).filter((api) => api.network !== chosen);
      store.upsertProject(projectId, {
        name: existing?.name ?? name,
        apis: [...apis, apiFor(store, chosen, database.id, name)],
        scope: existing?.scope ?? { userId: TEST_USER, network: chosen },
        createdAt: existing?.createdAt ?? Date.now(),
      });
    }
  }

  fs.mkdirSync(path.join(project, '.constructive'), { recursive: true });
  fs.writeFileSync(path.join(project, '.constructive', 'project.json'), JSON.stringify(clean));
}

/** The binding of `project` as JSON, or undefined when there is none. */
export function readBinding(project: string): Record<string, unknown> | undefined {
  const file = path.join(project, '.constructive', 'project.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}
