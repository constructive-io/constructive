import { backendFetch } from '@agentic-kit/db-tools';
import { api, modules, storage } from '@constructive-io/sdk';
import type { SiteDeployApiClient, SiteDeployStorageClient } from '@constructive-io/site-deploy';

/** Extracts a concise human-readable message from any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export type OrmExecutable<T> = {
  unwrap(): Promise<T>;
};

export async function runOrm<T>(request: OrmExecutable<T>): Promise<T> {
  return request.unwrap();
}

export function createApiClient(endpoint: string, bearer?: string) {
  return api.createClient({
    endpoint,
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}
  });
}

export function createModulesClient(endpoint: string, bearer?: string) {
  return modules.createClient({
    endpoint,
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}
  });
}

export type SiteDeployClients = {
  /** Generated client for the tenant data endpoint: sites, releases and previews. */
  api: SiteDeployApiClient;
  /** Generated client for the tenant storage endpoint: upload tickets and confirmation. */
  storage: SiteDeployStorageClient;
};

/**
 * Generated clients for a static site deploy. Both endpoints are the ones the backend published. Requests keep
 * the backend time limit and end when `signal` aborts.
 */
export function createSiteDeployClients(options: {
  dataEndpoint: string;
  storageEndpoint: string;
  bearer?: string;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): SiteDeployClients {
  const send = backendFetch(options.fetchFn);
  const fetchWithSignal: typeof fetch = (input, init) =>
    send(input, options.signal ? { ...init, signal: options.signal } : init);
  const headers: Record<string, string> = options.bearer ? { Authorization: `Bearer ${options.bearer}` } : {};
  return {
    api: api.createClient({ endpoint: options.dataEndpoint, headers, fetch: fetchWithSignal }),
    storage: storage.createClient({ endpoint: options.storageEndpoint, headers, fetch: fetchWithSignal })
  };
}
