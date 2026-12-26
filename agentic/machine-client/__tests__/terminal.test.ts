import type { StreamSocketLike } from '../src/index';
import { createMachineClient } from '../src/index';

const SESSION = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'bash', interactive: true, startedAt: 1, cols: 80, rows: 24, typist: '', start: 0, end: 0
};

class Socket implements StreamSocketLike {
  readyState = 0;
  private readonly listeners: Record<string, Array<(ev: any) => void>> = {};
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (ev: any) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }
  emit(type: string, ev: object = {}): void {
    for (const listener of this.listeners[type] ?? []) listener(ev);
  }
  open(): void {
    this.readyState = 1;
    this.emit('open');
  }
  close(code = 1000): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close', { code });
  }
  send(payload: object, id?: number): void {
    this.emit('message', { data: `${id === undefined ? '' : `id: ${id}\n`}data: ${JSON.stringify({ payload })}\n\n` });
  }
}

type Answer = { status: number; body: object } | Error | 'none';

function machine(
  answers: Partial<Record<string, (body: any) => Answer | undefined>> = {},
  /** What the machine says it can do; a number is the relay refusing to answer. */
  capabilities: () => string[] | null | number = () => ['term']
) {
  const calls: Array<{ action: string; body: any }> = [];
  const onUnsupportedCapability = jest.fn();
  const sockets: Socket[] = [];
  const client = createMachineClient({
    transport: {
      relayUrl: 'http://relay.test',
      databaseId: 'db',
      machineId: 'm',
      reconnectInitialMs: 1,
      fetchFn: (async (url: string, init: RequestInit) => {
        if (url.endsWith('/status')) {
          const can = capabilities();
          if (typeof can === 'number') return new Response('{}', { status: can });
          const facts = can && { hostname: 'h', platform: 'linux', arch: 'x', version: '1', kind: 'headless', capabilities: can };
          return new Response(JSON.stringify({ online: true, machineId: 'm', facts }));
        }
        const action = url.split('/').pop()!;
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ action, body });
        const answer = answers[action]?.(body);
        if (answer instanceof Error) throw answer;
        if (answer === 'none') {
          return new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(init.signal!.reason))
          );
        }
        const fallback = { session: { ...SESSION, typist: body?.viewer }, at: (body?.at ?? 0) + (body?.data?.length ?? 0) };
        return new Response(JSON.stringify(answer?.body ?? fallback), { status: answer?.status ?? 200 });
      }) as unknown as typeof fetch,
      createWebSocket: url => {
        const socket = new Socket(url);
        sockets.push(socket);
        return socket;
      }
    },
    onUnsupportedCapability,
    authorization: { getBearer: () => 'token' }
  });
  const of = (action: string) => calls.filter(call => call.action === action).map(call => call.body);
  return { client, sockets, of, onUnsupportedCapability };
}

const until = async (done: () => unknown): Promise<void> => {
  const deadline = Date.now() + 5000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
};

const output = (text: string) => ({ kind: 'term_output', data: Buffer.from(text).toString('base64') });

test('a stream that comes back goes on after the last byte, and a chunk typed without an answer is repeated', async () => {
  let lost = 1;
  const { client, sockets, of } = machine({ input: () => (lost-- > 0 ? new Error('network') : undefined) });
  let shown = '';
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, {
    onOutput: data => (shown += Buffer.from(data).toString())
  });
  const viewer = of('sessions')[0].viewer;
  await until(() => sockets.length === 1);
  expect(new URL(sockets[0].url).searchParams.get('topic')).toBe(`term.${SESSION.id}.${viewer}`);
  expect(terminal.write('early')).toBe(false);
  sockets[0].open();
  sockets[0].send(output('hello'), 5);
  expect(terminal.write('a')).toBe(true);
  await until(() => of('input').length === 1);
  terminal.write('b');
  sockets[0].close(1011);
  expect(terminal.write('typed while away')).toBe(false);
  await new Promise(resolve => setTimeout(resolve, 700));
  expect(of('input')).toHaveLength(1);
  await until(() => sockets.length === 2);
  expect(new URL(sockets[1].url).searchParams.get('after')).toBe('5');
  sockets[1].open();
  sockets[1].send(output(' again'), 11);
  await until(() => of('input').length === 3);
  expect(of('input')).toEqual([
    { viewer, at: 0, data: 'a' },
    { viewer, at: 0, data: 'a' },
    { viewer, at: 1, data: 'b' }
  ]);
  expect(shown).toBe('hello again');
  terminal.detach();
});

