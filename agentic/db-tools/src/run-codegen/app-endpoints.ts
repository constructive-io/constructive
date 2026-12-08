import {
  createEndpointRegistry,
  type EndpointContext as RegistryEndpointContext,
  type EndpointRegistry,
} from '@constructive-io/graphql-codegen/endpoint-registry';

import type { Result } from '../failure';
import type { HostEndpointStore } from './endpoint-store';
import { type EndpointContext, endpointContextFromApp } from './endpoints';

export type EndpointRegistryRead = {
  /** The store location, for errors and diagnostics. */
  location: string;
  context: EndpointContext;
  registry: EndpointRegistry<string>;
};

type EndpointQuery = { id: string } | { name: string } | { nameOrId: string };

type ProjectEndpointReadOptions = {
  binding?: { id: string };
  /** Host-supplied recovery wording for a missing app entry. */
  hint?: string;
};

export const endpointMissingHint = 'Bind the directory to the database again.';

const missing = (message: string, hint: string) => ({
  kind: 'failed' as const,
  failure: { code: 'not-bound' as const, message, hint },
});

function readEndpointQuery(network: string, store: HostEndpointStore, query: EndpointQuery, hint = endpointMissingHint): Result<EndpointRegistryRead> {
  try {
    const stored =
      'nameOrId' in query
        ? store.getApp(network, { id: query.nameOrId }) ?? store.getApp(network, { name: query.nameOrId })
        : store.getApp(network, query);
    if (!stored) {
      return missing(
        'name' in query
          ? `No app named ${query.name} is stored in the ${network} network context.`
          : 'nameOrId' in query
            ? `No app named ${query.nameOrId} is stored in the ${network} network context.`
            : `No app is stored for ${query.id} in the ${network} network context.`,
        hint,
      );
    }
    const context = endpointContextFromApp(stored.app, network);
    const registry = createEndpointRegistry<string>([], context as RegistryEndpointContext<string>);
    return { kind: 'ok', value: { location: stored.location, context, registry } };
  } catch (err) {
    return {
      kind: 'failed',
      failure: {
        code: 'failed',
        message: err instanceof Error ? err.message : String(err),
        hint,
      },
    };
  }
}

/**
 * Read the endpoints of one app from its network context in the shared store. `network` is the active backend's
 * context name, and `query` picks the entry by database id or by app name.
 */
export function readAppEndpoints(
  network: string,
  store: HostEndpointStore,
  query: EndpointQuery,
  hint?: string,
): Result<EndpointRegistryRead>;
export function readAppEndpoints(
  cwd: string,
  network: string,
  store: HostEndpointStore,
  options?: ProjectEndpointReadOptions,
): Promise<Result<EndpointRegistryRead>>;
export function readAppEndpoints(
  first: string,
  second: string | HostEndpointStore,
  third: HostEndpointStore | EndpointQuery,
  optionsOrHint: ProjectEndpointReadOptions | string = {},
): Result<EndpointRegistryRead> | Promise<Result<EndpointRegistryRead>> {
  const options = typeof optionsOrHint === 'string' ? { hint: optionsOrHint } : optionsOrHint;
  if (typeof second !== 'string') return readEndpointQuery(first, second, third as EndpointQuery, options.hint);
  if (!options.binding?.id) return Promise.resolve(missing('This directory is not bound to a database.', options.hint ?? endpointMissingHint));
  return Promise.resolve(readEndpointQuery(second, third as HostEndpointStore, { id: options.binding.id }, options.hint));
}
