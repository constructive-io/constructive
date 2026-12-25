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

export function createModulesClient(endpoint: string, bearer?: string) {
  return modules.createClient({
    endpoint,
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}
  });
}
