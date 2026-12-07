import type { ProjectFile } from '@agentic-kit/db-tools';
import { openStore } from '@agentic-kit/session';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Writes a store-side test binding: the folder keeps the project id and local config, projects.json keeps the database link. */
export function writeBinding(project: string, file: ProjectFile | Record<string, unknown>, network?: string, stashDir?: string): void {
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
      const existing = store.getProject(projectId);
      const apis = (existing?.apis ?? []).filter((api) => api.network !== chosen);
      store.upsertProject(projectId, {
        name: database.name ?? path.basename(project),
        apis: [...apis, { network: chosen, app: database.id }],
      });
    }
  }

  fs.mkdirSync(path.join(project, '.constructive'), { recursive: true });
  fs.writeFileSync(path.join(project, '.constructive', 'project.json'), JSON.stringify(clean));
}

/** The binding of `project` as JSON, or undefined when there is none. */
export function readBinding(project: string): ProjectFile | undefined {
  const file = path.join(project, '.constructive', 'project.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}
