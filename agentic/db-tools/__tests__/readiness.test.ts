import { parse } from 'graphql';

import { postGraphQL } from '../src/graphql-http';
import { probeReadiness, READINESS_QUERY } from '../src/readiness';

describe('readiness probe', () => {
  it('asks only for the type name of the query root', () => {
    expect(parse(READINESS_QUERY).definitions).toMatchObject([{ operation: 'query', selectionSet: { selections: [{ name: { value: '__typename' } }] } }]);
  });

  it('sends the document to the endpoint with no credential', async () => {
    const post = jest.fn().mockResolvedValue({ httpStatus: 200, data: { __typename: 'Query' }, errors: [] });

    await probeReadiness('http://api-shop.localhost/graphql', post as unknown as typeof postGraphQL, { timeoutMs: 5 });

    expect(post.mock.calls).toEqual([[{ endpoint: 'http://api-shop.localhost/graphql', query: READINESS_QUERY, timeoutMs: 5 }]]);
  });
});
