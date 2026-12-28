/**
 * ORM client wrapper for React Query hooks
 *
 * This is the RUNTIME code that gets copied to generated output.
 * Provides ConstructiveClientProvider / useConstructiveClient React Context
 * with fallback to the global configure/getClient singleton.
 *
 * NOTE: This file is read at codegen time and written to output.
 * Any changes here will affect all generated hook clients.
 */

import {
  createContext,
  createElement,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';

import { createClient } from '../orm';
import type { OrmClientConfig } from '../orm/client';

export type { OrmClientConfig } from '../orm/client';
export type { GraphQLAdapter, GraphQLError, QueryResult } from '../orm/client';
export { GraphQLRequestError } from '../orm/client';

export type OrmClientInstance = ReturnType<typeof createClient>;
let client: OrmClientInstance | null = null;

const ConstructiveClientContext = createContext<OrmClientInstance | null>(null);

export type ConstructiveClientProviderProps =
  | {
      /** Pre-built ORM client instance created via createClient() */
      client: OrmClientInstance;
      config?: never;
      children?: ReactNode;
    }
  | {
      /** ORM client configuration used to create a scoped client instance */
      config: OrmClientConfig;
      client?: never;
      children?: ReactNode;
    };

/**
 * React Context provider that supplies a scoped ORM client to generated hooks.
 *
 * Accepts either a pre-built `client` instance or an `OrmClientConfig` object.
 * Nested providers override the client for their subtree. When no provider is
 * mounted, hooks fall back to the global `configure()` singleton.
 *
 * @example
 * ```tsx
 * import { ConstructiveClientProvider } from './generated/hooks';
 *
 * <ConstructiveClientProvider config={{ endpoint: 'https://api.example.com/graphql' }}>
 *   <App />
 * </ConstructiveClientProvider>
 * ```
 */
export function ConstructiveClientProvider({
  client: clientProp,
  config,
  children,
}: ConstructiveClientProviderProps) {
  const resolvedClient = useMemo(() => {
    if (clientProp) {
      return clientProp;
    }
    if (config) {
      return createClient(config);
    }
    throw new Error(
      'ConstructiveClientProvider requires either a `client` or `config` prop.',
    );
  }, [clientProp, config]);

  return createElement(
    ConstructiveClientContext.Provider,
    { value: resolvedClient },
    children,
  );
}

/**
 * Configure the global ORM client singleton for React Query hooks and
 * imperative fetch/prefetch helpers.
 *
 * @example
 * ```ts
 * import { configure } from './generated/hooks';
 *
 * configure({
 *   endpoint: 'https://api.example.com/graphql',
 *   headers: { Authorization: 'Bearer <token>' },
 * });
 * ```
 */
export function configure(config: OrmClientConfig): void {
  client = createClient(config);
}

/**
 * Get the configured global ORM client singleton.
 * @throws Error if configure() has not been called
 */
export function getClient(): OrmClientInstance {
  if (!client) {
    throw new Error(
      'ORM client not configured. Wrap your app in <ConstructiveClientProvider> or call configure() before using hooks.',
    );
  }
  return client;
}

/**
 * Resolve the active ORM client for React hooks.
 *
 * Reads from the nearest `<ConstructiveClientProvider>` in React Context,
 * falling back to the global `configure()` singleton when no provider is mounted.
 *
 * @throws Error if neither a provider nor `configure()` has been set up
 */
export function useConstructiveClient(): OrmClientInstance {
  const contextClient = useContext(ConstructiveClientContext);
  if (contextClient) {
    return contextClient;
  }
  return getClient();
}
