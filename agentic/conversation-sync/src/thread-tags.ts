export interface ThreadProject {
  id: string;
  name: string;
  databaseId?: string;
}

export interface ThreadMachine {
  machineId: string;
  agentMode: string;
}

export interface ThreadMeta {
  projectId?: string;
  projectName?: string;
  databaseId?: string;
  machineId?: string;
  agentMode?: string;
}

/**
 * A thread names its machine and agent mode in its `machine_id` and `agent_mode`
 * columns, and may also repeat them in tags for compatibility with legacy readers.
 */
export function machineTags(machine?: ThreadMachine): string[] {
  return machine ? [`machine:${machine.machineId}`, `mode:${machine.agentMode}`] : [];
}

/**
 * A thread names its project in its tags: the project's id (kept identical
 * across machines), its name, and its database when bound.
 */
export function projectTags(project: ThreadProject): string[] {
  const tags = [`project:${project.id}`, `name:${project.name}`];
  if (project.databaseId) tags.push(`db:${project.databaseId}`);
  return tags;
}

const TAG_KEYS: Record<string, keyof ThreadMeta> = {
  project: 'projectId',
  name: 'projectName',
  db: 'databaseId',
  machine: 'machineId',
  mode: 'agentMode',
};

/**
 * First match per prefix wins. Tags are citext on the backend, so the prefix
 * compares case-insensitively; the value keeps its case.
 */
export function parseThreadTags(tags: readonly string[] | null | undefined): ThreadMeta {
  const meta: ThreadMeta = {};
  for (const tag of tags ?? []) {
    const colon = tag.indexOf(':');
    if (colon < 0) continue;
    const key = TAG_KEYS[tag.slice(0, colon).toLowerCase()];
    const value = tag.slice(colon + 1);
    if (key && value && meta[key] === undefined) meta[key] = value;
  }
  return meta;
}

/** What a thread says about its project and machine, preferring columns over tags. */
export function threadMeta(thread: {
  tags?: readonly string[] | null;
  machineId?: string | null;
  agentMode?: string | null;
}): ThreadMeta {
  const tagged = parseThreadTags(thread.tags);
  // A mode belongs to its machine, so the columns replace both tags together.
  return thread.machineId
    ? { ...tagged, machineId: thread.machineId, agentMode: thread.agentMode ?? undefined }
    : tagged;
}
