import type { AppEntry } from './endpoints';

/**
 * The app registry of one network context as readers use it. The network is the name of the backend context that holds
 * the `apps` array.
 */
export type HostEndpointStore = {
  upsertApp(network: string, app: AppEntry): void;
  removeApp(network: string, id: string): void;
  getApp(network: string, query: { id?: string; name?: string }): { app: AppEntry; location: string } | null;
  listApps(network: string): Array<Pick<AppEntry, 'id'>>;
};

type StoredContext = {
  name?: unknown;
  endpoint?: unknown;
  targets?: unknown;
  apps?: unknown;
};

/** The part of appstash's ConfigStore the registry uses, structurally: db-tools does not depend on appstash. */
export type AppstashContextStore = {
  loadContext(name: string): StoredContext | null;
  upsertContextApp(name: string, app: AppEntry): unknown;
  removeContextApp(name: string, id: string): unknown;
};

export type AppstashEndpointStoreOptions = {
  /** The path of one context file, for errors and diagnostics. */
  contextPath?: (name: string) => string;
};

/** A stored app entry was edited or written by another tool and is not the shape an app takes. */
export class InvalidAppContextError extends Error {
  constructor(
    readonly location: string,
    readonly reason: string,
  ) {
    super(`The app entry in ${location} is not valid: ${reason}.`);
    this.name = 'InvalidAppContextError';
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Why `value` is not an app entry, or null when it is. */
function appShapeError(value: unknown): string | null {
  if (!isObject(value)) return 'the entry is not an object';
  if (typeof value.id !== 'string' || !value.id) return 'id is not a string';
  if (typeof value.name !== 'string' || !value.name) return 'name is not a string';
  if (value.ownerId !== undefined && typeof value.ownerId !== 'string') return 'ownerId is not a string';
  if (!Array.isArray(value.endpoints) || value.endpoints.length === 0) return 'endpoints is not a non-empty list';
  for (const endpoint of value.endpoints) {
    if (!isObject(endpoint)) return 'an endpoint is not an object';
    const name = typeof endpoint.name === 'string' && endpoint.name ? endpoint.name : '(unnamed)';
    if (typeof endpoint.name !== 'string' || !endpoint.name) return 'an endpoint has no name';
    if (typeof endpoint.url !== 'string' || !endpoint.url) return `endpoints.${name}.url is not a string`;
    if (endpoint.kind !== undefined && typeof endpoint.kind !== 'string') return `endpoints.${name}.kind is not a string`;
    if (
      endpoint.tags !== undefined &&
      (!Array.isArray(endpoint.tags) || endpoint.tags.some((tag) => typeof tag !== 'string'))
    ) {
      return `endpoints.${name}.tags is not a list of strings`;
    }
  }
  return null;
}

const storedApps = (stored: StoredContext): unknown[] => (Array.isArray(stored.apps) ? stored.apps : []);

/** The registry over appstash's contexts: the apps of a network live in that network's context file. */
export function appstashEndpointStore(
  store: AppstashContextStore,
  options: AppstashEndpointStoreOptions = {},
): HostEndpointStore {
  const location = (network: string) => options.contextPath?.(network) ?? `contexts/${network}.json`;
  return {
    upsertApp(network, app) {
      const invalid = appShapeError(app);
      if (invalid) throw new InvalidAppContextError(location(network), invalid);
      try {
        store.upsertContextApp(network, app);
      } catch (err) {
        throw new Error(
          `The app ${app.name} was not stored in ${location(network)}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    removeApp(network, id) {
      store.removeContextApp(network, id);
    },
    getApp(network, query) {
      const stored = store.loadContext(network);
      if (!stored) return null;
      const apps = storedApps(stored);
      const entry =
        query.id !== undefined
          ? apps.find((app) => isObject(app) && app.id === query.id)
          : query.name !== undefined
            ? apps.find((app) => isObject(app) && app.name === query.name)
            : undefined;
      if (!entry) return null;
      const invalid = appShapeError(entry);
      if (invalid) throw new InvalidAppContextError(location(network), invalid);
      return { app: entry as AppEntry, location: location(network) };
    },
    listApps(network) {
      const stored = store.loadContext(network);
      if (!stored) return [];
      return storedApps(stored).filter((app): app is Pick<AppEntry, 'id'> => isObject(app) && typeof app.id === 'string');
    },
  };
}
