import { readdir,readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  createEndpointRegistry,
  type EndpointContext as RegistryEndpointContext,
  type EndpointRegistry,
} from '@constructive-io/graphql-codegen/endpoint-registry';

import type { Result } from '../failure';
import { readProjectFile } from '../project-file';
import type { HostEndpointStore } from './endpoint-store';
import {
  type AppEntry,
  type EndpointContext,
  endpointContextFromApp,
  endpointsFile,
  writeEndpointContextAtomic,
} from './endpoints';

export type EndpointRegistryRead = {
  environment: string;
  /** The file, relative to the project. */
  file: string;
  context: EndpointContext;
  registry: EndpointRegistry<string>;
};

export const endpointMissingHint = 'Call provision_database to bind the database again.';

export function missingEndpointsFileFailure(environment: string) {
  return {
    code: 'not-bound' as const,
    message: `No endpoints file for ${environment} in packages/app.`,
    hint: endpointMissingHint,
  };
}

function invalidEndpointsFile(file: string, reason: string) {
  return {
    code: 'failed' as const,
    message: `The endpoints file ${file} is not valid: ${reason}.`,
  };
}

export function validateContext(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'the root is not an object';
  const context = value as Partial<RegistryEndpointContext<string>>;
  if (typeof context.name !== 'string' || !context.name) return 'name is not a string';
  if (typeof context.endpoint !== 'string' || !context.endpoint) return 'endpoint is not a string';
  if (!context.targets || typeof context.targets !== 'object' || Array.isArray(context.targets)) return 'targets is not an object';
  for (const [name, target] of Object.entries(context.targets)) {
    if (!target || typeof target !== 'object') return `targets.${name} is not an object`;
    const candidate = target as { endpoint?: unknown; kind?: unknown; tags?: unknown };
    if (typeof candidate.endpoint !== 'string' || !candidate.endpoint) return `targets.${name}.endpoint is not a string`;
    if (candidate.kind !== undefined && typeof candidate.kind !== 'string') return `targets.${name}.kind is not a string`;
    if (candidate.tags !== undefined && (!Array.isArray(candidate.tags) || candidate.tags.some((tag) => typeof tag !== 'string'))) {
      return `targets.${name}.tags is not a list of strings`;
    }
  }
  return null;
}

/** The environment names of the app's endpoint files, sorted. */
export async function endpointEnvironments(cwd: string): Promise<string[]> {
  const dir = path.join(cwd, 'packages', 'app', '.constructive', 'endpoints');
  try {
    return (await readdir(dir))
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Read one endpoints file of the project app and build the one pure reader the apps use. No target is required here:
 * filtering is over every target the file carries.
 */
export async function readEndpointRegistry(cwd: string, environment: string): Promise<Result<EndpointRegistryRead>> {
  const relative = path.join('packages', 'app', endpointsFile(environment));
  const file = path.join(cwd, relative);
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'failed', failure: missingEndpointsFileFailure(environment) };
    return { kind: 'failed', failure: invalidEndpointsFile(relative, err instanceof Error ? err.message : String(err)) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { kind: 'failed', failure: invalidEndpointsFile(relative, `it does not parse as JSON (${err instanceof Error ? err.message : String(err)})`) };
  }
  const invalid = validateContext(parsed);
  if (invalid) return { kind: 'failed', failure: invalidEndpointsFile(relative, invalid) };

  try {
    const context = parsed as EndpointContext;
    const registry = createEndpointRegistry<string>([], context as RegistryEndpointContext<string>);
    return { kind: 'ok', value: { environment, file: relative, context, registry } };
  } catch (err) {
    return { kind: 'failed', failure: invalidEndpointsFile(relative, err instanceof Error ? err.message : String(err)) };
  }
}

/**
 * Read the app endpoints of one app: from the network registry when the host has one, else from the project's
 * endpoints file. Both paths return the same registry shape; `file` names the store location or the file.
 * `app` picks the entry by name or id; without it, the bound database is read. `fallbackDatabaseName` is the name the
 * caller probed from the backend, for a binding that carries no name.
 */
export async function readAppEndpoints(
  cwd: string,
  environment: string,
  store?: HostEndpointStore,
  options: {
    /** The network context (the active backend context's name) that holds the apps. */
    network?: string;
    /** The app to read, by name or id. Default: the database the project is bound to. */
    app?: { id?: string; name?: string };
    fallbackDatabaseName?: string;
  } = {},
): Promise<Result<EndpointRegistryRead>> {
  const project = await readProjectFile(cwd);
  if (project.kind === 'failed') return { kind: 'failed', failure: project.failure };
  const boundId = project.value?.database?.id;
  const boundName = project.value?.database?.name ?? options.fallbackDatabaseName;
  const query = options.app ?? (boundId ? { id: boundId } : boundName ? { name: boundName } : undefined);
  if (!query) {
    return {
      kind: 'failed',
      failure: {
        code: 'not-bound',
        message: boundId
          ? 'This directory is bound to a database without a name. Bind the database again.'
          : 'This directory is not bound to a database.',
        hint: endpointMissingHint,
      },
    };
  }

  if (store && options.network) {
    let stored: ReturnType<HostEndpointStore['getApp']>;
    try {
      stored = store.getApp(options.network, query);
    } catch (err) {
      return {
        kind: 'failed',
        failure: {
          code: 'failed',
          message: err instanceof Error ? err.message : String(err),
          hint: endpointMissingHint,
        },
      };
    }
    if (!stored) {
      return {
        kind: 'failed',
        failure: {
          code: 'not-bound',
          message: options.app
            ? `No app named ${options.app.name ?? options.app.id} is stored in the ${options.network} network context.`
            : `No app is stored for ${boundName ?? query.id} in the ${options.network} network context.`,
          hint: endpointMissingHint,
        },
      };
    }
    try {
      const context = endpointContextFromApp(stored.app, environment);
      const registry = createEndpointRegistry<string>([], context as RegistryEndpointContext<string>);
      return { kind: 'ok', value: { environment, file: stored.location, context, registry } };
    } catch (err) {
      return {
        kind: 'failed',
        failure: {
          code: 'failed',
          message: err instanceof Error ? err.message : String(err),
          hint: endpointMissingHint,
        },
      };
    }
  }

  const read = await readEndpointRegistry(cwd, environment);
  if (read.kind === 'failed') return read;
  const fileDatabase = read.value.context.metadata?.databaseName;
  if (boundName && fileDatabase !== boundName) {
    return {
      kind: 'failed',
      failure: {
        code: 'not-bound',
        message: `The endpoints file ${read.value.file} is for database ${fileDatabase ?? '(none)'}, but this project is bound to ${boundName}.`,
        hint: endpointMissingHint,
      },
    };
  }
  return read;
}

/** Export one app's endpoints as the endpoints file of the project app. */
export async function exportAppEndpoints(cwd: string, app: AppEntry, environment: string): Promise<string> {
  const context = endpointContextFromApp(app, environment);
  await writeEndpointContextAtomic(path.join(cwd, 'packages', 'app'), context, cwd);
  return path.join('packages', 'app', endpointsFile(environment));
}
