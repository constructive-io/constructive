// A terminal on a machine: what it prints arrives on an event stream that
// reconnects where it stopped; what is typed goes out as calls, one at a time
// and each with its position, so that a repeated call types nothing twice.

import type { BridgeConnectionState } from './host-types';
import type { TunnelStreamClient } from './stream-client';

export interface TerminalSession {
  id: string;
  name: string;
  /** False for a stored command: it takes no input and has no size. */
  interactive: boolean;
  startedAt: number;
  cols: number;
  rows: number;
  /** The window that types in it. */
  typist: string;
  /** The output the machine still has, in bytes since the start. */
  start: number;
  end: number;
  exitCode?: number;
  signal?: number;
}

export interface TerminalList {
  shells: string[];
  commands: string[];
  /** Running ones, and those that ended in the last minutes. */
  sessions: TerminalSession[];
}

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface OpenTerminalOptions extends TerminalSize {
  /** Which shell. Default: the machine's first one. */
  shell?: string;
  /** Start this stored command instead of a shell. */
  command?: string;
}

export interface TerminalHandlers {
  /**
   * `replay` marks what was printed before this window attached. A terminal that
   * draws it must not answer the queries in it.
   */
  onOutput(data: Uint8Array, replay: boolean): void;
  /** Output between the last piece and the next one is lost. */
  onGap?(): void;
  onState?(state: TerminalSize & { typing: boolean }): void;
  onExit?(exit: { exitCode: number; signal?: number }): void;
  /** The machine does not show this session (any more). Nothing follows. */
  onRefused?(refusal: { code: string; message: string }): void;
  onConnectionChange?(state: BridgeConnectionState): void;
}

export type TerminalStreamPayload =
  | { kind: 'term_output'; data: string }
  | ({ kind: 'term_state'; typist: string } & TerminalSize)
  | { kind: 'term_exit'; exitCode: number; signal?: number }
  | { kind: 'term_refused'; code: string; error: string };

/** What a terminal needs of its machine. */
export interface TerminalLink {
  call<T>(method: string, path: string, body?: unknown): Promise<T>;
  stream(topic: string): TunnelStreamClient<{ payload: TerminalStreamPayload; seq?: number }>;
  /** The machine said no, as opposed to not answering. */
  isRefusal(err: unknown): boolean;
  /** The sign-in was refused, which the next one may not be. */
  isAuthError(err: unknown): boolean;
}

const ACK_BYTES = 16 * 1024;
const ACK_INTERVAL_MS = 100;
const RETRY_MS = 500;
const MAX_INPUT_CHARS = 64 * 1024;

