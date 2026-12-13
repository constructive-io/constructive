import { type HttpGraphQLResponse, postGraphQL } from '@agentic-kit/db-tools';
import { admin, api, auth, modules } from '@constructive-io/sdk';

/** A request the generated SDK built: its document, its variables and the type of its answer. */
export interface TypedRequest<T> {
  toGraphQL(): string;
  getVariables(): Record<string, unknown> | undefined;
  unwrap(): Promise<T>;
}

// The clients only build requests here; `sendTyped` sends them, so that each answer keeps its HTTP status and whether a change may have run.
const adapter = {
  execute: async (): Promise<never> => {
    throw new Error('A request of the generated SDK is sent with sendTyped.');
  }
};

/** The generated SDK of each plane this CLI writes requests for. */
export const sdk = {
  admin: admin.createClient({ adapter }),
  api: api.createClient({ adapter }),
  auth: auth.createClient({ adapter }),
  modules: modules.createClient({ adapter })
};

export const sendTyped = <T>(to: { endpoint: string; bearer?: string }, request: TypedRequest<T>): Promise<HttpGraphQLResponse<T>> =>
  postGraphQL<T>({
    endpoint: to.endpoint,
    headers: to.bearer ? { Authorization: `Bearer ${to.bearer}` } : {},
    query: request.toGraphQL(),
    variables: request.getVariables() ?? {}
  });
