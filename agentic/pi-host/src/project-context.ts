// The cwd decision, made explicit.
//
// `@agentic-kit/pi`'s control-plane tools resolve their tenant through
// `resolveProjectContext(cwd)`, which reads the project id from
// `<cwd>/.constructive/project.json`, resolves its database through the host's
// project store, and authenticates through the host. The
// coding lane never establishes project context in its git clone.
//
// It is still legitimate to want both lanes in one run (edit the repo *and*
// change the schema), so the context is materialized in a directory beside the
// clone and handed to the tools as their cwd. This module owns that directory
// and refuses to create it anywhere inside the work tree.

import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { derivePlaneEndpoints, type ProjectApi,projectApiEntry } from '@agentic-kit/pi/host';

type StoredProject = {
  id: string;
  name: string;
  createdAt: number;
  scope: { userId: string; network: string };
  apis: ProjectApi[];
  [key: string]: unknown;
};

/**
 * The ephemeral project store of this host process. A Job has no person-owned
 * appstash store, but the tools still resolve folder id → project entry → database;
 * these process-local entries keep that link outside the git clone and outside
 * the project file. Random project ids keep concurrent runs apart.
 */
const projects = new Map<string, StoredProject>();

/** The network label of the ephemeral host store; a Job has no named backend context. */
export const PI_PROJECT_NETWORK = 'pi';

/** The process-local project store the pi tools host exposes. */
export const piProjectStore = {
  listProjects(): StoredProject[] {
    return [...projects.values()].map((project) => ({ ...project, apis: project.apis.map((api) => ({ ...api })) }));
  },
  getProject(id: string): StoredProject | null {
    const project = projects.get(id);
    return project ? { ...project, apis: project.apis.map((api) => ({ ...api })) } : null;
  },
  upsertProject(id: string, entry: Partial<StoredProject>): StoredProject {
    const existing = projects.get(id);
    const merged: StoredProject = {
      ...(existing ?? {}),
      ...entry,
      id,
      name: entry.name ?? existing?.name ?? id,
      createdAt: entry.createdAt ?? existing?.createdAt ?? Date.now(),
      scope: entry.scope ?? existing?.scope ?? { userId: 'pi', network: PI_PROJECT_NETWORK },
      apis: entry.apis ?? existing?.apis ?? []
    };
    projects.set(id, merged);
    return { ...merged, apis: merged.apis.map((api) => ({ ...api })) };
  },
  removeProject(id: string): boolean {
    return projects.delete(id);
  }
};

export interface ProjectContextRequest {
  /** Where the binding is written. Must be outside `workTree`. */
  dir: string;
  /** The git clone the agent edits. */
  workTree: string;
  databaseId: string;
  /** The database's name, which the record tools need. */
  databaseName?: string;
  /** The account that owns the binding; absent keeps the ephemeral host's own label. */
  userId?: string;
  /** The control api endpoint of the Job's backend; without it the entry carries no endpoints. */
  apiEndpoint?: string;
}

export class ProjectContextInsideWorkTreeError extends Error {
  constructor(
    readonly dir: string,
    readonly workTree: string
  ) {
    super(
      `refusing to write project binding to ${dir}: it is inside the work tree ${workTree}`
    );
    this.name = 'ProjectContextInsideWorkTreeError';
  }
}

/** True when `child` is `parent` or sits beneath it. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Materialize a pi project context outside the work tree and return its
 * directory, which is what the control-plane tools take as their cwd.
 */
export async function materializeProjectContext(
  request: ProjectContextRequest
): Promise<string> {
  if (isInside(request.workTree, request.dir)) {
    throw new ProjectContextInsideWorkTreeError(request.dir, request.workTree);
  }
  if (!request.databaseId) {
    throw new Error('a project context needs a database id');
  }

  const projectId = randomUUID();
  const name = request.databaseName ?? projectId;
  // The entry carries its endpoints like every other project entry. A Job that
  // knows its backend derives them; without one, resolution reports the entry
  // as unbound and asks for a re-provision.
  let endpoints: ProjectApi['endpoints'] = [];
  if (request.apiEndpoint && request.databaseName) {
    try {
      endpoints = projectApiEntry(PI_PROJECT_NETWORK, request.databaseId, name, derivePlaneEndpoints(request.apiEndpoint, request.databaseName)).endpoints;
    } catch {
      // A backend on an IP host cannot carry per-database vhosts; the control plane still works, and the data plane
      // reports the entry as unbound until the host provisions under a named domain.
    }
  }
  piProjectStore.upsertProject(projectId, {
    name,
    scope: { userId: request.userId ?? 'pi', network: PI_PROJECT_NETWORK },
    apis: [{ network: PI_PROJECT_NETWORK, app: request.databaseId, name, endpoints }]
  });
  await mkdir(path.join(request.dir, '.constructive'), { recursive: true, mode: 0o700 });
  await writeFile(path.join(request.dir, '.constructive', 'project.json'), `${JSON.stringify({ id: projectId }, null, 2)}\n`, { mode: 0o600 });
  return request.dir;
}