const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export class Terminal {
  private readonly stream: ReturnType<TerminalLink['stream']>;
  private readonly path: string;
  private typing = true;
  private closed = false;
  private typed = '';
  private at = 0;
  /** The size last seen, and the one that waits to be sent. */
  private shown: TerminalSize;
  private size: TerminalSize | null = null;
  private acked = 0;
  private acking = false;
  private last: Promise<unknown> = Promise.resolve();

  /** @internal Use `openTerminal` or `attachTerminal`. */
  constructor(
    private readonly link: TerminalLink,
    readonly session: TerminalSession,
    private readonly viewer: string,
    private readonly handlers: TerminalHandlers
  ) {
    this.shown = { cols: session.cols, rows: session.rows };
    this.path = `/term/sessions/${encodeURIComponent(session.id)}`;
    this.stream = link.stream(`term.${session.id}.${viewer}`);
    this.stream.onGap(() => handlers.onGap?.());
    this.stream.onConnectionChange(state => {
      // These two do not reconnect, so nothing waits for them either.
      if (state.status === 'auth_error' || state.status === 'unsupported_capability') this.detach();
      handlers.onConnectionChange?.(state);
    });
    this.stream.onEvent(({ payload }) => this.receive(payload));
    this.stream.connect();
  }

  get id(): string {
    return this.session.id;
  }

  /** False when the text goes nowhere: another window types, or the machine is away. */
  write(data: string): boolean {
    if (
      !this.typing ||
      this.closed ||
      !this.session.interactive ||
      this.stream.state.status !== 'connected'
    ) {
      return false;
    }
    if (!this.typed) this.inTurn(() => this.sendTyped()).catch(() => {});
    this.typed += data;
    return true;
  }

  resize(cols: number, rows: number): void {
    if (!this.typing || this.closed) return;
    if (!this.size) {
      this.inTurn(async () => {
        const size = this.size;
        this.size = null;
        await this.deliver('resize', size);
      }).catch(() => {});
    }
    this.size = { cols, rows };
  }

  /** Moves typing to this window, as soon as the machine answers. */
  take(cols: number, rows: number): Promise<void> {
    return this.inTurn(async () => {
      await this.deliver('attach', { cols, rows });
      this.at = 0;
      if (!this.typing) this.show({ cols, rows, typing: true });
    });
  }

  /** Ends the program. */
  async end(): Promise<void> {
    await this.link.call('DELETE', this.path);
  }

  /** Stops watching. The program goes on. */
  detach(): void {
    this.closed = true;
    this.stream.dispose();
  }

  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = this.last.then(job);
    this.last = next.catch((): undefined => undefined);
    return next;
  }

  private async sendTyped(): Promise<void> {
    while (this.typed) {
      let data = this.typed.slice(0, MAX_INPUT_CHARS);
      // Half a character does not survive on its own.
      if (data !== this.typed && /[\ud800-\udbff]$/.test(data)) data = data.slice(0, -1);
      try {
        this.at = (await this.deliver<{ at: number }>('input', { at: this.at, data })).at;
      } catch {
        this.typed = '';
        if (!this.closed) this.show({ ...this.shown, typing: false });
        return;
      }
      this.typed = this.typed.slice(data.length);
    }
  }

  /** Repeats a call until it is answered. Throws the refusal, or once nobody waits any more. */
  private async deliver<T>(action: string, body: object): Promise<T> {
    while (!this.closed) {
      try {
        return await this.link.call<T>('POST', `${this.path}/${action}`, { viewer: this.viewer, ...body });
      } catch (err) {
        if (this.link.isRefusal(err)) throw err;
        // Dialing takes a new sign-in, and ends this terminal when there is none.
        if (this.link.isAuthError(err)) this.stream.redial('sign-in refused');
        do await pause(RETRY_MS);
        while (!this.closed && this.stream.state.status !== 'connected');
      }
    }
    throw new Error('This terminal is detached');
  }

  private show(state: TerminalSize & { typing: boolean }): void {
    this.shown = { cols: state.cols, rows: state.rows };
    this.typing = state.typing;
    this.handlers.onState?.(state);
  }

  private receive(payload: TerminalStreamPayload): void {
    switch (payload.kind) {
    case 'term_output': {
      const data = Uint8Array.from(atob(payload.data), char => char.charCodeAt(0));
      const old = data.length - Math.min(data.length, Math.max(0, this.stream.lastSeq - this.session.end));
      void this.acknowledge();
      if (old > 0) this.handlers.onOutput(data.subarray(0, old), true);
      if (old < data.length) this.handlers.onOutput(data.subarray(old), false);
      return;
    }
    case 'term_state':
      this.show({ cols: payload.cols, rows: payload.rows, typing: payload.typist === this.viewer });
      return;
    case 'term_exit':
      this.detach();
      this.handlers.onExit?.({ exitCode: payload.exitCode, signal: payload.signal });
      return;
    case 'term_refused':
      this.detach();
      this.handlers.onRefused?.({ code: payload.code, message: payload.error });
    }
  }

  private async acknowledge(): Promise<void> {
    if (this.acking) return;
    this.acking = true;
    while (!this.closed && this.stream.lastSeq - this.acked >= ACK_BYTES) {
      const at = this.stream.lastSeq;
      try {
        await this.deliver('ack', { at });
      } catch {
        break;
      }
      this.acked = at;
      await pause(ACK_INTERVAL_MS);
    }
    this.acking = false;
  }
}

export async function openTerminal(
  link: TerminalLink,
  options: OpenTerminalOptions,
  handlers: TerminalHandlers
): Promise<Terminal> {
  const viewer = globalThis.crypto.randomUUID();
  const { session } = await link.call<{ session: TerminalSession }>('POST', '/term/sessions', {
    ...options,
    viewer
  });
  return new Terminal(link, { ...session, end: 0 }, viewer, handlers);
}

/** Shows a session that already runs, and takes over the typing. */
export async function attachTerminal(
  link: TerminalLink,
  id: string,
  size: TerminalSize,
  handlers: TerminalHandlers
): Promise<Terminal> {
  const viewer = globalThis.crypto.randomUUID();
  const { session } = await link.call<{ session: TerminalSession }>(
    'POST',
    `/term/sessions/${encodeURIComponent(id)}/attach`,
    { viewer, cols: size.cols, rows: size.rows }
  );
  return new Terminal(link, session, viewer, handlers);
}
