// The terminal module: the sessions that run on this machine, what they printed
// lately, and the routes that drive them. A session belongs to the machine, not
// to a connection: it goes on when nobody watches.

import { randomUUID } from 'node:crypto';
import type http from 'node:http';

import {
  loadPty,
  startCommand,
  startShell,
  type TerminalExit,
  type TerminalPolicy,
  type TerminalProcess,
} from '@constructive-db/machine-runner/terminal';

import { type HostExtraRouteHandler, HttpError, readJsonBody } from './http-server.js';

export const TERM_CAPABILITY = 'term';

const SCROLLBACK_BYTES = 256 * 1024;
/** A program waits while the window that types in it is further behind than this. */
const HOLD_BYTES = SCROLLBACK_BYTES / 2;
const MAX_SESSIONS = 8;
const MAX_READERS = 16;
/** Ended sessions stay readable for a while, so that a reconnecting client learns the exit code. */
const ENDED_KEPT = 8;
const ENDED_KEPT_MS = 10 * 60_000;
const MAX_INPUT_CHARS = 64 * 1024;
const PING_MS = 20_000;
const CHUNK_BYTES = 16 * 1024;
/** Output on its way to all readers together. Whatever is on its way delays every other call. */
const WINDOW_BYTES = 128 * 1024;
/** One reader may always have this much on its way. Clients acknowledge at least this often. */
const READER_WINDOW_BYTES = 16 * 1024;
/** A window that takes nothing for this long no longer holds the program back. */
const STUCK_MS = 10_000;

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const IS_UUID = new RegExp(`^${UUID}$`);
const TOPIC = new RegExp(`^term\\.(${UUID})\\.(${UUID})$`);

/** The last bytes a session printed, addressed by their position in all it ever printed. */
class Scrollback {
  end = 0;
  private readonly ring = Buffer.alloc(SCROLLBACK_BYTES);

  get start(): number {
    return Math.max(0, this.end - SCROLLBACK_BYTES);
  }

  push(data: Buffer): void {
    const kept = data.subarray(Math.max(0, data.length - SCROLLBACK_BYTES));
    this.end += data.length - kept.length;
    const first = kept.copy(this.ring, this.end % SCROLLBACK_BYTES);
    kept.copy(this.ring, 0, first);
    this.end += kept.length;
  }

  read(from: number): Buffer {
    const at = from % SCROLLBACK_BYTES;
    const size = Math.min(CHUNK_BYTES, this.end - from, SCROLLBACK_BYTES - at);
    return this.ring.subarray(at, at + size);
  }
}

/** How far a window has taken the output, and since when it owes the next step. */
interface Progress {
  acked: number;
  since: number;
}

interface Reader extends Progress {
  /** Sent up to here. */
  at: number;
  wake(): void;
  end(): void;
}

interface Session {
  readonly id: string;
  readonly name: string;
  readonly interactive: boolean;
  readonly startedAt: number;
  readonly process: TerminalProcess;
  readonly output: Scrollback;
  readonly readers: Map<string, Reader>;
  cols: number;
  rows: number;
  /** The one window whose input counts, and how much of its input arrived. */
  typist: string;
  received: number;
  /** Where the typing window is while it has no stream, or not yet. */
  awaited: Progress;
  held: boolean;
  recheck?: NodeJS.Timeout;
  exit?: TerminalExit;
}

const own = <T>(record: Record<string, T> | undefined, name: string): T | undefined =>
  record && Object.hasOwn(record, name) ? record[name] : undefined;

function viewerOf(body: Record<string, unknown>): string {
  if (typeof body.viewer === 'string' && IS_UUID.test(body.viewer)) return body.viewer;
  throw new HttpError(400, 'viewer must be a uuid', 'invalid');
}

function sizeOf(body: Record<string, unknown>): { cols: number; rows: number } {
  const size = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1000;
  const { cols, rows } = body;
  if (size(cols) && size(rows)) return { cols, rows };
  throw new HttpError(400, 'cols and rows must be between 1 and 1000', 'invalid');
}

