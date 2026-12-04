import { getGraphQLEnvVars } from '../src/env';
import { getEnvOptions } from '../src/merge';
import { normalizeServerWebSockets } from '../src/server-websockets';

describe('server WebSocket configuration', () => {
  it('leaves the settings to the server defaults when nothing is configured', () => {
    expect(getEnvOptions({}, process.cwd(), {}).server?.websockets).toBeUndefined();
    expect(getGraphQLEnvVars({}).server).toBeUndefined();
  });

  it('maps GRAPHQL_WS_CREDENTIAL_RECHECK_MS', () => {
    expect(
      getGraphQLEnvVars({ GRAPHQL_WS_CREDENTIAL_RECHECK_MS: '30000' }).server?.websockets
    ).toEqual({ credentialRecheckMs: 30_000 });
    expect(
      getEnvOptions({}, process.cwd(), { GRAPHQL_WS_CREDENTIAL_RECHECK_MS: '1000' }).server?.websockets
    ).toEqual({ credentialRecheckMs: 1000 });
  });

  it('keeps shutdown and WebSocket settings side by side', () => {
    expect(
      getGraphQLEnvVars({
        GRAPHQL_SHUTDOWN_GRACE_MS: '20000',
        GRAPHQL_WS_CREDENTIAL_RECHECK_MS: '5000'
      }).server
    ).toEqual({ shutdown: { graceMs: 20_000 }, websockets: { credentialRecheckMs: 5000 } });
  });

  it.each(['', '999', '-1', '1.5', 'soon', '2147483648'])(
    'rejects an invalid GRAPHQL_WS_CREDENTIAL_RECHECK_MS %p',
    (value) => {
      expect(() => getGraphQLEnvVars({ GRAPHQL_WS_CREDENTIAL_RECHECK_MS: value })).toThrow(
        'GRAPHQL_WS_CREDENTIAL_RECHECK_MS must be an integer from 1000 to 2147483647'
      );
    }
  );

  it('normalizes the option into an immutable copy', () => {
    const input = { credentialRecheckMs: 15_000 };
    const normalized = normalizeServerWebSockets(input);
    input.credentialRecheckMs = 1;

    expect(normalized).toEqual({ credentialRecheckMs: 15_000 });
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(() => normalizeServerWebSockets({ credentialRecheckMs: 500 })).toThrow(
      'server.websockets.credentialRecheckMs must be an integer from 1000 to 2147483647'
    );
  });

  it('rejects malformed objects and unknown settings', () => {
    expect(() => normalizeServerWebSockets([] as never)).toThrow('server.websockets must be an object');
    expect(() => normalizeServerWebSockets({ pingMs: 1 } as never)).toThrow(
      "server.websockets contains unsupported setting 'pingMs'"
    );
  });
});
