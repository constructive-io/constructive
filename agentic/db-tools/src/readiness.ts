import { type DocumentNode, Kind, OperationTypeNode, print, TypeNameMetaFieldDef } from 'graphql';

import type { postGraphQL } from './graphql-http';

/** The one field every GraphQL schema answers, so it asks only whether the endpoint serves one to this caller. */
const READINESS_DOCUMENT: DocumentNode = {
  kind: Kind.DOCUMENT,
  definitions: [
    {
      kind: Kind.OPERATION_DEFINITION,
      operation: OperationTypeNode.QUERY,
      selectionSet: {
        kind: Kind.SELECTION_SET,
        selections: [{ kind: Kind.FIELD, name: { kind: Kind.NAME, value: TypeNameMetaFieldDef.name } }],
      },
    },
  ],
};

export const READINESS_QUERY = print(READINESS_DOCUMENT);

export type ReadinessData = { __typename?: string };

/**
 * Probe a data plane endpoint. It carries no credential, so it runs as the anonymous role; the caller reads the
 * answer, where a refusal still shows the endpoint is serving.
 */
export function probeReadiness(
  endpoint: string,
  post: typeof postGraphQL,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
) {
  return post<ReadinessData>({ endpoint, query: READINESS_QUERY, ...options });
}
