import { getGraphQLEnvVars } from '../src/env';
import { getEnvOptions } from '../src/merge';
import { normalizeServerHttp } from '../src/server-http';

describe('server HTTP configuration', () => {
  it('leaves the settings to the server defaults when nothing is configured', () => {
    expect(getEnvOptions({}, process.cwd(), {}).server?.http).toBeUndefined();
    expect(getGraphQLEnvVars({}).server).toBeUndefined();
  });

  it('maps GRAPHQL_KEEP_ALIVE_TIMEOUT_MS', () => {
    expect(getGraphQLEnvVars({ GRAPHQL_KEEP_ALIVE_TIMEOUT_MS: '620000' }).server?.http).toEqual({
      keepAliveTimeoutMs: 620_000
    });
    expect(
      getEnvOptions({}, process.cwd(), { GRAPHQL_KEEP_ALIVE_TIMEOUT_MS: '0' }).server?.http
    ).toEqual({ keepAliveTimeoutMs: 0 });
  });

  it('keeps HTTP, shutdown and WebSocket settings side by side', () => {
    expect(
      getGraphQLEnvVars({
        GRAPHQL_KEEP_ALIVE_TIMEOUT_MS: '120000',
        GRAPHQL_SHUTDOWN_GRACE_MS: '20000',
        GRAPHQL_WS_CREDENTIAL_RECHECK_MS: '5000'
      }).server
    ).toEqual({
      http: { keepAliveTimeoutMs: 120_000 },
      shutdown: { graceMs: 20_000 },
      websockets: { credentialRecheckMs: 5000 }
    });
  });

  it.each(['', '-1', '1.5', 'soon', '86400001'])(
    'rejects an invalid GRAPHQL_KEEP_ALIVE_TIMEOUT_MS %p',
    (value) => {
      expect(() => getGraphQLEnvVars({ GRAPHQL_KEEP_ALIVE_TIMEOUT_MS: value })).toThrow(
        'GRAPHQL_KEEP_ALIVE_TIMEOUT_MS must be an integer from 0 to 86400000'
      );
    }
  );

  it('normalizes the option into an immutable copy', () => {
    const input = { keepAliveTimeoutMs: 100_000 };
    const normalized = normalizeServerHttp(input);
    input.keepAliveTimeoutMs = 1;

    expect(normalized).toEqual({ keepAliveTimeoutMs: 100_000 });
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(() => normalizeServerHttp({ keepAliveTimeoutMs: -1 })).toThrow(
      'server.http.keepAliveTimeoutMs must be an integer from 0 to 86400000'
    );
  });

  it('rejects malformed objects and unknown settings', () => {
    expect(() => normalizeServerHttp([] as never)).toThrow('server.http must be an object');
    expect(() => normalizeServerHttp({ headersTimeoutMs: 1 } as never)).toThrow(
      "server.http contains unsupported setting 'headersTimeoutMs'"
    );
  });
});
