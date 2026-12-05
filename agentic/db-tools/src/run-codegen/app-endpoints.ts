import {
  createEndpointRegistry,
  type EndpointContext as RegistryEndpointContext,
  type EndpointRegistry,
} from '@constructive-io/graphql-codegen/endpoint-registry';

import type { Result } from '../failure';
import { readProjectFile } from '../project-file';
import type { HostEndpointStore } from './endpoint-store';
import { type AppEntry, type EndpointContext, endpointContextFromApp } from './endpoints';

export type EndpointRegistryRead = {
  /** The network context the app entry was read from. */
  network: string;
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
 * Read the app endpoints of one app from its network context in the shared store. `network` is the active backend's
 * context name. `app` picks the entry by name or id; without it, the bound database is read. `fallbackDatabaseName` is
 * the name the caller probed from the backend, for a binding that carries no name.
 */
export async function readAppEndpoints(
  cwd: string,
  network: string,
  store: HostEndpointStore,
  options: {
    /** The app to read, by name or id. Default: the database the project is bound to. */
    app?: { id?: string; name?: string };
    fallbackDatabaseName?: string;
  } = {},
): Promise<Result<EndpointRegistryRead>> {
  let boundId: string | undefined;
  let boundName: string | undefined;
  if (!options.app) {
    const project = await readProjectFile(cwd);
    if (project.kind === 'failed') return { kind: 'failed', failure: project.failure };
    boundId = project.value?.database?.id;
    boundName = project.value?.database?.name ?? options.fallbackDatabaseName;
  }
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

  let stored: ReturnType<HostEndpointStore['getApp']>;
  try {
    stored = store.getApp(network, query);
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
    return missing(
      options.app?.name
        ? `No app named ${options.app.name} is stored in the ${network} network context.`
        : `No app is stored for ${options.fallbackDatabaseName ?? boundName ?? options.app?.id ?? query.id} in the ${network} network context.`,
    );
  }
  try {
    const context = endpointContextFromApp(stored.app as AppEntry, network);
    const registry = createEndpointRegistry<string>([], context as RegistryEndpointContext<string>);
    return { kind: 'ok', value: { network, location: stored.location, context, registry } };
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
