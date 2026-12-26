import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { generateApp, PROJECT_BUILD_FILE, readBuildRecord, verifyApp, writeBuildRecord } from '../src';

it('restarts a borrowed server once for 404s and preserves all other route results', async () => {
  const project = mkdtempSync(path.join(os.tmpdir(), 'app-verify-'));
  const fetch = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('OK'))
    .mockResolvedValueOnce(new Response('missing', { status: 404 }))
    .mockResolvedValueOnce(new Response('error', { status: 500 }))
    .mockResolvedValueOnce(new Response('OK'));
  try {
    const dir = path.join(project, 'packages', 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), '{}');
    const restart = jest.fn(async () => 'http://localhost:4322');
    const result = await verifyApp(project, {
      devServer: { url: 'http://localhost:4321', restart },
      routes: ['/', '/new', '/broken'],
      typecheck: false,
      cdpCheck: false
    });
    expect(restart).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://localhost:4321/',
      'http://localhost:4321/new',
      'http://localhost:4321/broken',
      'http://localhost:4322/new'
    ]);
    expect(result.routes.map(({ status }) => status)).toEqual([200, 200, 500]);
    expect(result.failures).toEqual(['Route /broken failed: HTTP 500']);
  } finally {
    fetch.mockRestore();
    rmSync(project, { recursive: true, force: true });
  }
});

it('invalidates existing verify and deploy markers on generation, then records the revision verified', async () => {
  const project = mkdtempSync(path.join(os.tmpdir(), 'app-verify-'));
  try {
    const dir = path.join(project, 'packages', 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), '{}');
    const receipt = path.join(project, PROJECT_BUILD_FILE);
    mkdirSync(path.dirname(receipt), { recursive: true });
    writeFileSync(receipt, JSON.stringify({
      version: 1,
      siteName: 'existing-site',
      steps: { init: 'done', generate: 'done', verify: 'done', deploy: 'done' }
    }));

    await generateApp(project, { skipCodegen: true, skipResources: true });
    const generated = JSON.parse(readFileSync(receipt, 'utf8'));
    expect(generated.revision).toBe(1);
    expect(generated.steps).toEqual({ init: 'done', generate: 'done' });
    expect(generated.siteName).toBe('existing-site');

    await expect(verifyApp(project, { typecheck: false, routesCheck: false })).resolves.toMatchObject({ ok: true });
    expect(readBuildRecord(project)).toMatchObject({ revision: 1, verifyRevision: 1, steps: { verify: 'done' } });
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it('does not overwrite the current verdict when verification finishes against older output', async () => {
  const project = mkdtempSync(path.join(os.tmpdir(), 'app-verify-'));
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
    await generateApp(project, { skipCodegen: true, skipResources: true });
    await verifyApp(project, { typecheck: false, routesCheck: false });
    return new Response('old route failed', { status: 500 });
  });
  try {
    const dir = path.join(project, 'packages', 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), '{}');
    writeBuildRecord(project, { steps: { generate: 'done' } });
    const result = await verifyApp(project, {
      devServer: { url: 'http://localhost:4321' },
      routes: ['/'],
      typecheck: false,
      cdpCheck: false
    });
    expect(result.ok).toBe(false);
    expect(result.failures).toContain('App output changed during verification. Run verification again.');
    expect(readBuildRecord(project)).toMatchObject({ revision: 2, verifyRevision: 2, steps: { verify: 'done' } });
  } finally {
    fetch.mockRestore();
    rmSync(project, { recursive: true, force: true });
  }
});
