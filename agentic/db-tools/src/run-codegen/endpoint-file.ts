import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import {
  createEndpointRegistry,
  type EndpointContext as RegistryEndpointContext,
  type EndpointRegistry,
} from '@constructive-io/graphql-codegen/endpoint-registry';

import type { Result } from '../failure';
import { type EndpointContext, endpointsFile } from './endpoints';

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

function validateContext(value: unknown): string | null {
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
