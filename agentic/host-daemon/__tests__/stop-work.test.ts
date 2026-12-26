import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveCliHarness, runCli, saveHeadlessConfig } from '../src/cli';
import { createScriptedHarness, type HostHarness, type ScriptedTurnHandler } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { startRelay, until } from './test-helpers';

const dirs: string[] = [];
const tmp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stop-work-')));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** Runs until it is stopped, unless the prompt says otherwise. */
const recorder = () => {
  const ran: string[] = [];
  const handler: ScriptedTurnHandler = async ({ prompt, signal }) => {
    ran.push(prompt);
    if (prompt.includes('quick')) return { finalText: 'done' };
    await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
    return { finalText: '' };
  };
  return { ran, harness: createScriptedHarness(handler) };
};

const open = (harness: HostHarness, stateDir?: string) =>
  new HostEngine({ harness, stateDir, initialWorkspaces: [{ id: 'ws', cwd: tmp() }] });

const idle = (engine: HostEngine, chatId: string) =>
  until(async () => (await engine.getChatSnapshot(chatId))!.activeTurnId === null);

const refused = { status: 409, message: expect.stringContaining('revoked') };

it.each(['interrupt', 'stopWork'] as const)(
  '%s during session startup keeps the turn from running',
  async (how) => {
    const { ran, harness } = recorder();
    let ready!: () => void;
    const startup = new Promise<void>((resolve) => (ready = resolve));
    const disposed = jest.fn(async () => {});
    const engine = open({
      ...harness,
      createSession: async (options) => {
        await startup;
        return { ...(await harness.createSession(options)), dispose: disposed };
      },
    });
    const chat = await engine.createChat({ workspaceId: 'ws' });
    await engine.prompt(chat.id, { text: 'go' });
    await until(async () => (await engine.getChatSnapshot(chat.id))!.activeTurnId);

    if (how === 'interrupt') await engine.interrupt(chat.id);
    else await engine.stopWork('revoked');
    ready();
    await idle(engine, chat.id);

    expect(ran).toEqual([]);
    expect(disposed).toHaveBeenCalledTimes(1);
    await engine.dispose();
  },
);