function positionOf(body: Record<string, unknown>): number {
  if (Number.isSafeInteger(body.at) && (body.at as number) >= 0) return body.at as number;
  throw new HttpError(400, 'at must be a non-negative integer', 'invalid');
}

export interface TerminalModuleOptions {
  /** Called once per session, when its program has started. */
  onStarted?: (session: { id: string; startedAt: number }) => void;
}

export class TerminalModule {
  private readonly sessions = new Map<string, Session>();
  private readonly readers = new Set<Reader>();
  private starting = 0;
  private unacked = 0;
  /** Aborted by `stopWork()`, then replaced by `resumeWork()`. */
  private work = new AbortController();

  constructor(
    private readonly policy: TerminalPolicy,
    private readonly options: TerminalModuleOptions = {},
  ) {}

  /** Rejects when this machine cannot run a terminal. */
  static async create(
    policy: TerminalPolicy,
    options?: TerminalModuleOptions,
  ): Promise<TerminalModule> {
    await loadPty();
    return new TerminalModule(policy, options);
  }

  /** Ends every session, waits for the programs, and starts none until `resumeWork()`. */
  async stopWork(): Promise<void> {
    this.work.abort();
    await Promise.all([...this.sessions.values()].map((s) => s.process.end()));
    for (const reader of [...this.readers]) reader.end();
  }

  resumeWork(): void {
    if (this.work.signal.aborted) this.work = new AbortController();
  }

