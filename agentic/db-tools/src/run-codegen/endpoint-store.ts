import { validateContext } from './endpoint-file';
import type { EndpointContext, EndpointTarget, EndpointTargets } from './endpoints';

export const APP_CONTEXT_PREFIX = 'app_';

/** Whether `name` is reserved for the stored endpoints of one app database in one environment. */
export const isAppContextName = (name: unknown): name is string => typeof name === 'string' && name.startsWith(APP_CONTEXT_PREFIX);

const CONTEXT_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/;

/** The store name of the app context of one database in one environment (`app_<database>.<environment>`). */
export function appContextName(databaseName: string, environment: string): string {
  const name = `${APP_CONTEXT_PREFIX}${databaseName.toLowerCase()}.${environment.toLowerCase()}`;
  if (name.length > 100) {
    throw new Error(`The app context name "${name}" is ${name.length} characters long, and a context name has at most 100.`);
  }
  if (!CONTEXT_NAME.test(name) || name.includes('..')) {
    throw new Error(`The app context name "${name}" is not a valid context name.`);
  }
  return name;
}

/** A stored app context as readers use it, with the store location that gave it. */
export type HostEndpointStore = {
  save(context: EndpointContext): void;
  load(databaseName: string, environment: string): { context: EndpointContext; location: string } | null;
  environments(databaseName: string): string[];
};

type StoredContext = {
  name?: unknown;
  endpoint?: unknown;
  targets?: unknown;
};

/** The part of appstash's ConfigStore the endpoint store uses, structurally: db-tools does not depend on appstash. */
export type AppstashContextStore = {
  createContext(name: string, options: { endpoint: string; targets?: Record<string, { endpoint: string }> }): unknown;
  loadContext(name: string): StoredContext | null;
  listContexts(): StoredContext[];
};

export type AppstashEndpointStoreOptions = {
  /** The path of one context file, for errors and diagnostics. */
  contextPath?: (name: string) => string;
};

/** A stored context was edited or written by another tool and is not the shape an app context takes. */
export class InvalidAppContextError extends Error {
  constructor(
    readonly location: string,
    readonly reason: string,
  ) {
    super(`The app context ${location} is not valid: ${reason}.`);
    this.name = 'InvalidAppContextError';
  }
}

const TARGET_NAMES = ['app', 'auth', 'admin', 'storage'] as const;
const BACKEND_TARGET_NAMES = ['api', 'modules', 'agent', 'compute'] as const;

function targetShapeError(targets: unknown): string | null {
  if (!targets || typeof targets !== 'object' || Array.isArray(targets)) return 'targets is not an object';
  const names = Object.keys(targets);
  const missing = TARGET_NAMES.filter((name) => !names.includes(name));
  if (missing.length) return `targets has no ${missing.join(', ')} target`;
  const extra = names.filter((name) => !(TARGET_NAMES as readonly string[]).includes(name));
  if (extra.length) return `targets has the extra ${extra.join(', ')} target${extra.length === 1 ? '' : 's'}`;
  return null;
}

/** A readable stored record that belongs to another tool, not to an app: no target object, or a backend plane. */
function isForeignContextRecord(stored: StoredContext): boolean {
  const targets = stored.targets;
  if (!targets || typeof targets !== 'object' || Array.isArray(targets)) return true;
  return BACKEND_TARGET_NAMES.some((name) => Object.prototype.hasOwnProperty.call(targets, name));
}

function storedError(value: unknown): string | null {
  const invalid = validateContext(value);
  if (invalid) return invalid;
  return targetShapeError((value as { targets?: unknown }).targets);
}

/**
 * An endpoint store over appstash's contexts. The stored record keeps appstash's own fields; `load` maps it to the
 * endpoints-file shape, replacing the context name with the environment and adding the database name as metadata.
 */
export function appstashEndpointStore(store: AppstashContextStore, options: AppstashEndpointStoreOptions = {}): HostEndpointStore {
  const location = (name: string) => options.contextPath?.(name) ?? `contexts/${name}.json`;
  return {
    save(context) {
      const databaseName = context.metadata.databaseName;
      const name = appContextName(databaseName, context.name);
      const invalid = storedError(context);
      if (invalid) throw new InvalidAppContextError(location(name), invalid);
      let stored: StoredContext | null = null;
      try {
        stored = store.loadContext(name);
      } catch {
        // A corrupt file under the reserved name is unusable; replace it.
        stored = null;
      }
      if (stored && isForeignContextRecord(stored)) {
        throw new Error(`A context named "${name}" is stored already and is not an app context, so it was not overwritten.`);
      }
      store.createContext(name, { endpoint: context.endpoint, targets: context.targets as Record<string, EndpointTarget> as Record<string, { endpoint: string }> });
    },
    load(databaseName, environment) {
      const name = appContextName(databaseName, environment);
      const where = location(name);
      let stored: StoredContext | null;
      try {
        stored = store.loadContext(name);
      } catch (err) {
        throw new InvalidAppContextError(where, err instanceof Error ? err.message : String(err));
      }
      if (!stored) return null;
      const invalid = storedError(stored);
      if (invalid) throw new InvalidAppContextError(where, invalid);
      const targets = stored.targets as EndpointTargets;
      return {
        context: {
          name: environment,
          endpoint: stored.endpoint as string,
          targets,
          metadata: { databaseName },
        },
        location: where,
      };
    },
    environments(databaseName) {
      const prefix = `${APP_CONTEXT_PREFIX}${databaseName.toLowerCase()}.`;
      return store.listContexts()
        .map((context) => context.name)
        .filter((name): name is string => typeof name === 'string' && name.startsWith(prefix))
        .map((name) => name.slice(prefix.length))
        .sort();
    },
  };
}
