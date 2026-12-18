import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { verifyApp } from '../src';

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
