import { api, storage } from '@constructive-io/sdk';
import type { SiteDeployApiClient, SiteDeployStorageClient } from '@constructive-io/site-deploy';

/** Answers one generated document with its `data`; a throw becomes the GraphQL error the backend would send. */
export type MockExecute = (query: string, variables: Record<string, unknown>) => Promise<unknown> | unknown;

function adapter(execute: MockExecute) {
  return {
    execute: async <T>(document: string, variables?: Record<string, unknown>) => {
      try {
        return { ok: true as const, data: (await execute(document, variables ?? {})) as T, errors: undefined as undefined };
      } catch (err) {
        return { ok: false as const, data: null as null, errors: [{ message: (err as Error).message }] };
      }
    }
  };
}

export function mockApiClient(execute: MockExecute): SiteDeployApiClient {
  return api.createClient({ adapter: adapter(execute) });
}

export function mockStorageClient(execute: MockExecute): SiteDeployStorageClient {
  return storage.createClient({ adapter: adapter(execute) });
}
