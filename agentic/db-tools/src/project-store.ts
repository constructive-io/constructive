/** One endpoint family of an embedded database, e.g. its data plane and its auth plane. */
export type ProjectApiEndpoint = {
  name: string;
  kind?: string;
  url: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
};

/** One database a project uses, with the cached endpoints of that database. */
export type ProjectApi = {
  network: string;
  app: string;
  name: string;
  endpoints: ProjectApiEndpoint[];
};

/** The account that owns a project and the network it signs in to. */
export type ProjectScope = {
  userId: string;
  network: string;
};

/** A project entry in the shared store. Unknown top-level fields belong to their owning app. */
export type StoredProject = {
  id: string;
  name: string;
  /** Epoch milliseconds. */
  createdAt: number;
  scope: ProjectScope;
  /** The project folder path, machine-local. Core, because every tool that binds a folder writes it. */
  cwd?: string;
  /** Parent project of a worktree entry. */
  parentId?: string;
  /** Branch a worktree entry was made for. */
  branch?: string;
  apis: ProjectApi[];
  [key: string]: unknown;
};

/** Shared fields to write into a project entry. Fields absent from the input stay unchanged. */
export type ProjectEntryInput = Partial<StoredProject>;

/** The project links of the shared store as readers and writers use them. */
export type HostProjectStore = {
  listProjects(): StoredProject[];
  getProject(id: string): StoredProject | null;
  /** Read patch properties while holding the project store's write lock. */
  upsertProject(id: string, entry: ProjectEntryInput): StoredProject;
  removeProject(id: string): boolean;
};

/**
 * Add or replace the project's database entry for one network, with its endpoints, in one write.
 * Every other network and every app-owned field stays as it is. A rebind replaces the entry for the
 * network; the old database is left alone on the platform.
 */
export function upsertProjectApi(
  store: HostProjectStore,
  projectId: string,
  api: ProjectApi,
  fallback: { userId: string; name: string; cwd?: string },
): StoredProject {
  const existing = store.getProject(projectId);
  const current = existing?.apis ?? [];
  const index = current.findIndex((entry) => entry.network === api.network);
  // A rebind replaces the entry where it is: the first entry is the project's primary database (the chat join key),
  // and rebinding the primary must not move it behind the others.
  const apis = index === -1 ? [...current, api] : current.map((entry, at) => (at === index ? api : entry));
  return store.upsertProject(projectId, {
    name: existing?.name ?? fallback.name,
    apis,
    scope: existing?.scope ?? { userId: fallback.userId, network: api.network },
    createdAt: existing?.createdAt ?? Date.now(),
    // The folder is core: the CLI binds from inside the project, and the desktop reads this to show the entry.
    ...((fallback.cwd ?? existing?.cwd) ? { cwd: fallback.cwd ?? existing?.cwd } : {}),
  });
}

/** Update endpoints only if the network still has the binding that was checked. */
export function refreshProjectApi(
  store: HostProjectStore,
  projectId: string,
  checked: ProjectApi,
  refreshed: ProjectApi,
): void {
  const changed = Symbol('binding changed');
  try {
    store.upsertProject(projectId, {
      // appstash evaluates the patch's properties inside its projects.json lock.
      get apis() {
        const apis = store.getProject(projectId)?.apis;
        const current = apis?.find((entry) => entry.network === checked.network);
        if (!current || current.app !== checked.app || current.endpoints.length !== checked.endpoints.length ||
          current.endpoints.some(({ name, url }, index) => name !== checked.endpoints[index].name || url !== checked.endpoints[index].url)) {
          throw changed;
        }
        const endpoints = current.endpoints.map((endpoint, index) => ({ ...endpoint, url: refreshed.endpoints[index].url }));
        return apis.map((entry) => entry === current ? { ...current, endpoints } : entry);
      },
    });
  } catch (err) {
    if (err !== changed) throw err;
  }
}

/**
 * The database name a worktree's branch suggests, from the parent's name and the branch: `todo22` and
 * `feature-login` give `todo22-feature-login`. The store records whatever name the person accepts; this is only a
 * suggestion. Undefined when the branch leaves nothing a database name can use.
 */
export function branchDatabaseName(projectName: string, branch: string): string | undefined {
  const branchSlug = branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = projectName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!branchSlug) return undefined;
  const joined = `${base || 'db'}-${branchSlug}`.slice(0, 63).replace(/-+$/g, '');
  return /^[a-z][a-z0-9_-]{2,}$/.test(joined) ? joined : undefined;
}
