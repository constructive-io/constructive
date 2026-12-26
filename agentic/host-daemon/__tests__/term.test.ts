import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startHostHttpServer } from '../src/http-server';
import { TerminalModule } from '../src/term';
import type { HostController } from '../src/types';

jest.setTimeout(30_000);

const KIB = 1024;
let cleanup: Array<() => unknown> = [];
afterEach(async () => {
  jest.restoreAllMocks();
  for (const step of cleanup.reverse()) await step();
  cleanup = [];
});

const realNow = Date.now;
/** From here on it is this much later, without the wait. */
const later = (ms: number) => jest.spyOn(Date, 'now').mockImplementation(() => realNow() + ms);

const until = async (what: string, done: () => unknown, ms = 10_000): Promise<void> => {
  const deadline = realNow() + ms;
  while (!(await done())) {
    if (realNow() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

interface Heard {
  text: string;
  bytes: number;
  last: number;
  gaps: number;
  events: Array<{ kind: string; [key: string]: unknown }>;
  done: boolean;
  close(): void;
}

async function machine(commands: Record<string, string> = {}, on = true) {
  const onStarted = jest.fn();
  const terminals = await TerminalModule.create(
    {
      shells: { sh: ['/bin/sh'], yes: ['yes'] },
      commands,
      cwd: os.tmpdir(),
      env: { set: { PS1: '$ ', ENV: '' } },
    },
    { onStarted },
  );
  const controller = { events: { bounds: () => undefined, subscribe: () => () => {} } };
  const server = await startHostHttpServer({
    controller: controller as unknown as HostController,
    ...(on ? { extraRouteHandler: terminals.handler } : {}),
  });
  cleanup.push(async () => {
    await terminals.stopWork();
    server.server.closeAllConnections();
    await server.close();
  });
  const headers = { authorization: `Bearer ${server.token}` };

  const call = async (method: string, route: string, body?: object) => {
    const res = await fetch(server.baseUrl + route, {
      method,
      headers: { ...headers, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  const open = async (viewer: string, body: object = {}) => {
    const answer = await call('POST', '/term/sessions', { viewer, cols: 80, rows: 24, ...body });
    expect(answer.status).toBe(200);
    return answer.body.session as { id: string };
  };

  const follow = async (id: string, viewer: string, after = 0, ack = true): Promise<Heard> => {
    const abort = new AbortController();
    const res = await fetch(`${server.baseUrl}/events/stream?topic=term.${id}.${viewer}&after=${after}`, {
      headers,
      signal: abort.signal,
    });
    const heard: Heard = {
      text: '', bytes: 0, last: after, gaps: 0, events: [], done: false, close: () => abort.abort(),
    };
    cleanup.push(() => abort.abort());
    expect(res.status).toBe(200);
    void (async () => {
      let rest = '';
      for await (const part of res.body!) {
        rest += Buffer.from(part).toString();
        for (let end = rest.indexOf('\n\n'); end >= 0; end = rest.indexOf('\n\n')) {
          const block = rest.slice(0, end);
          rest = rest.slice(end + 2);
          if (block === ': gap') heard.gaps++;
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (!data) continue;
          const { payload } = JSON.parse(data);
          if (payload.kind !== 'term_output') {
            heard.events.push(payload);
            continue;
          }
          const output = Buffer.from(payload.data, 'base64');
          heard.bytes += output.length;
          heard.text = (heard.text + output.toString('latin1')).slice(-64 * KIB);
          heard.last = Number(/^id: (\d+)$/m.exec(block)![1]);
          if (ack) {
            call('POST', `/term/sessions/${id}/ack`, { viewer, at: heard.last }).catch(() => {});
          }
        }
      }
      heard.done = true;
    })().catch(() => {});
    return heard;
  };

  const type = (id: string, viewer: string, at: number, data: string) =>
    call('POST', `/term/sessions/${id}/input`, { viewer, at, data });
  const session = async (id: string) =>
    (await call('GET', '/term')).body.sessions.find((s: { id: string }) => s.id === id);
  return { terminals, onStarted, call, open, follow, type, session };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('off: the routes and the topic say so', async () => {
  const { call } = await machine({}, false);
  const off = { status: 404, body: { error: 'terminals are off on this machine', code: 'terminals_off' } };
  expect(await call('GET', '/term')).toEqual(off);
  expect(await call('POST', '/term/sessions', { viewer: randomUUID(), cols: 80, rows: 24 })).toEqual(off);
  expect(await call('GET', `/events/stream?topic=term.${randomUUID()}.${randomUUID()}`)).toEqual(off);
});

test('a shell: what is typed runs, and the exit code arrives', async () => {
  const { open, follow, type } = await machine();
  const viewer = randomUUID();
  const { id } = await open(viewer, { cols: 100, rows: 30 });
  const heard = await follow(id, viewer);
  await type(id, viewer, 0, 'stty size; exit 3\r');
  await until('the end', () => heard.done);
  expect(heard.text).toContain('30 100');
  expect(heard.events[0]).toEqual({ kind: 'term_state', cols: 100, rows: 30, typist: viewer });
  expect(heard.events.at(-1)).toEqual({ kind: 'term_exit', exitCode: 3 });
});

test('input that is sent twice is typed once, and missing input is refused', async () => {
  const { open, follow, type } = await machine();
  const viewer = randomUUID();
  const { id } = await open(viewer);
  const heard = await follow(id, viewer);
  expect((await type(id, viewer, 0, 'echo a')).body).toEqual({ at: 6 });
  expect((await type(id, viewer, 0, 'echo ab')).body).toEqual({ at: 7 });
  expect(await type(id, viewer, 9, 'x')).toMatchObject({ status: 409, body: { code: 'input_gap' } });
  await type(id, viewer, 7, '; exit\r');
  await until('the end', () => heard.done);
  expect(heard.text).toMatch(/\nab\r/);
});

test('the window that attached last types; the other one sees it', async () => {
  const { call, open, follow, type } = await machine();
  const [first, second] = [randomUUID(), randomUUID()];
  const { id } = await open(first);
  const heard = await follow(id, first);
  const attached = await call('POST', `/term/sessions/${id}/attach`, { viewer: second, cols: 90, rows: 20 });
  expect(attached.body.session).toMatchObject({ id, typist: second, cols: 90, rows: 20 });
  expect(await type(id, first, 0, 'x')).toMatchObject({ status: 409, body: { code: 'not_typist' } });
  expect((await type(id, second, 0, 'echo hi\r')).status).toBe(200);
  await until('the output', () => /\nhi\r/.test(heard.text));
  expect(heard.events.at(-1)).toEqual({ kind: 'term_state', cols: 90, rows: 20, typist: second });
});

test('a reader goes on where it stopped, also after the program ended', async () => {
  const { open, follow } = await machine({ count: 'for i in $(seq 1 200); do echo $i; done; sleep 1; echo last; exit 7' });
  const viewer = randomUUID();
  const { id } = await open(viewer, { command: 'count' });
  const before = await follow(id, viewer);
  await until('the numbers', () => before.text.includes('200\n'));
  before.close();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const after = await follow(id, viewer, before.last);
  await until('the end', () => after.done);
  expect(after.text).toBe('last\n');
  expect(after.gaps).toBe(0);
  expect(after.events.at(-1)).toEqual({ kind: 'term_exit', exitCode: 7 });
});

test('without its window a program goes on after ten seconds; the window is told what it missed', async () => {
  const { open, follow, session } = await machine({ much: 'head -c 1000000 /dev/zero; echo end' });
  const viewer = randomUUID();
  const { id } = await open(viewer, { command: 'much' });
  await until('the end', async () => (await session(id)).exitCode === 0, 15_000);
  expect(await session(id)).toMatchObject({ start: 1_000_004 - 256 * KIB, end: 1_000_004 });
  const heard = await follow(id, viewer, 10);
  await until('the end', () => heard.done);
  expect(heard).toMatchObject({ gaps: 1, bytes: 256 * KIB, last: 1_000_004 });
});

test('readers that acknowledge nothing get one window between them', async () => {
  const { open, follow } = await machine({ much: 'yes' });
  const heard: Heard[] = [];
  for (let i = 0; i < 4; i++) {
    const viewer = randomUUID();
    const { id } = await open(viewer, { command: 'much' });
    heard.push(await follow(id, viewer, 0, false));
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const total = heard.reduce((sum, h) => sum + h.bytes, 0);
  expect(total).toBeGreaterThanOrEqual(128 * KIB);
  expect(total).toBeLessThanOrEqual((128 + 4 * 32) * KIB);
  for (const h of heard) expect(h.bytes).toBeGreaterThan(0);
});

test('a program waits for the window that types, which misses nothing', async () => {
  const { open, follow } = await machine({ count: 'seq 1 300000; echo done' });
  const viewer = randomUUID();
  const { id } = await open(viewer, { command: 'count' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const first = await follow(id, viewer);
  await until('some output', () => first.bytes > 100 * KIB);
  first.close();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const heard = await follow(id, viewer, first.last);
  await until('the end', () => heard.done, 25_000);
  expect([first.gaps, heard.gaps]).toEqual([0, 0]);
  expect(heard.text.endsWith('299999\n300000\ndone\n')).toBe(true);
});

test('a program also waits for a window that had nothing to take for a long time', async () => {
  const { open, follow, type, session } = await machine();
  const viewer = randomUUID();
  const { id } = await open(viewer);
  const heard = await follow(id, viewer, 0, false);
  await until('the prompt', () => heard.text.includes('$'));
  later(60_000);
  await type(id, viewer, 0, 'yes\r');
  await until('some output', () => heard.bytes > 100 * KIB);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect((await session(id)).start).toBe(0);
});

test('a window that is there but takes nothing holds the program only once', async () => {
  const { call, open, follow, session } = await machine({ much: 'yes' });
  const viewer = randomUUID();
  const { id } = await open(viewer, { command: 'much' });
  const heard = await follow(id, viewer, 0, false);
  await until('some output', () => heard.bytes >= 128 * KIB);
  later(11_000);
  // Any second window makes the machine look at the clock again.
  await follow(id, randomUUID(), 0, false);
  await until('the program to run on', async () => (await session(id)).end > 10_000 * KIB);
  expect(heard.gaps).toBe(0);
  await call('POST', `/term/sessions/${id}/ack`, { viewer, at: heard.last });
  await until('the gap', () => heard.gaps === 1);
});

test('an ended session is kept while a window still reads it', async () => {
  const { call, open, follow } = await machine({ much: 'head -c 200000 /dev/zero', done: 'true' });
  const [typist, slow] = [randomUUID(), randomUUID()];
  const { id } = await open(typist, { command: 'much' });
  const behind = await follow(id, slow, 0, false);
  const quick = await follow(id, typist);
  await until('the end', () => quick.done);
  for (let i = 0; i < 9; i++) {
    const viewer = randomUUID();
    const heard = await follow((await open(viewer, { command: 'done' })).id, viewer);
    await until('the end', () => heard.done);
  }
  expect(behind.done).toBe(false);
  expect((await call('POST', `/term/sessions/${id}/ack`, { viewer: slow, at: behind.last })).status).toBe(200);
  await until('the end', () => behind.done);
  expect(behind).toMatchObject({ bytes: 200_000, gaps: 0 });
});

test('a stored command is started by its name only', async () => {
  const { call, open, follow, type } = await machine({ job: 'echo out; echo err >&2; echo "[$1]"; read x || exit 7' });
  const viewer = randomUUID();
  expect((await call('GET', '/term')).body).toEqual({ shells: ['sh', 'yes'], commands: ['job'], sessions: [] });
  const unknown = await call('POST', '/term/sessions', { viewer, cols: 80, rows: 24, command: 'echo hi' });
  expect(unknown).toMatchObject({ status: 404, body: { code: 'unknown_name' } });
  const { id } = await open(viewer, { command: 'job', args: ['x'] });
  expect(await type(id, viewer, 0, 'x')).toMatchObject({ status: 409, body: { code: 'no_input' } });
  const heard = await follow(id, viewer);
  await until('the end', () => heard.done);
  expect(heard.text.split('\n').sort()).toEqual(['', '[]', 'err', 'out']);
  expect(heard.events.at(-1)).toMatchObject({ exitCode: 7 });
});

test('ending a session ends what it started', async () => {
  const pids = path.join(os.tmpdir(), `term-${randomUUID()}`);
  cleanup.push(() => fs.rmSync(pids, { force: true }));
  const { call, open, follow } = await machine({
    job: `trap '' HUP; sleep 300 & echo $! > ${pids}; echo $$ >> ${pids}; echo up; wait`,
  });
  const viewer = randomUUID();
  const { id } = await open(viewer, { command: 'job' });
  const heard = await follow(id, viewer);
  await until('the start', () => heard.text.includes('up'));
  const running = fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number);
  expect(running.map(alive)).toEqual([true, true]);
  expect((await call('DELETE', `/term/sessions/${id}`)).body).toEqual({ ended: true });
  await until('both to die', () => !running.some(alive), 1000);
  await until('the end', () => heard.done);
  expect(heard.events.at(-1)).toEqual({ kind: 'term_exit', exitCode: 137, signal: 9 });
});

test.each([['a command', { command: 'much' }], ['a shell', { shell: 'yes' }]])(
  '%s that waits for its window can be ended',
  async (_name, what) => {
    const { call, open, session } = await machine({ much: 'yes' });
    const { id } = await open(randomUUID(), what);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await session(id)).end).toBeLessThan(512 * KIB);
    await call('DELETE', `/term/sessions/${id}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await session(id)).toMatchObject({ exitCode: 129, signal: 1 });
  },
);

test('no more than eight sessions run at once', async () => {
  const { call, open } = await machine({ wait: 'sleep 300' });
  const viewer = randomUUID();
  const opened = await Promise.all(Array.from({ length: 8 }, () => open(viewer, { command: 'wait' })));
  const ninth = { viewer, cols: 80, rows: 24, command: 'wait' };
  expect(await call('POST', '/term/sessions', ninth)).toMatchObject({ status: 429, body: { code: 'too_many_sessions' } });
  await call('DELETE', `/term/sessions/${opened[0].id}`);
  expect((await call('POST', '/term/sessions', ninth)).status).toBe(200);
});

test('a stream nobody can serve is refused inside the stream', async () => {
  const { open, follow } = await machine({ wait: 'sleep 300' });
  const lost = await follow(randomUUID(), randomUUID());
  await until('the refusal', () => lost.done);
  expect(lost.events).toEqual([{ kind: 'term_refused', code: 'not_found', error: 'no such terminal session' }]);

  const { id } = await open(randomUUID(), { command: 'wait' });
  const viewers = Array.from({ length: 16 }, () => randomUUID());
  for (const viewer of viewers) await follow(id, viewer);
  const extra = await follow(id, randomUUID());
  await until('the refusal', () => extra.done);
  expect(extra.events[0]).toMatchObject({ kind: 'term_refused', code: 'too_many_readers' });
  // The same window again takes the place of its old stream.
  const again = await follow(id, viewers[0]);
  await until('the state', () => again.events.length > 0);
  expect(again.events[0]).toMatchObject({ kind: 'term_state' });
});

test('a window that could not read does not get the typing either', async () => {
  const { call, open, follow, session } = await machine();
  const viewers = Array.from({ length: 16 }, () => randomUUID());
  const { id } = await open(viewers[0]);
  for (const viewer of viewers) await follow(id, viewer);
  const refused = { status: 429, body: { code: 'too_many_readers' } };
  const size = { cols: 90, rows: 30 };
  expect(await call('POST', `/term/sessions/${id}/attach`, { viewer: randomUUID(), ...size })).toMatchObject(refused);
  expect(await call('POST', '/term/sessions', { viewer: randomUUID(), ...size })).toMatchObject(refused);
  expect((await call('GET', '/term')).body.sessions).toMatchObject([{ typist: viewers[0], cols: 80 }]);
  expect((await call('POST', `/term/sessions/${id}/attach`, { viewer: viewers[1], ...size })).status).toBe(200);
  expect(await session(id)).toMatchObject({ typist: viewers[1], cols: 90 });
});

test('a program that reads nothing gets only so much input', async () => {
  const { open, type } = await machine();
  const viewer = randomUUID();
  const { id } = await open(viewer);
  await type(id, viewer, 0, 'exec sleep 300\r');
  const data = 'x'.repeat(64 * KIB);
  let at = 15;
  let answer = await type(id, viewer, at, data);
  for (; answer.status === 200 && at < 4096 * KIB; answer = await type(id, viewer, at, data)) at += data.length;
  expect(answer).toMatchObject({ status: 429, body: { code: 'input_full' } });
});

test('a stopped machine ends its sessions and starts none, also not one that is just starting', async () => {
  const { terminals, onStarted, call, open, session } = await machine({ wait: 'sleep 300' });
  const wanted = { viewer: randomUUID(), cols: 80, rows: 24, command: 'wait' };
  const { id } = await open(wanted.viewer, { command: 'wait' });
  const { startedAt } = await session(id);

  const module = terminals as unknown as { open(body: object): Promise<unknown> };
  const starting = module.open(wanted);
  const stopping = terminals.stopWork();
  // Accepted again before the program is there: it still belongs to the time before.
  terminals.resumeWork();
  await expect(starting).rejects.toMatchObject({ status: 503, code: 'start_failed' });
  await stopping;
  await until('the end', async () => (await session(id)).exitCode === 129);

  await terminals.stopWork();
  expect(await call('POST', '/term/sessions', wanted)).toMatchObject({ status: 503, body: { code: 'start_failed' } });
  expect((await call('GET', '/term')).body.sessions).toHaveLength(1);
  expect(onStarted.mock.calls).toEqual([[{ id, startedAt }]]);

  terminals.resumeWork();
  expect((await call('POST', '/term/sessions', wanted)).status).toBe(200);
});
