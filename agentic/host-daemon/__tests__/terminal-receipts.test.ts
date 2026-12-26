import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTerminalReceipts } from '../src/terminal-receipts';
import { type RunLogPlatform, startRunLogPlatform } from './run-log-platform';
import { until } from './test-helpers';

let dir: string;
let platform: RunLogPlatform;
let logged: string[];

const start = () =>
  createTerminalReceipts({
    apiUrl: platform.url,
    machines: 'orgMachines',
    machineId: platform.machine.id,
    secret: platform.machine.secret,
    stateDir: dir,
    log: (message) => logged.push(message),
    retryInitialMs: 5,
    retryMaxMs: 10,
  });
const terminal = (startedAt = 1_000) => ({ id: randomUUID(), startedAt });
const waiting = () => fs.readFileSync(path.join(dir, 'terminal-receipts.json'), 'utf8');

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-receipts-'));
  platform = await startRunLogPlatform();
  platform.machines = 'orgMachines';
  logged = [];
});

afterEach(async () => {
  await platform.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('reports each terminal once', async () => {
  const receipts = start();
  const opened = [terminal(1_000), terminal(2_000)];
  opened.forEach(receipts.add);
  await until(async () => waiting() === '[]');
  expect([...platform.receipts]).toEqual([
    [opened[0].id, '1970-01-01T00:00:01.000Z'],
    [opened[1].id, '1970-01-01T00:00:02.000Z'],
  ]);
  await receipts.flush();
  expect(platform.calls).toHaveLength(2);
});

it.each([
  ['the platform is down', 'down'],
  ['the answer is lost', 'lost'],
  ['the machine is refused', 'MACHINE_REVOKED'],
])('keeps a receipt over a restart while %s', async (_when, fault) => {
  platform.fault = () => fault;
  const opened = terminal();
  const first = start();
  first.add(opened);
  await until(async () => platform.calls.length > 0);
  first.close();
  expect(waiting()).toContain(opened.id);
  expect(waiting()).not.toContain(platform.machine.secret);
  expect(fs.statSync(path.join(dir, 'terminal-receipts.json')).mode & 0o777).toBe(0o600);

  platform.fault = () => undefined;
  await start().flush();
  expect([...platform.receipts.keys()]).toEqual([opened.id]);
  expect(waiting()).toBe('[]');
});

it('tries again by itself after an outage, and says once that it does', async () => {
  platform.fault = () => (platform.calls.length < 4 ? 'down' : undefined);
  const receipts = start();
  const opened = terminal();
  receipts.add(opened);
  await until(async () => waiting() === '[]');
  expect([...platform.receipts.keys()]).toEqual([opened.id]);
  expect(platform.calls).toHaveLength(4);
  expect(logged).toEqual([expect.stringContaining('tried again')]);
});

it('leaves the platform alone while the machine is refused', async () => {
  platform.fault = () => 'MACHINE_REVOKED';
  const receipts = start();
  receipts.add(terminal());
  await until(async () => platform.calls.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(platform.calls).toHaveLength(1);
});

it('drops a receipt the platform does not take, and sends the next', async () => {
  const [refused, taken] = [terminal(), terminal()];
  platform.fault = ({ input }) => (input.sessionId === refused.id ? 'RECEIPT_REFUSED' : undefined);
  const receipts = start();
  receipts.add(refused);
  receipts.add(taken);
  await until(async () => waiting() === '[]');
  expect([...platform.receipts.keys()]).toEqual([taken.id]);
  expect(logged).toEqual([expect.stringContaining('RECEIPT_REFUSED')]);
});

it('does not hold up a host that stops', async () => {
  const opened = terminal();
  platform.fault = () => 'silent';
  const receipts = start();
  receipts.add(opened);
  await until(async () => platform.calls.length === 1);
  receipts.close();
  expect(waiting()).toContain(opened.id);
});

it('keeps no more than a thousand', async () => {
  platform.fault = () => 'down';
  const receipts = start();
  const opened = Array.from({ length: 1_002 }, () => terminal());
  opened.forEach(receipts.add);
  expect(JSON.parse(waiting())).toHaveLength(1_000);
  expect(waiting()).toContain(opened.at(-1)!.id);
});
