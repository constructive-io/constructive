import { backendFetch } from '@agentic-kit/db-tools';
import { api, modules } from '@constructive-io/sdk';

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

/**
 * The api client a deploy sends its requests through: each request ends at the backend time limit and at `signal`,
 * so a stalled answer cannot hold a cancelled deploy open.
 */
export function createDeployApiClient(
  endpoint: string,
  bearer?: string,
  options: { signal?: AbortSignal; fetch?: typeof fetch } = {}
) {
  const send = backendFetch(options.fetch);
  const { signal } = options;
  return api.createClient({
    endpoint,
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
    fetch: (input, init) =>
      send(input, signal ? { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal } : init)
  });
}

export function createModulesClient(endpoint: string, bearer?: string) {
  return modules.createClient({
    endpoint,
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}
  });
}
