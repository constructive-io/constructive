import { type ThreadMeta, threadMeta } from './thread-tags';
import type { ProjectRecord, RemoteThread } from './types';

// Pure decisions of the pull: what a backend thread claims to be, and where on
// this computer it may land. Tags and ids come from the backend, so nothing here
// trusts them as paths or as names of local records without a check.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// One path segment at most: no separator, no dot, no NUL. Backend ids are UUIDs.
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** A thread's id, project and machine, once `readThreadIdentity` has checked them. */
export type ThreadIdentity = ThreadMeta & { threadId: string };

export type IdentityCheck =
  | { ok: true; identity: ThreadIdentity }
  | { ok: false; reason: 'thread-id' | 'project-id' | 'database-id' };

/**
 * A thread id becomes a conversation id and a session key, so it must be one
 * safe path segment. A project id becomes a session folder and a project record:
 * it must name a project this computer already stores, or be a UUID.
 */
export function readThreadIdentity(
  thread: Pick<RemoteThread, 'id' | 'tags' | 'machineId' | 'agentMode'>,
  hasStoredProject: (id: string) => boolean
): IdentityCheck {
  if (!SAFE_ID_RE.test(thread.id)) return { ok: false, reason: 'thread-id' };
  const meta = threadMeta(thread);
  if (meta.projectId && !hasStoredProject(meta.projectId) && !UUID_RE.test(meta.projectId)) {
    return { ok: false, reason: 'project-id' };
  }
  if (meta.databaseId && !SAFE_ID_RE.test(meta.databaseId)) {
    return { ok: false, reason: 'database-id' };
  }
  return { ok: true, identity: { threadId: thread.id, ...meta } };
}

export type RestoreTarget =
  | { kind: 'attach'; projectId: string }
  | { kind: 'create'; projectId?: string; name: string; dirName: string; databaseId?: string }
  | { kind: 'projectless' }
  | { kind: 'skip'; reason: 'hidden-project' };

export interface ProjectLookup {
  get(id: string): ProjectRecord | undefined;
  list(): ProjectRecord[];
  hasStoredProject(id: string): boolean;
}

/**
 * Attach the conversation to its project when this computer has it. Otherwise
 * recreate the project with the SAME id, so ids keep matching on every later
 * sync. A project stored for another workspace is never reopened. A thread with
 * no project lands on the project bound to its database, or a new one.
 */
export function restoreTarget(identity: ThreadIdentity, projects: ProjectLookup): RestoreTarget {
  const { projectId, databaseId } = identity;
  if (!projectId) {
    const bound = databaseId && projects.list().find((p) => p.databaseId === databaseId);
    if (bound) return { kind: 'attach', projectId: bound.id };
    if (!databaseId) return { kind: 'projectless' };
    return createTarget(undefined, `Restored ${identity.threadId.slice(0, 8)}`, databaseId);
  }
  if (projects.get(projectId)) return { kind: 'attach', projectId };
  if (projects.hasStoredProject(projectId)) return { kind: 'skip', reason: 'hidden-project' };
  const name = identity.projectName?.trim() || `Restored ${projectId.slice(0, 8)}`;
  return createTarget(projectId, name, databaseId);
}

function createTarget(
  projectId: string | undefined,
  name: string,
  databaseId?: string
): RestoreTarget {
  return {
    kind: 'create',
    ...(projectId ? { projectId } : {}),
    name,
    dirName: safeDirName(name),
    ...(databaseId ? { databaseId } : {}),
  };
}

export function safeDirName(name: string): string {
  const cleaned = name
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return !cleaned || cleaned === '.' || cleaned === '..' ? 'restored-project' : cleaned;
}