test('another window that types silences this one until it takes the typing back', async () => {
  const { client, sockets, of } = machine();
  const states: object[] = [];
  const terminal = await client.attachTerminal(SESSION.id, { cols: 80, rows: 24 }, {
    onOutput: () => {},
    onState: state => states.push(state)
  });
  await until(() => sockets.length === 1);
  sockets[0].open();
  sockets[0].send({ kind: 'term_state', cols: 80, rows: 24, typist: 'other' });
  expect(states).toEqual([{ cols: 80, rows: 24, typing: false }]);
  expect(terminal.write('x')).toBe(false);
  terminal.resize(10, 10);
  await terminal.take(90, 30);
  expect(terminal.write('y')).toBe(true);
  await until(() => of('input').length === 1);
  expect(of('input')[0]).toMatchObject({ at: 0, data: 'y' });
  expect(of('resize')).toEqual([]);
  terminal.detach();
});

test('text the machine refuses is dropped, and this window is told that it does not type', async () => {
  const { client, sockets, of } = machine({
    input: () => ({ status: 409, body: { error: 'another window types', code: 'not_typist' } })
  });
  const states: object[] = [];
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, {
    onOutput: () => {},
    onState: state => states.push(state)
  });
  await until(() => sockets.length === 1);
  sockets[0].open();
  expect(terminal.write('x')).toBe(true);
  await until(() => !terminal.write('y'));
  expect(of('input')).toHaveLength(1);
  expect(states).toEqual([{ cols: 80, rows: 24, typing: false }]);
  await terminal.take(90, 30);
  expect(states.at(-1)).toEqual({ cols: 90, rows: 30, typing: true });
  expect(terminal.write('z')).toBe(true);
  terminal.detach();
});

test('taking over is repeated until it is answered, and only then typing starts anew', async () => {
  let lost = 1;
  const { client, sockets, of } = machine({ attach: () => (lost-- > 0 ? new Error('network') : undefined) });
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  const { viewer } = of('sessions')[0];
  await until(() => sockets.length === 1);
  sockets[0].open();
  terminal.write('before');
  await until(() => of('input').length === 1);
  sockets[0].send({ kind: 'term_state', cols: 80, rows: 24, typist: 'other' });
  const taken = terminal.take(80, 24);
  // The machine did it, only its answer got lost.
  sockets[0].send({ kind: 'term_state', cols: 80, rows: 24, typist: viewer });
  expect(terminal.write('after')).toBe(true);
  await taken;
  await until(() => of('input').length === 2);
  expect(of('attach')).toHaveLength(2);
  expect(of('input')[1]).toEqual({ viewer, at: 0, data: 'after' });
  terminal.detach();
});

test('taking over ends with the refusal, or with the terminal', async () => {
  const answers: Answer[] = [{ status: 404, body: { error: 'no such terminal session', code: 'not_found' } }, new Error('network')];
  const { client, sockets, of } = machine({ attach: () => answers.shift() });
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  await until(() => sockets.length === 1);
  sockets[0].open();
  await expect(terminal.take(80, 24)).rejects.toMatchObject({ code: 'not_found' });
  const taken = terminal.take(80, 24);
  await until(() => of('attach').length === 2);
  terminal.detach();
  await expect(taken).rejects.toThrow('detached');
});

test.each(['input', 'ack'])('a sign-in that is refused once does not end the %s', async action => {
  let refused = 1;
  const { client, sockets, of } = machine({
    [action]: () => (refused-- > 0 ? { status: 401, body: { error: 'expired' } } : undefined)
  });
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  await until(() => sockets.length === 1);
  sockets[0].open();
  terminal.write('x');
  sockets[0].send(output('x'.repeat(16 * 1024)), 16 * 1024);
  await until(() => sockets.length === 2);
  sockets[1].open();
  await until(() => of(action).length === 2);
  expect(of(action)[1]).toEqual(of(action)[0]);
  expect(terminal.write('y')).toBe(true);
  terminal.detach();
});

test('a call that is never answered is made again', async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const limit = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
  let silent = 1;
  const { client, sockets, of } = machine({ input: () => (silent-- > 0 ? 'none' : undefined) });
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  await until(() => sockets.length === 1);
  sockets[0].open();
  terminal.write('x');
  await until(() => of('input').length === 2);
  expect(limit).toHaveBeenLastCalledWith(15_000);
  limit.mockRestore();
  terminal.detach();
});

