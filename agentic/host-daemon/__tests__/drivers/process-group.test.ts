import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AcpRpcClient } from '../../src/drivers/drivers/acp-rpc.js';
import { CodexRpcClient } from '../../src/drivers/drivers/codex-rpc.js';
import { until } from '../test-helpers.js';

/** An agent that obeys SIGTERM, with a command that does not. */
const AGENT = '(trap "" TERM; while :; do echo tick >> "$0"; sleep 0.05; done) & exec cat';

const clients = {
  ACP: (args: string[]) => AcpRpcClient.spawn('sh', args, { closeGraceMs: 100 }),
  Codex: (args: string[]) => CodexRpcClient.spawn({ command: 'sh', args, killGraceMs: 100 }),
};

it.each(['ACP', 'Codex'] as const)('closing the %s agent ends a command that outlives it', async (kind) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'process-group-'));
  const ticks = path.join(dir, 'ticks');
  const rpc = clients[kind](['-c', AGENT, ticks]);
  await until(async () => fs.existsSync(ticks));

  await rpc.close();
  await until(async () => {
    const { size } = fs.statSync(ticks);
    await new Promise((resolve) => setTimeout(resolve, 200));
    return fs.statSync(ticks).size === size;
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
