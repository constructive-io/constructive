import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type HeadlessHostConfig, loadHeadlessConfig, runCli, saveHeadlessConfig } from '../src/cli';
import { pairMachine, refuseUrl } from '../src/pairing';
import { hasSystemd, installService } from '../src/service';
import { pairCommand, pairedWith, refusedWith, startPlatform } from './stand-in-platform';
import { startRelay, until } from './test-helpers';

jest.mock('../src/service', () => ({
  ...jest.requireActual('../src/service'),
  hasSystemd: jest.fn(),
  installService: jest.fn(),
}));

const opts = { version: '1.2.3', program: '/opt/host-daemon/run.js' };
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const mode = (file: string) => fs.statSync(file).mode & 0o777;

let tmp: string;
let dir: string;
let platform: Awaited<ReturnType<typeof startPlatform>>;
let printed: string[];

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pairing-')));
  dir = path.join(tmp, 'host');
  jest.spyOn(os, 'homedir').mockReturnValue(tmp);
  platform = await startPlatform();
  jest.mocked(hasSystemd).mockReturnValue(true);
  jest.mocked(installService).mockReset().mockResolvedValue(0);
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
  }
});
afterEach(async () => {
  jest.restoreAllMocks();
  await platform.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const pair = (...more: string[]) => runCli(pairCommand(platform.url, dir, ...more), opts);
const pending = () => JSON.parse(fs.readFileSync(path.join(dir, 'pairing.json'), 'utf8'));
const request = (more: object = {}) => ({ dir, apiUrl: platform.url, machineId: 'm', code: 'pair-code', ...more });

test('trades the code for a secret that never leaves the machine', async () => {
  // npm made this folder when it installed the program there.
  fs.mkdirSync(dir, { mode: 0o755 });
  fs.chmodSync(dir, 0o755);
  let onDisk: { machineId: string; secret: string };
  platform.answer = () => {
    onDisk = pending();
    expect(mode(path.join(dir, 'pairing.json'))).toBe(0o600);
    return pairedWith('owner');
  };
  expect(await pair('--harness', 'codex', '--permission-mode', 'ask')).toBe(0);

  const [{ query, variables }] = platform.calls;
  const { secret } = onDisk!;
  expect(secret).toMatch(/^host-[0-9a-f]{64}$/);
  expect(query).toContain('MachinesHostPairInput');
  expect(variables).toEqual({ input: { machineId: 'm', code: 'pair-code', nextTokenHash: sha256(secret) } });
  expect(printed.join('\n')).not.toMatch(/pair-code|host-[0-9a-f]{64}/);

  expect(loadHeadlessConfig(dir)).toEqual({
    apiUrl: platform.url,
    relayUrl: 'ws://127.0.0.1:1',
    databaseId: 'db',
    machineId: 'm',
    ownerId: 'owner',
    enrollmentToken: secret,
    roots: [path.join(tmp, 'constructive-workspaces')],
    permissionMode: 'ask',
    dropClientMode: true,
    harness: 'codex',
  });
  expect(fs.existsSync(path.join(dir, 'pairing.json'))).toBe(false);
  expect([mode(dir), mode(path.join(dir, 'config.json'))]).toEqual([0o700, 0o600]);
  expect(installService).toHaveBeenCalledWith(opts.program, dir);
});

test('shows the same secret again when an answer got lost', async () => {
  platform.answer = () => 'hang up';
  await expect(pairMachine(request({ retryDelaysMs: [] }))).rejects.toThrow(/did not answer.*again later/s);
  const { secret } = pending();
  platform.answer = () => pairedWith('owner');
  expect(await pair()).toBe(0);
  const hashes = platform.calls.map(({ variables }) => variables.input.nextTokenHash);
  expect(hashes).toEqual([sha256(secret), sha256(secret)]);
  expect(loadHeadlessConfig(dir)!.enrollmentToken).toBe(secret);
});

test('waits for a platform that is away', async () => {
  const answers = [
    { status: 404, body: '<html></html>' },
    { status: 503, body: '<html></html>' },
    pairedWith('owner'),
  ];
  platform.answer = () => answers.shift()!;
  expect((await pairMachine(request({ retryDelaysMs: [1, 1] }))).ownerId).toBe('owner');
  expect(platform.calls).toHaveLength(3);
});

test('calls a machines table by the name it has in that database', async () => {
  platform.answer = () => ({ body: { data: { appMachinesHostPair: { result: 'owner' } } } });
  expect(await pair('--machines', 'appMachines')).toBe(0);
  expect(platform.calls[0].query).toContain('($input: AppMachinesHostPairInput!) { appMachinesHostPair(');
  expect(loadHeadlessConfig(dir)!.machines).toBe('appMachines');

  expect(await pair('--machines', 'x(input:{}){a}')).toBe(1);
  expect(platform.calls).toHaveLength(1);
});

test('may run twice at once', async () => {
  platform.answer = () => {
    // The other one is done first.
    fs.rmSync(path.join(dir, 'pairing.json'));
    return pairedWith('owner');
  };
  expect(await pair()).toBe(0);
  expect(installService).toHaveBeenCalledTimes(1);
});

test.each([
  ['a used code', refusedWith('PAIRING_REFUSED', 'PAIRING_REFUSED'), /already used, has expired/],
  ['an old database', refusedWith('Cannot query field "machinesHostPair" on type "Mutation".'), /too old/],
  ['anything else', refusedWith('BAD_USER_INPUT', 'BAD_USER_INPUT'), /refused: BAD_USER_INPUT/],
  ['an answer without an owner', { body: { data: { machinesHostPair: { result: null } } } }, /did not say whose/],
])('%s changes nothing', async (_name, answer, reason) => {
  await pair();
  const before = loadHeadlessConfig(dir);
  platform.answer = () => answer;
  await expect(pair('--machine', 'other')).rejects.toThrow(reason);
  expect(platform.calls).toHaveLength(2);
  expect(loadHeadlessConfig(dir)).toEqual(before);
  expect(installService).toHaveBeenCalledTimes(1);
});

describe('a machine that was paired before', () => {
  const root = () => path.join(tmp, 'projects');
  const switchTerminalsOn = () => runCli(['terminal', 'on', '--dir', dir]);
  let before: HeadlessHostConfig;

  beforeEach(async () => {
    await pair('--root', root(), '--harness', 'codex', '--permission-mode', 'ask');
    await switchTerminalsOn();
    before = loadHeadlessConfig(dir)!;
    expect(before.terminal).toBeDefined();
  });

  test('stays as it is when the same command runs again', async () => {
    expect(await pair()).toBe(0);
    expect(loadHeadlessConfig(dir)).toEqual(before);
    expect(printed.join('\n')).not.toContain('Revoke');
  });

  test('becomes another one with a new secret and with terminals off', async () => {
    platform.answer = () => pairedWith('new-owner');
    expect(await pair('--machine', 'other')).toBe(0);
    delete before.terminal;
    expect(loadHeadlessConfig(dir)).toEqual({
      ...before,
      machineId: 'other',
      ownerId: 'new-owner',
      enrollmentToken: expect.not.stringContaining(before.enrollmentToken),
    });
    expect(printed.join('\n')).toContain('It was machine m before. Revoke that one');
  });

  test('takes what the new command says', async () => {
    await pair('--machine', 'other', '--root', path.join(tmp, 'new'), '--permission-mode', 'full');
    expect(loadHeadlessConfig(dir)).toMatchObject({
      roots: [path.join(tmp, 'new')],
      permissionMode: 'full',
      harness: 'codex',
    });
  });
});

describe('a permission mode that a client chose', () => {
  const file = () => path.join(dir, 'state/host-state.json');
  const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')).defaultPermissionMode;
  const status = async () => {
    await runCli(['status', '--dir', dir]);
    return JSON.parse(printed.at(-1)!).permissionMode;
  };

  beforeEach(async () => {
    await pair('--permission-mode', 'workspace', '--root', path.join(tmp, 'projects'));
    // As after a first start.
    saveHeadlessConfig({ ...loadHeadlessConfig(dir)!, dropClientMode: undefined }, dir);
    fs.mkdirSync(path.dirname(file()));
    fs.writeFileSync(file(), JSON.stringify({ defaultPermissionMode: 'full' }));
  });

  test('ends with a mode given to pair, until a client chooses again', async () => {
    const relay = await startRelay();
    await pair('--permission-mode', 'ask', '--relay', relay.url.replace('http', 'ws'));
    expect(await status()).toBe('ask');
    // Running it again, or a start that failed, does not bring the old one back.
    await pair('--relay', relay.url.replace('http', 'ws'));
    expect(await status()).toBe('ask');

    const running = runCli(['start', '--scripted', '--dir', dir]);
    await until(async () => relay.facts);
    const mode = async (method: string, body?: object) =>
      JSON.parse((await relay.call('owner', method, '/permissions/default', { body })).text).permissionMode;
    expect(await mode('GET')).toBe('ask');
    expect(saved()).toBeUndefined();
    await mode('POST', { permissionMode: 'full' });
    process.emit('SIGTERM');
    await running;
    await relay.close();
    expect([await status(), saved()]).toEqual(['full', 'full']);
  });

  test('ends when the machine becomes another one, not when the same command runs again', async () => {
    await pair();
    expect(await status()).toBe('full');
    await pair('--machine', 'other');
    expect(await status()).toBe('workspace');
  });
});

test.each([
  ['https://remote.example.com/graphql', 'https', true],
  ['http://remote.localhost:3000/graphql', 'https', true],
  ['http://127.0.0.1:3000/graphql', 'https', true],
  ['http://remote.example.com/graphql', 'https', false],
  ['http://127.0.0.1.example.com/graphql', 'https', false],
  ['wss://machines.example.com', 'wss', true],
  ['ws://machines.localhost', 'wss', true],
  ['ws://[::1]:8080', 'wss', true],
  ['ws://machines.example.com', 'wss', false],
  ['ws://localhost.example.com', 'wss', false],
  ['wss://machines.example.com', 'https', false],
  ['machines.example.com', 'wss', false],
] as const)('%s as %s', (url, scheme, fine) => {
  expect(refuseUrl('url', url, scheme) === undefined).toBe(fine);
});

test.each([
  [['--api', 'http://remote.example.com/graphql'], '--api must start with https://'],
  [['--relay', 'ws://machines.example.com'], '--relay must start with wss://'],
  [['--code', ''], '--code needs a value'],
  [['--permission-mode', 'bogus'], 'Invalid --permission-mode'],
  [['--permision-mode', 'ask'], 'pair knows no --permision-mode'],
  [['ask'], 'pair takes no "ask"'],
])('asks nobody with %j', async (flags, reason) => {
  expect(await pair(...flags)).toBe(1);
  expect(printed.join('\n')).toContain(reason);
  expect(platform.calls).toEqual([]);
  expect(fs.existsSync(dir)).toBe(false);
});

test('a flag or a command that is missing or unknown is an error', async () => {
  expect(await runCli(['pair', '--api', platform.url])).toBe(1);
  expect(await runCli(['enroll'])).toBe(1);
  expect(await runCli([])).toBe(0);
  expect(printed.join('\n')).toContain('Unknown command "enroll"');
  expect(await runCli(['install', '--foreground', '--dir', dir])).toBe(1);
  expect(printed.at(-1)).toContain('install knows no --foreground');
});

test('a copy that npx keeps cannot become a service, and the code stays good', async () => {
  const program = '/home/me/.npm/_npx/1a2b/node_modules/@constructive-db/host-daemon/run.js';
  expect(await runCli(pairCommand(platform.url, dir), { ...opts, program })).toBe(1);
  expect(printed.join('\n')).toContain('npm i --prefix ~/.constructive-host/app @constructive-db/host-daemon@1.2.3');
  expect(platform.calls).toEqual([]);
});

test.each([
  ['--foreground', true],
  ['no systemd', false],
])('%s: the host runs in this process', async (flag, systemd) => {
  jest.mocked(hasSystemd).mockReturnValue(systemd);
  const relay = await startRelay();
  const running = pair('--relay', relay.url.replace('http', 'ws'), '--harness', 'scripted', ...(systemd ? [flag] : []));
  await until(async () => relay.facts);
  expect(process.title).toBe('constructive-host');
  expect(relay.dials).toEqual([loadHeadlessConfig(dir)!.enrollmentToken]);
  expect(installService).not.toHaveBeenCalled();
  expect(printed.join('\n').includes('No systemd here')).toBe(!systemd);
  process.emit('SIGTERM');
  expect(await running).toBe(0);
  await relay.close();
});
