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

export const endpointMissingHint = 'Call provision_database to bind the database again.';

const missing = (message: string) => ({
  kind: 'failed' as const,
  failure: { code: 'not-bound' as const, message, hint: endpointMissingHint },
});

/**
 * Read the endpoints of one app from its network context in the shared store. `network` is the active backend's
 * context name, and `query` picks the entry by database id or by app name.
 */
export function readAppEndpoints(
  network: string,
  store: HostEndpointStore,
  query: { id: string } | { name: string } | { nameOrId: string },
): Result<EndpointRegistryRead> {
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
        hint: endpointMissingHint,
      },
    };
  }
}
