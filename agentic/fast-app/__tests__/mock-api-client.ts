import { api } from '@constructive-io/sdk';

export type MockGraphQLError = { message: string; extensions?: Record<string, unknown> };

/** What the mock transport answers one generated document with. */
export type MockResponse = { data: Record<string, unknown> } | { errors: MockGraphQLError[] };

export type MockTransport = (
  document: string,
  variables: Record<string, unknown>
) => MockResponse | Promise<MockResponse>;

/**
 * The real generated `api` client over a mock transport, so tests exercise the
 * typed operations and the documents the SDK builds for them.
 */
export function mockApiClient(transport: MockTransport) {
  return api.createClient({
    adapter: {
      execute: async <T>(document: string, variables?: Record<string, unknown>) => {
        const response = await transport(document, variables ?? {});
        if ('errors' in response) {
          return { ok: false as const, data: null, errors: response.errors };
        }
        return { ok: true as const, data: response.data as T, errors: undefined };
      }
    }
  });
}
