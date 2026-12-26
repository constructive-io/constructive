import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loadHeadlessConfig, runCli } from '../src/cli';
import { createScriptedHarness } from '../src/harness';
import { HostEngine, type HostEngineOptions } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import { pairCommand, startPlatform } from './stand-in-platform';
import { startRelay, until } from './test-helpers';

// A real service would be installed on the machine that runs the tests.
jest.mock('../src/service', () => ({
  ...jest.requireActual('../src/service'),
  hasSystemd: () => true,
  refuseService: (): undefined => undefined,
  installService: async () => 0,
}));

let tmp: string;
let root: string;
let outside: string;
let printed: string[];

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-roots-')));
  root = path.join(tmp, 'projects');
  outside = path.join(tmp, 'outside');
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
  }
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.GIT_SSH_COMMAND;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const open = (options: Partial<HostEngineOptions> = {}) =>
  new HostEngine({ harness: createScriptedHarness(), workspaceRoots: [root], ...options });

const refused = { name: 'WorkspacePathError', status: 403 };

describe('the CLI', () => {
  const dir = () => path.join(tmp, 'config');
  const pair = async (relayUrl: string, ...flags: string[]) => {
    const platform = await startPlatform();
    const relay = ['--relay', relayUrl.replace('http:', 'ws:')];
    const code = await runCli(pairCommand(platform.url, dir(), ...relay, ...flags), { program: '/opt/host-daemon/run.js' });
    await platform.close();
    return code;
  };

  it('keeps workspaces in a folder of its own, also for calls from outside', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(path.join(tmp, 'home'));
    const projects = path.join(tmp, 'home/constructive-workspaces');
    const relay = await startRelay();
    expect(await pair(relay.url)).toBe(0);

    const running = runCli(['start', '--dir', dir(), '--scripted']);
    const facts = await until(async () => relay.facts);
    expect(facts.workspaces).toEqual([expect.objectContaining({ cwd: projects })]);

    const post = async (route: string, body: object) => {
      const { status, text } = await relay.call('owner', 'POST', route, { body });
      return { status, ...JSON.parse(text) };
    };
    expect(await post('/workspaces', { cwd: outside })).toMatchObject({ status: 403, code: 'path_refused' });
    expect(await post('/workspaces/create', { name: 'one' })).toMatchObject({
      status: 200,
      workspace: { name: 'one', cwd: path.join(projects, 'one') },
    });
    expect(await post('/workspaces/create', { name: 'one' })).toMatchObject({ status: 409 });

    process.emit('SIGTERM');
    await running;
    await relay.close();
  });

  it('does not take a repository above a root for that of a folder in it', async () => {
    execFileSync('git', ['init', '-q'], { cwd: tmp });
    const relay = await startRelay();
    await pair(relay.url, '--root', root);
    const running = runCli(['start', '--dir', dir(), '--scripted']);
    const facts = await until(async () => relay.facts);
    const { text } = await relay.call('owner', 'POST', '/git/status', {
      body: { workspaceId: facts.workspaces![0].id },
    });
    process.emit('SIGTERM');
    await running;
    await relay.close();
    expect(JSON.parse(text)).toMatchObject({ branch: '', entries: [] });
    // Commands of the agent and of a terminal inherit this environment.
    expect(process.env.GIT_CEILING_DIRECTORIES).toBeUndefined();
  });

  it('adds a root only on the machine, and never one that opens its own files', async () => {
    await pair('http://127.0.0.1:1', '--root', root);
    expect(await runCli(['add-root', '--dir', dir(), outside])).toBe(0);
    expect(loadHeadlessConfig(dir())!.roots).toEqual([root, outside]);
    expect(await runCli(['add-root', '--dir', dir(), outside])).toBe(0);
    expect(loadHeadlessConfig(dir())!.roots).toEqual([root, outside]);

    fs.symlinkSync(tmp, path.join(outside, 'link'));
    for (const bad of [tmp, dir(), path.join(outside, 'link'), path.join(tmp, 'missing')]) {
      expect(await runCli(['add-root', '--dir', dir(), bad])).toBe(1);
    }
    expect(await runCli(['add-root', '--dir', dir()])).toBe(1);
    expect(loadHeadlessConfig(dir())!.roots).toEqual([root, outside]);
    expect(await pair('http://127.0.0.1:1', '--root', tmp)).toBe(1);
  });

  it('knows its own folder in another letter case', async () => {
    // Stands in for macOS, where `CONFIG` opens `config` and the system can tell that name.
    const native = fs.realpathSync.native;
    jest
      .spyOn(fs.realpathSync, 'native')
      .mockImplementation(((p: string) => native(p).replace(/CONFIG$/, 'config')) as typeof native);
    const typed = path.join(tmp, 'CONFIG');
    fs.mkdirSync(typed);
    await pair('http://127.0.0.1:1', '--root', root);
    expect(await runCli(['add-root', '--dir', dir(), typed])).toBe(1);

    const engine = open({ workspaceRoots: [typed] });
    expect((await engine.addWorkspace({ cwd: dir() })).cwd).toBe(dir());
    await engine.dispose();
  });
});

