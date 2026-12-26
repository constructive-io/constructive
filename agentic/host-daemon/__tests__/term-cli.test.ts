import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loadHeadlessConfig, runCli, saveHeadlessConfig } from '../src/cli';
import { startRunLogPlatform } from './run-log-platform';
import { startRelay, until } from './test-helpers';

let dir: string;
let root: string;
let relay: Awaited<ReturnType<typeof startRelay>>;
let running: Promise<number> | undefined;
let printed: string[];

beforeEach(async () => {
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void printed.push(args.join(' ')));
  }
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'term-cli-')));
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'term-cli-root-')));
  relay = await startRelay();
  saveHeadlessConfig(
    {
      apiUrl: 'http://127.0.0.1:1',
      relayUrl: relay.url,
      databaseId: 'db',
      machineId: 'm',
      ownerId: 'owner',
      enrollmentToken: 't',
      roots: [root],
    },
    dir,
  );
});

afterEach(async () => {
  if (running) {
    process.emit('SIGTERM');
    await running;
    running = undefined;
  }
  await relay.close();
  for (const d of [dir, root]) fs.rmSync(d, { recursive: true, force: true });
  jest.restoreAllMocks();
});

const terminal = (...words: string[]) => runCli(['terminal', ...words, '--dir', dir]);

async function start() {
  running = runCli(['start', '--scripted', '--dir', dir]);
  await until(async () => printed.some((line) => line.includes('status=online')));
}

/** A call as the relay passes it on. */
async function call(method: string, route: string, body?: object, clientId = 'owner') {
  const { status, text } = await relay.call(clientId, method, route, { body });
  return { status, body: JSON.parse(text) };
}

test('terminals are off until the owner switches them on, on the machine', async () => {
  await start();
  expect((await call('GET', '/facts')).body.capabilities).not.toContain('term');
  expect(await call('GET', '/term')).toMatchObject({ status: 404, body: { code: 'terminals_off' } });
});

test('terminal on, add, remove, off', async () => {
  const stored = () => loadHeadlessConfig(dir)!.terminal;
  expect(await terminal('add', 'test', 'npm test')).toBe(1);
  expect(await terminal('on')).toBe(0);
  expect(await terminal('add', 'test', 'SECRET=x npm test')).toBe(0);
  expect(await terminal('on')).toBe(0);
  expect(stored()).toMatchObject({ commands: { test: 'SECRET=x npm test' } });
  expect(Object.values(stored()!.shells)).toEqual([[expect.any(String), '-l']]);
  // Without quotes only the first word would have been stored.
  expect(await terminal('add', 'lint', 'npm', 'run', 'lint')).toBe(1);

  await runCli(['status', '--dir', dir]);
  expect(JSON.parse(printed.at(-1)!).terminal).toEqual({ shells: [expect.any(String)], commands: ['test'] });
  expect(printed.join()).not.toContain('SECRET');

  expect(await terminal('remove', 'test')).toBe(0);
  expect(stored()!.commands).toEqual({});
  expect(await terminal('off')).toBe(0);
  expect(stored()).toBeUndefined();
  expect(await terminal('nonsense')).toBe(1);
});

test('nobody but the owner gets near a terminal', async () => {
  await terminal('on');
  await terminal('add', 'mark', `touch ${dir}/started`);
  await start();
  const wanted = { viewer: randomUUID(), cols: 80, rows: 24, command: 'mark' };
  expect((await call('POST', '/term/sessions', wanted, 'stranger')).status).toBe(403);
  expect((await call('GET', '/term', undefined, 'stranger')).status).toBe(403);
  const stream = `/events/stream?topic=term.${randomUUID()}.${randomUUID()}`;
  expect((await relay.call('stranger', 'GET', stream, { kind: 'sse' })).status).toBe(403);
  expect((await call('GET', '/term')).body.sessions).toEqual([]);
  expect(fs.existsSync(`${dir}/started`)).toBe(false);
});

test('each terminal is reported to the platform, at the latest after the next start', async () => {
  await terminal('on');
  await terminal('add', 'mark', 'true');
  await start();
  const wanted = { viewer: randomUUID(), cols: 80, rows: 24, command: 'mark' };
  const { session } = (await call('POST', '/term/sessions', wanted)).body;
  process.emit('SIGTERM');
  await running;

  const platform = await startRunLogPlatform();
  Object.assign(platform.machine, { id: 'm', secret: 't' });
  const config = loadHeadlessConfig(dir)!;
  saveHeadlessConfig({ ...config, apiUrl: platform.url }, dir);
  printed.length = 0;
  await start();
  await until(async () => platform.receipts.has(session.id));
  await platform.close();
});

test.each([[4003, 'revoked'], [4409, 'replaced']])(
  'close code %d ends the terminals of the machine',
  async (code, status) => {
    await terminal('on');
    await terminal('add', 'wait', `echo $$ > ${dir}/pid; exec sleep 300`);
    await start();
    expect((await call('GET', '/facts')).body.capabilities).toContain('term');
    const wanted = { viewer: randomUUID(), cols: 80, rows: 24, command: 'wait' };
    expect((await call('POST', '/term/sessions', wanted)).status).toBe(200);
    const pid = Number(
      await until(async () => fs.existsSync(`${dir}/pid`) && fs.readFileSync(`${dir}/pid`, 'utf8').trim()),
    );
    const alive = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    expect(alive()).toBe(true);
    relay.socket!.close(code);
    await until(async () => !alive());
    expect(printed.join('\n')).toContain(`status=${status}`);
  },
);
