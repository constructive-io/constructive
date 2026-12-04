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
import { type EndpointContext, endpointsFile, writeEndpointContextAtomic } from './endpoints';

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
 * Read the app endpoints of the bound database: from the host's shared store when it has one, else from the
 * project's endpoints file. Both paths return the same registry shape; `file` names the store location or the file.
 * `fallbackDatabaseName` is the name the caller probed from the backend, for a binding that carries no name.
 */
export async function readAppEndpoints(
  cwd: string,
  environment: string,
  store?: HostEndpointStore,
  fallbackDatabaseName?: string,
): Promise<Result<EndpointRegistryRead>> {
  const project = await readProjectFile(cwd);
  if (project.kind === 'failed') return { kind: 'failed', failure: project.failure };
  const boundName = project.value?.database?.name ?? fallbackDatabaseName;

  if (store) {
    if (!boundName) {
      const boundId = project.value?.database?.id;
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
    let stored: ReturnType<HostEndpointStore['load']>;
    try {
      stored = store.load(boundName, environment);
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
          message: `No app context is stored for ${boundName} in ${environment}.`,
          hint: endpointMissingHint,
        },
      };
    }
    try {
      const registry = createEndpointRegistry<string>([], stored.context as RegistryEndpointContext<string>);
      return { kind: 'ok', value: { environment, file: stored.location, context: stored.context, registry } };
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

/** Export one stored app context as the endpoints file of the project app. */
export async function exportAppEndpoints(cwd: string, databaseName: string, environment: string, store: HostEndpointStore): Promise<string> {
  const stored = store.load(databaseName, environment);
  if (!stored) throw new Error(`No app context is stored for ${databaseName} in ${environment}.`);
  await writeEndpointContextAtomic(path.join(cwd, 'packages', 'app'), stored.context);
  return path.join('packages', 'app', endpointsFile(environment));
}