test('a link that went silent is dialed again, for chats and terminals', async () => {
  const { client, sockets } = machine();
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  client.connect();
  await until(() => sockets.length === 2);
  jest.useFakeTimers();
  try {
    for (const socket of sockets) socket.open();
    for (let i = 0; i < 3; i++) {
      for (const socket of sockets) socket.emit('message', { data: ': ping\n\n' });
      await jest.advanceTimersByTimeAsync(20_000);
    }
    expect(sockets).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(30_000);
  } finally {
    jest.useRealTimers();
  }
  await until(() => sockets.length === 4);
  expect(sockets.slice(0, 2).map(socket => socket.readyState)).toEqual([3, 3]);
  terminal.detach();
  client.close();
});

test('a long paste is cut between characters', async () => {
  const { client, sockets, of } = machine();
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} });
  await until(() => sockets.length === 1);
  sockets[0].open();
  const start = 'a'.repeat(64 * 1024 - 1);
  terminal.write(`${start}\u{1f600}b`);
  await until(() => of('input').length === 2);
  expect(of('input').map(({ at, data }) => [at, data.length])).toEqual([[0, start.length], [start.length, 3]]);
  expect(of('input')[1].data).toBe('\u{1f600}b');
  terminal.detach();
});

test('output is acknowledged from 16 KiB on, and old output is marked', async () => {
  const { client, sockets, of } = machine({ attach: () => ({ status: 200, body: { session: { ...SESSION, end: 3 } } }) });
  const heard: Array<[string, boolean]> = [];
  const terminal = await client.attachTerminal(SESSION.id, { cols: 80, rows: 24 }, {
    onOutput: (data, replay) => heard.push([Buffer.from(data).toString().slice(0, 9), replay])
  });
  await until(() => sockets.length === 1);
  sockets[0].open();
  sockets[0].send(output('oldnew'), 6);
  sockets[0].send(output('x'.repeat(16 * 1024)), 6 + 16 * 1024);
  await until(() => of('ack').length === 1);
  expect(of('ack')).toEqual([{ viewer: expect.any(String), at: 6 + 16 * 1024 }]);
  expect(heard).toEqual([['old', true], ['new', false], ['xxxxxxxxx', false]]);
  terminal.detach();
});

test.each([
  ['the exit', { kind: 'term_exit', exitCode: 3 }],
  ['a refusal', { kind: 'term_refused', code: 'not_found', error: 'no such terminal session' }]
])('after %s nothing dials again', async (_name, last) => {
  const { client, sockets } = machine();
  const heard: object[] = [];
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, {
    onOutput: () => {},
    onExit: exit => heard.push(exit),
    onRefused: refusal => heard.push(refusal)
  });
  await until(() => sockets.length === 1);
  sockets[0].open();
  sockets[0].send(last);
  sockets[0].close(1000);
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(sockets).toHaveLength(1);
  expect(terminal.write('x')).toBe(false);
  expect(heard).toEqual([
    last.kind === 'term_exit' ? { exitCode: 3 } : { code: 'not_found', message: 'no such terminal session' }
  ]);
});

test('a refusal keeps its code', async () => {
  const { client } = machine({
    sessions: () => ({ status: 429, body: { error: 'too many', code: 'too_many_sessions' } })
  });
  await expect(client.openTerminal({ cols: 80, rows: 24 }, { onOutput: () => {} })).rejects.toMatchObject({
    status: 429,
    code: 'too_many_sessions'
  });
});

test('a machine that has not said yet what it can do is asked again; one without terminals is not', async () => {
  const answers: Array<string[] | null> = [null, ['term'], ['agent']];
  const { client, sockets, onUnsupportedCapability } = machine({}, () => answers.shift()!);
  const states: string[] = [];
  await client.openTerminal({ cols: 80, rows: 24 }, {
    onOutput: () => {},
    onConnectionChange: state => states.push(state.status)
  });
  await until(() => sockets.length === 1);
  expect(states).toEqual(['connecting', 'offline', 'connecting']);
  sockets[0].open();
  sockets[0].close(1011);
  await until(() => states.at(-1) === 'unsupported_capability');
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(sockets).toHaveLength(1);
  // That hook is about what the application itself needs.
  expect(onUnsupportedCapability).not.toHaveBeenCalled();
});

test('a sign-in that ended while the link was down is the last thing a terminal says', async () => {
  const answers: Array<string[] | number> = [['term'], 401];
  const { client, sockets } = machine({}, () => answers.shift()!);
  const states: string[] = [];
  const terminal = await client.openTerminal({ cols: 80, rows: 24 }, {
    onOutput: () => {},
    onConnectionChange: state => states.push(state.status)
  });
  await until(() => sockets.length === 1);
  sockets[0].open();
  sockets[0].close(1011);
  await until(() => states.at(-1) === 'auth_error');
  expect(terminal.write('x')).toBe(false);
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(sockets).toHaveLength(1);
});
