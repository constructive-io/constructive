import assert from 'node:assert/strict';

import { DEFAULT_MODEL_PROBE_CACHE_TTL_MS, ModelProbeCache } from '../src/drivers/drivers/model-probe-cache.js';
import { makeTestModel } from './_driver-test-helpers.js';

const makeModel = (id: string) => makeTestModel('codex', id);

describe('ModelProbeCache', () => {
  it('caches within TTL, expires after TTL, and bypasses cache on force', async () => {
    let clock = 1_000;
    const cache = new ModelProbeCache({ ttlMs: 5_000, now: () => clock });
    let calls = 0;
    const resolve = (id: string, force = false) =>
      cache.resolve({
        binaryPath: '/usr/bin/cli',
        authSummary: 'API key',
        force,
        fetcher: async () => {
          calls += 1;
          return [makeModel(id)];
        },
      });

    assert.deepEqual(
      (await resolve('m-v1'))?.map((m) => m.id),
      ['m-v1'],
    );
    assert.equal(calls, 1);

    clock += 4_999;
    assert.deepEqual(
      (await resolve('m-v2'))?.map((m) => m.id),
      ['m-v1'],
    );
    assert.equal(calls, 1);

    assert.deepEqual(
      (await resolve('m-v2', true))?.map((m) => m.id),
      ['m-v2'],
    );
    assert.equal(calls, 2);

    assert.deepEqual(
      (await resolve('m-v3'))?.map((m) => m.id),
      ['m-v2'],
    );
    assert.equal(calls, 2);

    clock += 5_000;
    assert.deepEqual(
      (await resolve('m-v3'))?.map((m) => m.id),
      ['m-v3'],
    );
    assert.equal(calls, 3);
    assert.equal(DEFAULT_MODEL_PROBE_CACHE_TTL_MS, 5 * 60 * 1_000);
  });

  it('scopes entries by `${binaryPath}\\0${authSummary}` and restores prior key models on failed refresh', async () => {
    const cache = new ModelProbeCache({ initialModels: [makeModel('fallback')] });

    for (const [binaryPath, authSummary, modelId] of [
      ['/usr/bin/cli', 'OpenAI API key', 'model-a'],
      ['/usr/bin/cli', 'Enterprise token', 'model-b'],
      ['/opt/cli', 'Enterprise token', 'model-opt'],
    ] as const) {
      assert.deepEqual(
        (
          await cache.resolve({
            binaryPath,
            authSummary,
            fetcher: async () => [makeModel(modelId)],
          })
        )?.map((m) => m.id),
        [modelId],
      );
    }

    const aAfterFail = await cache.resolve({
      binaryPath: '/usr/bin/cli',
      authSummary: 'OpenAI API key',
      force: true,
      fetcher: async () => {
        throw new Error('temporary outage');
      },
    });
    assert.deepEqual(
      aAfterFail?.map((m) => m.id),
      ['model-a'],
    );
    assert.deepEqual(
      cache.getModels()?.map((m) => m.id),
      ['model-a'],
    );

    const unknownKey = await cache.resolve({
      binaryPath: '/usr/bin/cli',
      authSummary: 'Other account',
      fetcher: async () => undefined,
    });
    assert.deepEqual(unknownKey?.map((m) => m.id), ['fallback']);

    const freshCache = new ModelProbeCache({ initialModels: [makeModel('default-fb')] });
    const fb = await freshCache.resolve({
      binaryPath: '/usr/bin/cli',
      authSummary: 'API key',
      fetcher: async () => undefined,
    });
    assert.deepEqual(
      fb?.map((m) => m.id),
      ['default-fb'],
    );
  });

  it('promotes fresh pre-probe session discovery (unscoped and binary-only) and ignores expired unscoped entries', async () => {
    // 1. Unscoped discovery (ACP pattern)
    let clock1 = 1_000;
    const acpStyle = new ModelProbeCache({ ttlMs: 10_000, now: () => clock1 });
    acpStyle.recordSessionDiscovery([makeModel('sess-live')]);
    let calls1 = 0;
    const fetch1 = async () => {
      calls1 += 1;
      return [makeModel('cli-probed')];
    };
    assert.deepEqual(
      (
        await acpStyle.resolve({
          binaryPath: '/usr/bin/agy',
          authSummary: 'Google',
          fetcher: fetch1,
        })
      )?.map((m) => m.id),
      ['sess-live'],
    );
    assert.equal(calls1, 0);
    assert.deepEqual(
      (
        await acpStyle.resolve({
          binaryPath: '/usr/bin/agy',
          authSummary: 'Google',
          force: true,
          fetcher: fetch1,
        })
      )?.map((m) => m.id),
      ['cli-probed'],
    );
    assert.equal(calls1, 1);

    // 2. Binary-scoped discovery with unknown authSummary (Claude pattern)
    const claudeStyle = new ModelProbeCache({ ttlMs: 10_000, now: () => 1_000 });
    claudeStyle.recordSessionDiscovery([makeModel('supported-live')], {
      binaryPath: '/usr/bin/claude',
    });
    let calls2 = 0;
    assert.deepEqual(
      (
        await claudeStyle.resolve({
          binaryPath: '/usr/bin/claude',
          authSummary: 'Claude.ai (Pro)',
          fetcher: async () => {
            calls2 += 1;
            return [makeModel('cli-claude')];
          },
        })
      )?.map((m) => m.id),
      ['supported-live'],
    );
    assert.equal(calls2, 0);

    // 3. Stale pre-probe discovery past TTL is discarded
    let clock3 = 1_000;
    const staleCache = new ModelProbeCache({ ttlMs: 1_000, now: () => clock3 });
    staleCache.recordSessionDiscovery([makeModel('stale-sess')]);
    clock3 += 2_000;
    let calls3 = 0;
    assert.deepEqual(
      (
        await staleCache.resolve({
          binaryPath: '/usr/bin/agy',
          authSummary: 'Google',
          fetcher: async () => {
            calls3 += 1;
            return [makeModel('fresh-probed')];
          },
        })
      )?.map((m) => m.id),
      ['fresh-probed'],
    );
    assert.equal(calls3, 1);
  });

  it('respects allowCacheSync: false and skipFetch: true without polluting shared cache', async () => {
    const cache = new ModelProbeCache();
    await cache.resolve({
      binaryPath: '/usr/bin/cli',
      authSummary: 'Default Auth',
      fetcher: async () => [makeModel('default-model')],
    });

    cache.recordSessionDiscovery([makeModel('custom-auth-model')], { allowCacheSync: false });
    assert.deepEqual(
      cache.getModels()?.map((m) => m.id),
      ['custom-auth-model'],
    );

    let calls = 0;
    const cachedAgain = await cache.resolve({
      binaryPath: '/usr/bin/cli',
      authSummary: 'Default Auth',
      fetcher: async () => {
        calls += 1;
        return [makeModel('should-not-run')];
      },
    });
    assert.equal(calls, 0);
    assert.deepEqual(
      cachedAgain?.map((m) => m.id),
      ['default-model'],
    );

    await cache.resolve({
      binaryPath: '/usr/bin/hermetic',
      authSummary: 'Hermetic Auth',
      skipFetch: true,
      fetcher: async () => {
        calls += 1;
        return [makeModel('never')];
      },
    });
    assert.equal(calls, 0);
    assert.equal(cache.getLastBinaryPath(), '/usr/bin/hermetic');
    assert.equal(cache.getLastAuthSummary('/usr/bin/hermetic'), 'Hermetic Auth');
  });
});
