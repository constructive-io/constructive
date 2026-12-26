import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runCli, saveHeadlessConfig } from '../src/cli';
import { startRelay, until } from './test-helpers';

let dir: string;
let root: string;
let printed: string[];
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'owner-only-')));
  root = path.join(dir, 'projects');
  fs.mkdirSync(root);
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
  }
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The CLI, online at a relay, with `owner` as the user who set it up. */
const start = async (
  relayOwner: string | undefined,
  args = ['--scripted'],
  opts?: { version?: string },
) => {
  const relay = await startRelay();
  relay.ownerId = relayOwner;
  const state = path.join(dir, 'state');
  saveHeadlessConfig(
    {
      apiUrl: 'http://127.0.0.1:1',
      relayUrl: relay.url,
      databaseId: 'db',
      machineId: 'm',
      ownerId: 'owner',
      enrollmentToken: 'enroll',
      roots: [root],
    },
    state,
  );
  const running = runCli(['start', '--dir', state, ...args], opts);
  const facts = await until(async () => relay.facts);
  const stop = async () => {
    process.emit('SIGTERM');
    await running;
    await relay.close();
  };
  return { relay, facts, stop };
};

it('serves the owner and nobody else', async () => {
  const { relay, stop } = await start('owner');
  expect(await relay.call('owner', 'GET', '/overview')).toMatchObject({ status: 200 });
  expect(await relay.call('owner', 'GET', '/events/stream', { kind: 'sse' })).toMatchObject({ status: 200 });
  for (const call of [
    relay.call('stranger', 'GET', '/overview'),
    relay.call('stranger', 'POST', '/workspaces', { body: { cwd: root } }),
    relay.call('stranger', 'GET', '/events/stream', { kind: 'sse' }),
  ]) {
    const { status, text } = await call;
    expect([status, JSON.parse(text).code]).toEqual([403, 'owner_only']);
  }
  await stop();
});

it.each([
  ['says nothing about the owner', undefined, 'does not say who owns'],
  ['names another owner', 'new-owner', 'names another owner'],
])('refuses everybody when the relay %s', async (_when, relayOwner, warning) => {
  const { relay, stop } = await start(relayOwner);
  for (const caller of ['owner', 'new-owner']) {
    expect(await relay.call(caller, 'GET', '/overview')).toMatchObject({ status: 403 });
  }
  expect(printed.join('\n')).toContain(warning);
  await runCli(['status', '--dir', path.join(dir, 'state')]);
  expect(JSON.parse(printed.at(-1)!).connection).toMatchObject({
    status: 'online',
    detail: expect.stringContaining(warning),
  });
  await stop();
});

it("does not open Desktop's shared event stream", async () => {
  const { relay, stop } = await start('owner');
  const opened = await relay.call('owner', 'GET', '/events/stream?topic=desktop', { kind: 'sse' });
  expect(opened.status).toBe(400);
  await stop();
});

it('reports its version and what works', async () => {
  const { facts, stop } = await start('owner', ['--scripted'], { version: '1.2.3' });
  expect(facts.version).toBe('1.2.3');
  expect(facts.capabilities).toEqual(expect.arrayContaining(['fs', 'git', 'replay', 'agent', 'approvals']));
  await stop();
});

it('comes online without an agent that cannot run, and says why', async () => {
  const { relay, facts, stop } = await start('owner', ['--harness', 'acp:']);
  expect(facts.capabilities).toEqual(expect.arrayContaining(['fs', 'git']));
  expect(facts.capabilities).not.toContain('agent');
  const { workspaces } = JSON.parse((await relay.call('owner', 'GET', '/workspaces')).text);
  const chat = await relay.call('owner', 'POST', '/chats', { body: { workspaceId: workspaces[0].id } });
  expect(chat.status).toBe(503);
  expect(JSON.parse(chat.text).error).toContain('requires a command');
  await stop();
});

it('leaves git out when the machine has none', async () => {
  const PATH = process.env.PATH;
  process.env.PATH = dir;
  const { facts, stop } = await start('owner');
  process.env.PATH = PATH;
  expect(facts.capabilities).toContain('fs');
  expect(facts.capabilities).not.toContain('git');
  await stop();
});