it('finds the repository of a root inside another root, and none above the outer one', async () => {
  execFileSync('git', ['init', '-q'], { cwd: tmp });
  for (const dir of ['mono/packages/app', 'mono/packages/lib', 'plain']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path.join(root, 'mono') });
  const engine = open({ workspaceRoots: [root, path.join(root, 'mono/packages/app')] });
  const branch = async (cwd: string) => (await engine.gitStatus((await engine.addWorkspace({ cwd })).id)).branch;
  expect(await branch('mono/packages/app')).toBe('main');
  expect(await branch('mono/packages/lib')).toBe('main');
  expect(await branch('plain')).toBe('');
  await engine.dispose();
});

it('makes the first root again when somebody deleted it', async () => {
  const engine = open();
  fs.rmdirSync(root);
  expect((await engine.createWorkspace({ name: 'one' })).cwd).toBe(path.join(root, 'one'));
  await engine.dispose();
});

it('takes folders below a root and no others', async () => {
  const engine = open();
  fs.mkdirSync(path.join(root, 'repo/.git/hooks'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, 'link'));

  expect((await engine.addWorkspace({ cwd: 'repo' })).cwd).toBe(path.join(root, 'repo'));
  for (const cwd of [outside, '/', '..', 'link', 'repo/.git', 'repo/.git/hooks', `${root}/../outside`]) {
    await expect(engine.addWorkspace({ cwd })).rejects.toMatchObject(refused);
  }
  await expect(engine.addWorkspace({ cwd: 'missing' })).rejects.toMatchObject({ status: 400 });
  await engine.dispose();
});

it('refuses a folder that became a link to somewhere else, also for a turn already in the queue', async () => {
  const ran: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const harness = createScriptedHarness();
  const engine = open({
    harness: {
      ...harness,
      createSession: async (options) => {
        ran.push(options.cwd);
        await gate;
        throw new Error('no agent');
      },
    },
  });
  const ws = await engine.createWorkspace({ name: 'repo' });
  const chat = await engine.createChat({ workspaceId: ws.id });
  await engine.prompt(chat.id, { text: 'one' });
  await engine.prompt(chat.id, { text: 'two' });
  await until(async () => ran.length === 1);

  fs.rmdirSync(ws.cwd);
  fs.symlinkSync(outside, ws.cwd);
  await expect(engine.fsList(ws.id)).rejects.toMatchObject(refused);
  await expect(engine.gitStatus(ws.id)).rejects.toMatchObject(refused);
  await expect(engine.createChat({ workspaceId: ws.id })).rejects.toMatchObject(refused);
  await expect(engine.prompt(chat.id, { text: 'three' })).rejects.toMatchObject(refused);
  release();
  const ends = await until(async () => {
    const { events } = engine.events.replayPage(0, 500, engine.events.lastSeq());
    const all = events.flatMap(({ payload }) => (payload.kind === 'turn_end' ? [payload.error] : []));
    return all.length === 2 && all;
  });
  expect(ends[1]).toContain('outside the folders this machine allows');
  expect(ran).toHaveLength(1);
  await engine.dispose();
});

it('hides a workspace whose root is gone and keeps its chats until the root is back', async () => {
  const stateDir = path.join(tmp, 'state');
  const before = open({ stateDir, workspaceRoots: [root, outside] });
  const ws = await before.addWorkspace({ cwd: outside });
  const chat = await before.createChat({ workspaceId: ws.id, title: 'kept' });
  await before.dispose();

  const without = open({ stateDir });
  expect((await without.getOverview()).workspaces).toEqual([]);
  expect((await without.getFacts()).workspaces).toEqual([]);
  await expect(without.fsList(ws.id)).rejects.toMatchObject({
    ...refused,
    message: expect.stringContaining('add-root'),
  });
  await without.createWorkspace({ name: 'other' });
  await without.dispose();

  const again = open({ stateDir, workspaceRoots: [root, outside] });
  expect((await again.listWorkspaces()).map((w) => w.id)).toContain(ws.id);
  expect((await again.listChats(ws.id)).map((c) => c.id)).toEqual([chat.id]);
  await again.dispose();
});

