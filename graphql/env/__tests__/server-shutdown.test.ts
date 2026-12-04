import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { getGraphQLEnvVars } from '../src/env';
import { getEnvOptions } from '../src/merge';
import { normalizeServerShutdown } from '../src/server-shutdown';

const TOTAL_ERROR =
  'server.shutdown.delayMs + server.shutdown.graceMs + 5000 ms of cleanup must be at most 2147483647 ms';

describe('server shutdown configuration', () => {
  it('leaves the timings to the server defaults when nothing is configured', () => {
    expect(getEnvOptions({}, process.cwd(), {}).server?.shutdown).toBeUndefined();
    expect(getGraphQLEnvVars({}).server).toBeUndefined();
  });

  it('maps both environment variables', () => {
    expect(
      getGraphQLEnvVars({
        GRAPHQL_SHUTDOWN_DELAY_MS: '0',
        GRAPHQL_SHUTDOWN_GRACE_MS: '25000'
      }).server?.shutdown
    ).toEqual({ delayMs: 0, graceMs: 25_000 });
  });

  it.each(['', '-1', '1.5', 'soon', '2147483648'])(
    'rejects an invalid GRAPHQL_SHUTDOWN_GRACE_MS %p',
    (value) => {
      expect(() => getGraphQLEnvVars({ GRAPHQL_SHUTDOWN_GRACE_MS: value })).toThrow(
        'GRAPHQL_SHUTDOWN_GRACE_MS must be an integer from 0 to 2147483647'
      );
    }
  );

  it('normalizes a partial configuration into an immutable copy', () => {
    const input = { graceMs: 20_000 };
    const normalized = normalizeServerShutdown(input);
    input.graceMs = 1;

    expect(normalized).toEqual({ graceMs: 20_000 });
    expect(Object.isFrozen(normalized)).toBe(true);
  });

  it('rejects a shutdown longer than one timer can wait, counting defaults', () => {
    expect(normalizeServerShutdown({ delayMs: 0, graceMs: 2_147_483_647 - 5000 })).toEqual({
      delayMs: 0,
      graceMs: 2_147_483_647 - 5000
    });
    expect(() => normalizeServerShutdown({ delayMs: 0, graceMs: 2_147_483_647 - 4999 })).toThrow(
      TOTAL_ERROR
    );
    // The default 5 s delay counts when only the grace period is set.
    expect(() => normalizeServerShutdown({ graceMs: 2_147_483_647 - 5000 })).toThrow(TOTAL_ERROR);
    expect(() =>
      getEnvOptions({}, process.cwd(), { GRAPHQL_SHUTDOWN_GRACE_MS: '2147483647' })
    ).toThrow(TOTAL_ERROR);
  });

  it('rejects malformed objects and unknown settings', () => {
    expect(() => normalizeServerShutdown([] as unknown as {})).toThrow(
      'server.shutdown must be an object'
    );
    expect(() => normalizeServerShutdown(null as unknown as {})).toThrow(
      'server.shutdown must be an object'
    );
    expect(() => normalizeServerShutdown({ timeoutMs: 1000 } as unknown as {})).toThrow(
      "server.shutdown contains unsupported setting 'timeoutMs'"
    );
    expect(() => normalizeServerShutdown({ delayMs: -1 })).toThrow(
      'server.shutdown.delayMs must be an integer from 0 to 2147483647'
    );
  });

  it('merges config, environment and overrides into the server options before validating', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphql-server-shutdown-'));
    try {
      fs.writeFileSync(
        path.join(tempDir, 'pgpm.json'),
        JSON.stringify({ server: { port: 4321, shutdown: { delayMs: 2000, graceMs: 9000 } } })
      );

      const options = getEnvOptions(
        { server: { shutdown: { delayMs: 0 } } },
        tempDir,
        { GRAPHQL_SHUTDOWN_GRACE_MS: '12000' }
      );

      expect(options.server?.shutdown).toEqual({ delayMs: 0, graceMs: 12_000 });
      expect(Object.isFrozen(options.server?.shutdown)).toBe(true);
      expect(options.server?.port).toBe(4321);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects an invalid runtime override during final validation', () => {
    expect(() =>
      getEnvOptions({ server: { shutdown: { graceMs: -1 } } }, process.cwd(), {})
    ).toThrow('server.shutdown.graceMs must be an integer from 0 to 2147483647');
  });
});