  readonly handler: HostExtraRouteHandler = async (req, res, url) => {
    if (url.pathname === '/events/stream') {
      const topic = url.searchParams.get('topic') ?? '';
      if (req.method !== 'GET' || !topic.startsWith('term.')) return false;
      this.follow(topic, Number(url.searchParams.get('after') ?? 0), res);
      return true;
    }
    if (url.pathname !== '/term' && !url.pathname.startsWith('/term/')) return false;

    const answer = await this.route(
      `${req.method} ${url.pathname}`,
      async () => (req.method === 'POST' ? readJsonBody(req) : {}),
    );
    const raw = JSON.stringify(answer);
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(raw),
    });
    res.end(raw);
    return true;
  };

  private async route(
    route: string,
    readBody: () => Promise<Record<string, unknown>>,
  ): Promise<object> {
    if (route === 'GET /term') {
      return {
        shells: Object.keys(this.policy.shells),
        commands: Object.keys(this.policy.commands ?? {}),
        sessions: [...this.sessions.values()].map(view),
      };
    }
    if (route === 'POST /term/sessions') return { session: view(await this.open(await readBody())) };

    const [, method, id, action] =
      /^(POST|DELETE) \/term\/sessions\/([^/]+)(?:\/(attach|input|resize|ack))?$/.exec(route) ?? [];
    if (!method || (method === 'POST') !== Boolean(action)) throw new HttpError(404, 'not found', 'not_found');
    const session = this.sessions.get(id);
    if (!session) throw new HttpError(404, 'no such terminal session', 'not_found');

    if (method === 'DELETE') {
      await session.process.end();
      return { ended: true };
    }
    const body = await readBody();
    if (action === 'attach') {
      this.attach(session, viewerOf(body), sizeOf(body));
      return { session: view(session) };
    }
    if (action === 'ack') {
      this.acknowledge(session, viewerOf(body), positionOf(body));
      return { ok: true };
    }
    if (viewerOf(body) !== session.typist) {
      throw new HttpError(409, 'another window is typing in this terminal', 'not_typist');
    }
    if (action === 'resize') {
      this.resize(session, sizeOf(body));
      return { ok: true };
    }
    return { at: this.input(session, positionOf(body), body.data) };
  }

  private async open(body: Record<string, unknown>): Promise<Session> {
    const { shell, command } = body;
    const typist = viewerOf(body);
    const { cols, rows } = sizeOf(body);
    const interactive = command === undefined;
    const name = interactive ? (shell ?? Object.keys(this.policy.shells)[0]) : command;
    const argv = interactive ? own(this.policy.shells, String(name)) : undefined;
    const line = interactive ? undefined : own(this.policy.commands, String(name));
    if (!argv && !line) {
      throw new HttpError(404, `this machine has no ${interactive ? 'shell' : 'command'} '${name}'`, 'unknown_name');
    }
    this.needReaderFor();
    const running = [...this.sessions.values()].filter((s) => !s.exit).length;
    if (running + this.starting >= MAX_SESSIONS) {
      throw new HttpError(429, `at most ${MAX_SESSIONS} terminal sessions run at once`, 'too_many_sessions');
    }

    const { signal } = this.work;
    this.starting++;
    let program: TerminalProcess | undefined;
    try {
      signal.throwIfAborted();
      program = await (argv
        ? startShell(this.policy, argv, cols, rows)
        : startCommand(this.policy, line));
      signal.throwIfAborted();
    } catch (err) {
      await program?.end();
      const reason = signal.aborted ? 'this machine is stopped' : (err as Error).message;
      throw new HttpError(503, `could not start '${name}': ${reason}`, 'start_failed');
    } finally {
      this.starting--;
    }

    const session: Session = {
      id: randomUUID(),
      name: String(name),
      interactive,
      startedAt: Date.now(),
      process: program,
      output: new Scrollback(),
      readers: new Map(),
      cols,
      rows,
      typist,
      received: 0,
      awaited: { acked: 0, since: Date.now() },
      held: false,
    };
    this.sessions.set(session.id, session);
    program.onData((data) => {
      session.output.push(data);
      this.pace(session);
      wake(session);
    });
    program.onExit((exit) => {
      session.exit = exit;
      this.pace(session);
      wake(session);
      const old = [...this.sessions.values()].filter((s) => s.exit && s.readers.size === 0);
      for (const s of old.slice(0, -ENDED_KEPT)) this.sessions.delete(s.id);
      setTimeout(() => this.sessions.delete(session.id), ENDED_KEPT_MS).unref();
    });
    this.options.onStarted?.({ id: session.id, startedAt: session.startedAt });
    return session;
  }

  /** Asked before a window gets the typing: one that then cannot read would only silence the others. */
  private needReaderFor(reader?: Reader): void {
    if (!reader && this.readers.size >= MAX_READERS) {
      throw new HttpError(429, `at most ${MAX_READERS} windows show terminals at once`, 'too_many_readers');
    }
  }

  private attach(session: Session, viewer: string, size: { cols: number; rows: number }): void {
    this.needReaderFor(session.readers.get(viewer));
    session.typist = viewer;
    session.received = 0;
    session.awaited = { acked: session.output.end, since: Date.now() };
    this.resize(session, size);
    this.pace(session);
  }

  private resize(session: Session, { cols, rows }: { cols: number; rows: number }): void {
    if (!session.exit) session.process.resize?.(cols, rows);
    session.cols = cols;
    session.rows = rows;
    wake(session);
  }

  /** A client that got no answer sends the same text again; what already arrived is skipped. */
  private input(session: Session, at: number, data: unknown): number {
    if (typeof data !== 'string' || data.length > MAX_INPUT_CHARS) {
      throw new HttpError(400, `data must be a string of at most ${MAX_INPUT_CHARS}`, 'invalid');
    }
    if (!session.process.write) throw new HttpError(409, 'a command takes no input', 'no_input');
    if (at > session.received) throw new HttpError(409, 'input is missing before this', 'input_gap');
    const fresh = data.slice(session.received - at);
    if (fresh && !session.exit && !session.process.write(fresh)) {
      throw new HttpError(429, 'the program does not read its input', 'input_full');
    }
    session.received += fresh.length;
    return session.received;
  }

  private acknowledge(session: Session, viewer: string, at: number): void {
    const reader = session.readers.get(viewer);
    if (!reader || at <= reader.acked || at > reader.at) return;
    this.settle(reader, at);
    this.pace(session);
  }

  private settle(reader: Reader, at: number): void {
    this.unacked -= at - reader.acked;
    reader.acked = at;
    reader.since = Date.now();
    for (const r of this.readers) r.wake();
  }

  /**
   * A program waits for the window that types in it, as over ssh, also through a short break,
   * so that window misses nothing.
   */
  private pace(session: Session): void {
    const reader = session.readers.get(session.typist);
    const progress = reader ?? session.awaited;
    const behind = !session.exit && session.output.end - progress.acked > HOLD_BYTES;
    if (reader && !behind) reader.since = Date.now();
    const patience = progress.since + STUCK_MS - Date.now();
    const hold = behind && patience > 0;
    clearTimeout(session.recheck);
    if (hold) session.recheck = setTimeout(() => this.pace(session), patience);
    if (hold === session.held) return;
    session.held = hold;
    session.process.hold(hold);
  }

  /**
   * Sends what a session prints from `after` on, at the reader's own speed. It reads from the
   * scrollback, so nothing is queued per reader; a reader that falls out of it gets `: gap`.
   * A refusal is an event on a 200: a WebSocket viewer cannot see a status and would dial on.
   */
  private follow(topic: string, after: number, res: http.ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.write(': connected\n\n');
    const send = (payload: object, id?: number): void => {
      res.write(`${id === undefined ? '' : `id: ${id}\n`}data: ${JSON.stringify({ payload })}\n\n`);
    };
    const [, id, viewer] = TOPIC.exec(topic) ?? [];
    const session = this.sessions.get(id);
    session?.readers.get(viewer)?.end();
    if (!session || this.readers.size >= MAX_READERS) {
      send({
        kind: 'term_refused',
        ...(session
          ? { code: 'too_many_readers', error: `at most ${MAX_READERS} windows show terminals at once` }
          : { code: 'not_found', error: 'no such terminal session' }),
      });
      res.end();
      return;
    }

    const at = Number.isSafeInteger(after) && after >= 0 ? after : 0;
    const ping = setInterval(() => {
      if (!res.writableNeedDrain) res.write(': ping\n\n');
    }, PING_MS);
    const reader: Reader = {
      at,
      acked: at,
      since: Date.now(),
      wake: () => {},
      end: () => {
        if (!this.readers.delete(reader)) return;
        clearInterval(ping);
        if (session.readers.get(viewer) === reader) session.readers.delete(viewer);
        if (viewer === session.typist) {
          session.awaited = { acked: reader.acked, since: Date.now() };
        }
        this.settle(reader, reader.at);
        this.pace(session);
        reader.wake();
        res.end();
      },
    };
    this.readers.add(reader);
    session.readers.set(viewer, reader);
    res.once('close', () => reader.end());
    res.on('drain', () => reader.wake());
    this.pace(session);
    void this.run(session, reader, res, send);
  }

  private async run(
    session: Session,
    reader: Reader,
    res: http.ServerResponse,
    send: (payload: object, id?: number) => void,
  ): Promise<void> {
    const { output } = session;
    let shown = '';
    while (this.readers.has(reader)) {
      const { cols, rows, typist } = session;
      const state = `${cols} ${rows} ${typist}`;
      if (state !== shown) send({ kind: 'term_state', cols, rows, typist });
      shown = state;

      const room = reader.at - reader.acked < READER_WINDOW_BYTES || this.unacked < WINDOW_BYTES;
      if (reader.at !== output.end && room && !res.writableNeedDrain) {
        if (reader.at < output.start || reader.at > output.end) {
          res.write(': gap\n\n');
          this.settle(reader, reader.at);
          reader.at = reader.acked = output.start;
          continue;
        }
        const chunk = output.read(reader.at);
        reader.at += chunk.length;
        this.unacked += chunk.length;
        send({ kind: 'term_output', data: chunk.toString('base64') }, reader.at);
      } else if (reader.at === output.end && session.exit) {
        send({ kind: 'term_exit', ...session.exit });
        reader.end();
      } else {
        await new Promise<void>((resolve) => (reader.wake = resolve));
      }
    }
  }
}

function wake(session: Session): void {
  for (const reader of session.readers.values()) reader.wake();
}

const view = (s: Session) => ({
  id: s.id,
  name: s.name,
  interactive: s.interactive,
  startedAt: s.startedAt,
  cols: s.cols,
  rows: s.rows,
  typist: s.typist,
  start: s.output.start,
  end: s.output.end,
  ...s.exit,
});
