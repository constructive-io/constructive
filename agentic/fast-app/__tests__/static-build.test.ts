import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prepareStaticDeploy } from '../src/deploy';

describe('prepareStaticDeploy', () => {
  let appDir: string;

  beforeEach(() => { appDir = mkdtempSync(path.join(os.tmpdir(), 'static-build-')); });
  afterEach(() => { rmSync(appDir, { recursive: true, force: true }); });

  it('runs the build before looking for output and excludes host-managed config from deploy files', async () => {
    const outputDir = path.join(appDir, 'out');
    const controller = new AbortController();
    const onHashing = jest.fn();
    const result = await prepareStaticDeploy({
      appDir,
      signal: controller.signal,
      build: async (dir, signal) => {
        expect(dir).toBe(appDir);
        expect(signal).toBe(controller.signal);
        mkdirSync(path.join(dir, 'dist'));
        mkdirSync(path.join(outputDir, '.well-known'), { recursive: true });
        writeFileSync(path.join(outputDir, '.well-known', 'config.json'), '{}');
        writeFileSync(path.join(outputDir, 'index.html'), 'site');
      },
      onHashing
    });
    expect(onHashing).toHaveBeenCalledWith(outputDir);
    expect(result).toMatchObject({
      outputDir, omittedWellKnown: true,
      files: [{ key: 'index.html', size: 4, contentHash: expect.stringMatching(/^[a-f0-9]{64}$/) }]
    });
  });

  it('does not enter hashing after a canceled build', async () => {
    const controller = new AbortController();
    const onHashing = jest.fn();
    await expect(prepareStaticDeploy({
      appDir, signal: controller.signal,
      build: async () => { controller.abort(new Error('stopped')); },
      onHashing
    })).rejects.toThrow('stopped');
    expect(onHashing).not.toHaveBeenCalled();
  });
});