it.each(['acp', 'antigravity'])('kills an %s agent that ignores the stop, and its command', async (kind) => {
  const dir = tmp();
  const ticks = path.join(dir, 'ticks');
  const command = `node ${path.join(__dirname, 'fixtures', 'acp-agent.cjs')} stubborn ${ticks}`;
  fs.writeFileSync(path.join(dir, 'agy'), `#!/bin/sh\nexec ${command}\n`, { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${dir}:${PATH}`;
  const { harness, dispose } = await resolveCliHarness(kind === 'acp' ? `acp:${command}` : kind, {
    dir,
    hostMachineId: 'm',
  });
  const engine = open(harness);
  const chat = await engine.createChat({ workspaceId: 'ws' });
  await engine.prompt(chat.id, { text: 'go' });
  await until(async () => fs.existsSync(ticks));

  await engine.stopWork('revoked');
  const { size } = fs.statSync(ticks);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const later = fs.statSync(ticks).size;
  await engine.dispose();
  await dispose();
  process.env.PATH = PATH;
  expect(later).toBe(size);
});

it('ends the running turn, drops the queued one and refuses new ones, also after a restart', async () => {
  const stateDir = tmp();
  const { ran, harness } = recorder();
  const engine = open(harness, stateDir);
  const chat = await engine.createChat({ workspaceId: 'ws' });
  await engine.prompt(chat.id, { text: 'one' });
  await engine.prompt(chat.id, { text: 'quick two' });
  await until(async () => ran.length === 1);

  await engine.stopWork('revoked');
  await idle(engine, chat.id);
  await expect(engine.prompt(chat.id, { text: 'three' })).rejects.toMatchObject(refused);
  await engine.dispose();

  const restarted = open(harness, stateDir);
  await expect(restarted.prompt(chat.id, { text: 'four' })).rejects.toMatchObject(refused);
  restarted.resumeWork();
  await restarted.prompt(chat.id, { text: 'quick five' });
  await until(async () => ran.length === 2);
  await idle(restarted, chat.id);
  expect(ran).toEqual(['one', 'quick five']);
  await restarted.dispose();

  const accepted = open(harness, stateDir);
  await accepted.prompt(chat.id, { text: 'quick six' });
  await accepted.dispose();
});

describe('turns the previous process left', () => {
  const leaveTurn = async () => {
    const stateDir = tmp();
    const { ran, harness } = recorder();
    const first = open(harness, stateDir);
    const chat = await first.createChat({ workspaceId: 'ws' });
    await first.prompt(chat.id, { text: 'quick one' });
    // Shut down before the agent started, so the turn is still owed.
    await first.dispose();
    expect(ran).toEqual([]);
    return { ran, harness, stateDir };
  };

  it('wait until the relay accepted the machine, and run once', async () => {
    const { ran, harness, stateDir } = await leaveTurn();
    const second = open(harness, stateDir);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toEqual([]);
    second.resumeWork();
    second.resumeWork();
    await until(async () => ran.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toEqual(['quick one']);
    await second.dispose();
  });

  it('never run on a machine that was revoked while it was off', async () => {
    const { ran, harness, stateDir } = await leaveTurn();
    const second = open(harness, stateDir);
    await second.stopWork('revoked');
    second.resumeWork();
    await second.dispose();

    const third = open(harness, stateDir);
    third.resumeWork();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toEqual([]);
    await third.dispose();
  });
});

it('shows clients how each turn ended that never got to run', async () => {
  const stateDir = tmp();
  const { ran, harness } = recorder();
  const first = open(harness, stateDir);
  const chat = await first.createChat({ workspaceId: 'ws' });
  await first.prompt(chat.id, { text: 'one' });
  await first.prompt(chat.id, { text: 'two' });
  await until(async () => ran.length === 1);

  // The first host is never disposed, as after a crash.
  const second = open(harness, stateDir);
  const seen = second.events.lastSeq();
  await second.stopWork('revoked');
  await until(async () => (await second.getChatSnapshot(chat.id))!.messages.length === 2);
  await idle(second, chat.id);

  expect(ran).toEqual(['one']);
  const { messages } = (await second.getChatSnapshot(chat.id))!;
  expect(messages.map((m) => m.text)).toEqual(['one', 'two']);
  const ends = second.events
    .forChat(chat.id)
    .flatMap(({ seq, payload }) => (seq > seen && payload.kind === 'turn_end' ? [payload] : []));
  expect(ends).toMatchObject([
    { stopReason: 'aborted', interrupted: true },
    { stopReason: 'aborted', interrupted: true },
  ]);
  await second.dispose();
  await first.dispose();
});

it('the CLI stops work when the relay turns the machine away and resumes when it is back', async () => {
  const dir = tmp();
  const relay = await startRelay();
  saveHeadlessConfig(
    {
      apiUrl: 'http://127.0.0.1:1',
      relayUrl: relay.url,
      databaseId: 'db',
      machineId: 'm',
      ownerId: 'owner',
      enrollmentToken: 'enroll',
      roots: [tmp()],
    },
    dir,
  );
  const printed: string[] = [];
  const spies = (['log', 'warn'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void printed.push(args.join(' '))),
  );
  const stoppedOnDisk = async () => {
    printed.length = 0;
    await runCli(['status', '--dir', dir]);
    return JSON.parse(printed[0]).stopped;
  };

  let running = runCli(['start', '--dir', dir, '--scripted']);
  await until(async () => printed.some((line) => line.includes('status=online')));
  expect(await stoppedOnDisk()).toBeUndefined();
  relay.socket!.close(4409);
  await until(async () => printed.some((line) => line.includes('status=replaced')));
  expect(printed.join('\n')).toContain('revoke the machine');
  expect(await stoppedOnDisk()).toEqual({ reason: 'replaced', at: expect.any(Number) });
  process.emit('SIGTERM');
  await running;

  running = runCli(['start', '--dir', dir, '--scripted']);
  await until(async () => printed.some((line) => line.includes('status=online')));
  expect(await stoppedOnDisk()).toBeUndefined();
  process.emit('SIGTERM');
  await running;

  for (const spy of spies) spy.mockRestore();
  await relay.close();
});
