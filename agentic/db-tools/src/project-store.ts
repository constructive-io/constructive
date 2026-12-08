/** One database a project uses on one network. */
export type ProjectApiLink = {
  network: string;
  app: string;
};

/** A project entry in the shared store. Unknown top-level fields belong to their owning app. */
export type StoredProject = {
  id: string;
  name: string;
  apis: ProjectApiLink[];
  [key: string]: unknown;
};

/** The project links of the shared store as readers and writers use them. */
export type HostProjectStore = {
  listProjects(): StoredProject[];
  getProject(id: string): StoredProject | null;
  upsertProject(id: string, entry: Partial<StoredProject>): StoredProject;
  removeProject(id: string): boolean;
};

/** Add or replace the project's database link for one network, preserving every other network and app-owned field. */
export function upsertProjectLink(
  store: HostProjectStore,
  projectId: string,
  link: ProjectApiLink,
  fallbackName: string,
): StoredProject {
  const existing = store.getProject(projectId);
  const apis = [...(existing?.apis ?? []).filter((api) => api.network !== link.network), link];
  return store.upsertProject(projectId, { name: existing?.name ?? fallbackName, apis });
}

/** Remove the project's database link for one network, preserving the project entry and every other network. */
export function removeProjectLink(store: HostProjectStore, projectId: string, network: string): StoredProject | null {
  const existing = store.getProject(projectId);
  if (!existing) return null;
  const apis = existing.apis.filter((api) => api.network !== network);
  if (apis.length === existing.apis.length) return existing;
  return store.upsertProject(projectId, { apis });
}

/** True when any project in the shared store uses the database on this network. */
export function databaseInUse(store: HostProjectStore, network: string, databaseId: string): boolean {
  return store.listProjects().some((project) => project.apis.some((api) => api.network === network && api.app === databaseId));
}