it.each(['', ' ', '.', '..', '.hidden', '-flag', 'a/b', '../x', 'a\\b', 'a\nb', 'x'.repeat(256), '\u540d'.repeat(100)])(
  'does not make a project named %j',
  async (name) => {
    const engine = open();
    await expect(engine.createWorkspace({ name })).rejects.toMatchObject({ status: 400 });
    expect(fs.readdirSync(root)).toEqual([]);
    await engine.dispose();
  },
);

describe('clone', () => {
  /** Stands in for ssh: runs the remote command here, after `first`. */
  const fakeSsh = (first = '') => {
    const script = path.join(tmp, 'ssh.sh');
    fs.writeFileSync(script, `#!/bin/sh\n${first}\nfor last; do :; done\neval "$last"\n`, { mode: 0o755 });
    process.env.GIT_SSH_COMMAND = script;
  };
  const url = () => `me@example.com:${tmp}/origin.git`;

  beforeEach(() => {
    execFileSync('git', ['init', '-q', '--bare', path.join(tmp, 'origin.git')]);
  });

  const cloneOverHttp = async (engine: HostEngine, body: object, slowAnswerMs?: number) => {
    const server = await startHostHttpServer({ controller: engine, slowAnswerMs });
    const res = await fetch(`${server.baseUrl}/workspaces/clone`, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.token}` },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    await server.close();
    return { status: res.status, text, ...JSON.parse(text) };
  };

  it('makes a workspace of the repository', async () => {
    fakeSsh();
    const engine = open();
    const { status, workspace } = await cloneOverHttp(engine, { url: url() });
    expect([status, workspace.cwd]).toEqual([200, path.join(root, 'origin')]);
    expect(fs.existsSync(path.join(root, 'origin/.git/config'))).toBe(true);
    expect((await cloneOverHttp(engine, { url: url(), name: 'mine' })).workspace.name).toBe('mine');
    expect(await cloneOverHttp(engine, { url: url() })).toMatchObject({ status: 409 });
    await engine.dispose();
  });

  it('begins its answer while a long clone runs', async () => {
    fakeSsh('sleep 0.3');
    const engine = open();
    const { status, text, workspace } = await cloneOverHttp(engine, { url: url() }, 50);
    expect([status, workspace.name]).toEqual([200, 'origin']);
    expect(text).toMatch(/^ +\{/);
    await engine.dispose();
  });

  it('tells a failure, early or late', async () => {
    const engine = open();
    fakeSsh('echo no such host >&2; exit 255');
    expect(await cloneOverHttp(engine, { url: url() })).toMatchObject({
      status: 500,
      error: expect.stringContaining('no such host'),
    });
    fakeSsh('sleep 0.3; echo no such host >&2; exit 255');
    expect(await cloneOverHttp(engine, { url: url() }, 50)).toMatchObject({
      status: 200,
      error: expect.stringContaining('no such host'),
    });
    expect(fs.readdirSync(root)).toEqual([]);
    await engine.dispose();
  });

  it.each(['file:///etc', '/etc', 'http://example.com/a', 'ext::sh -c x', '--upload-pack=x', 'ssh://-ox/a', 'git://a/b'])(
    'does not clone %s',
    async (bad) => {
      const engine = open();
      await expect(engine.cloneWorkspace({ url: bad, name: 'x' })).rejects.toMatchObject({ status: 400 });
      await engine.dispose();
    },
  );

  it('ends when the machine is turned away', async () => {
    fakeSsh('sleep 5');
    const engine = open();
    const cloning = expect(engine.cloneWorkspace({ url: url() })).rejects.toThrow();
    await until(async () => fs.existsSync(path.join(root, 'origin')));
    await engine.stopWork('revoked');
    await cloning;
    await until(async () => !fs.existsSync(path.join(root, 'origin')));
    await expect(engine.cloneWorkspace({ url: url() })).rejects.toMatchObject({ status: 409 });
    expect(await engine.listWorkspaces()).toEqual([]);
    await engine.dispose();
  });
});
