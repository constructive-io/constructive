import { postGraphQL } from '@agentic-kit/db-tools';
import { api, modules } from '@constructive-io/sdk';
import type { GraphQLExecutor } from '@constructive-io/site-deploy';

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

/**
 * GraphQL executor compatible with `@constructive-io/site-deploy`.
 */
export function createGraphQLExecutor(endpoint: string, bearer?: string): GraphQLExecutor {
  return async (query: string, variables: Record<string, unknown> = {}) => {
    const res = await postGraphQL<Record<string, unknown>>({
      endpoint,
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
      query,
      variables
    });
    if (res.errors?.length) {
      const err = new Error(res.errors[0].message || 'GraphQL error') as Error & {
        errors?: typeof res.errors;
        httpStatus?: number;
      };
      err.errors = res.errors;
      err.httpStatus = res.httpStatus;
      throw err;
    }
    if (res.httpStatus && res.httpStatus >= 400) {
      const err = new Error(`GraphQL HTTP ${res.httpStatus}`) as Error & { httpStatus?: number };
      err.httpStatus = res.httpStatus;
      throw err;
    }
    return res.data ?? {};
  };
}
