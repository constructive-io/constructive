import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runCli, saveHeadlessConfig } from '../src/cli';
import { becomeHost } from '../src/running-host';
import { startRelay, until } from './test-helpers';

let tmp: string;
let dir: string;
let relay: Awaited<ReturnType<typeof startRelay>>;
let printed: string[];

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'running-host-')));
  dir = path.join(tmp, 'host');
  relay = await startRelay();
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
  }
  saveHeadlessConfig(
    {
      apiUrl: 'https://remote.example.com/graphql',
      relayUrl: relay.url,
      databaseId: 'db',
      machineId: 'm',
      ownerId: 'owner',
      enrollmentToken: 't',
      roots: [path.join(tmp, 'projects')],
    },
    dir,
  );
});
afterEach(async () => {
  await relay.close();
  jest.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const start = () => runCli(['start', '--scripted', '--dir', dir]);
const connection = async () => {
  await runCli(['status', '--dir', dir]);
  return JSON.parse(printed.at(-1)!).connection;
};
const online = () => until(async () => (await connection()).status === 'online');

test('leaves its connection for status', async () => {
  const running = start();
  await online();
  relay.socket!.close(4409, 'another host');
  await until(async () => (await connection()).status === 'replaced');
  expect(await connection()).toMatchObject({ detail: 'another host', at: expect.any(String), pid: process.pid });
  process.emit('SIGTERM');
  await running;
  expect(await connection()).toEqual({ status: 'off' });
});

test('a second one in the same folder ends before it dials', async () => {
  const running = start();
  await online();
  expect(await start()).toBe(1);
  expect(printed.at(-1)).toContain(`already runs here, as process ${process.pid}. Stop it`);
  expect(relay.dials).toHaveLength(1);
  expect((await connection()).status).toBe('online');
  process.emit('SIGTERM');
  expect(await running).toBe(0);
});

test('of several that start at once in the folder of a dead one, one stays', async () => {
  fs.mkdirSync(path.join(dir, 'state'));
  fs.writeFileSync(path.join(dir, 'state/host.sock'), '');
  const hosts = await Promise.all([1, 2, 3].map(() => becomeHost(dir)));
  expect(hosts.filter(Boolean)).toHaveLength(1);
  expect((await connection()).status).toBe('connecting');
  hosts.find(Boolean)!();
  expect((await connection()).status).toBe('off');
});

test('one that was killed counts as gone, also when its pid is in use again', async () => {
  const state = path.join(dir, 'state');
  fs.mkdirSync(state);
  const killed = `require('node:net').createServer().listen('host.sock', () => process.kill(process.pid, 'SIGKILL'))`;
  spawnSync(process.execPath, ['-e', killed], { cwd: state });
  expect(fs.existsSync(path.join(state, 'host.sock'))).toBe(true);
  fs.writeFileSync(path.join(state, 'connection.json'), JSON.stringify({ status: 'online', pid: process.pid }));
  expect(await connection()).toEqual({ status: 'off' });

  const running = start();
  await online();
  process.emit('SIGTERM');
  expect(await running).toBe(0);
});

test('says so when its folder cannot hold the socket', async () => {
  const long = path.join(tmp, 'x'.repeat(110));
  fs.cpSync(dir, long, { recursive: true });
  await expect(runCli(['start', '--scripted', '--dir', long])).rejects.toThrow(/cannot hold a socket .* shorter path/);
  expect(relay.dials).toEqual([]);
});
