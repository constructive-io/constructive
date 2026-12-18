import { classifySyncError, type SyncStatusEvent } from './sync-status';

/** How often an on-screen client polls the account's threads. */
export const SYNC_POLL_INTERVAL_MS = 10_000;

/** Max backoff interval for a failing poll. */
export const SYNC_POLL_MAX_INTERVAL_MS = 5 * 60_000;

export interface SyncPollDeps {
  /** One pull of the account's threads, through the sync lane. */
  pull(): Promise<void>;
  /** False while signed out: there is nothing to pull. */
  isSignedIn(): boolean;
  /**
   * Optional gate for whether polling has anything to find (e.g. an enrolled
   * machine). `undefined` or omitted means the gate is open and polling runs.
   */
  hasMachines?(): boolean | undefined;
  /**
   * Registers for sync status events. A pull that fails reports its failure
   * there and nowhere else, so this is how the poll learns a pull went wrong.
   */
  onStatus(listener: (event: SyncStatusEvent) => void): () => void;
  baseIntervalMs?: number;
  maxIntervalMs?: number;
}

/**
 * Polls the account's conversations while visible, backs off exponentially on
 * failure, pauses on sign-out or session-expired, and pulls immediately on
 * focus or resume.
 */
export class SyncPoll {
  private readonly deps: SyncPollDeps;
  private readonly baseMs: number;
  private readonly maxMs: number;
  private intervalMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visible = false;
  private pulling = false;
  private waitingForSignIn = false;
  private closed = false;
  private subscribed = true;
  private failed: SyncStatusEvent | null = null;
  private readonly unsubscribeStatus: () => void;

  constructor(deps: SyncPollDeps) {
    this.deps = deps;
    this.baseMs = deps.baseIntervalMs ?? SYNC_POLL_INTERVAL_MS;
    this.maxMs = deps.maxIntervalMs ?? SYNC_POLL_MAX_INTERVAL_MS;
    this.intervalMs = this.baseMs;
    this.unsubscribeStatus = deps.onStatus((event) => this.note(event));
  }

  /** Whether any app surface is visible on screen. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (visible) void this.run();
    else this.clearTimer();
  }

  /** A surface gained focus: pull at once, on top of the interval. */
  focus(): void {
    this.visible = true;
    void this.run();
  }

  /** A sign-in: polling may start again after a sign-out or an expired session. */
  resume(): void {
    this.waitingForSignIn = false;
    this.intervalMs = this.baseMs;
    void this.run();
  }

  /** A sign-out or shutdown: no timer survives it. */
  stop(): void {
    this.waitingForSignIn = true;
    this.clearTimer();
  }

  /** Stops polling and unsubscribes from status updates. */
  dispose(): void {
    this.stop();
    if (this.subscribed) {
      this.subscribed = false;
      this.unsubscribeStatus();
    }
  }

  close(): void {
    this.closed = true;
    this.dispose();
  }

  private note(event: SyncStatusEvent): void {
    if (event.kind === 'session-expired') {
      this.failed = event;
      this.waitingForSignIn = true;
      this.clearTimer();
    } else if (event.kind === 'offline' || event.kind === 'error') {
      // The pull in flight applies this in its own settle; one backoff per pull.
      this.failed = event;
      if (!this.pulling) {
        this.backOff();
        this.arm();
      }
    } else if (event.kind === 'idle') {
      this.intervalMs = this.baseMs;
    }
  }

  private async run(): Promise<void> {
    if (this.pulling || !this.canPoll()) return;
    if (!this.gateOpen()) {
      this.arm();
      return;
    }
    this.pulling = true;
    this.failed = null;
    this.clearTimer();
    try {
      await this.deps.pull();
    } catch (err) {
      if (!this.failed) this.note(classifySyncError(err));
    } finally {
      this.pulling = false;
      if (this.failed) this.backOff();
      else this.intervalMs = this.baseMs;
      this.arm();
    }
  }

  private canPoll(): boolean {
    return !this.closed && this.visible && !this.waitingForSignIn && this.deps.isSignedIn();
  }

  private gateOpen(): boolean {
    return this.deps.hasMachines ? this.deps.hasMachines() !== false : true;
  }

  private backOff(): void {
    this.intervalMs = Math.min(this.intervalMs * 2, this.maxMs);
  }

  private arm(): void {
    this.clearTimer();
    if (this.pulling || !this.canPoll()) return;
    const delay = this.gateOpen() ? this.intervalMs : this.baseMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

export interface PollWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  on(event: 'show' | 'hide' | 'minimize' | 'restore' | 'closed', listener: () => void): unknown;
}

export interface PollWindowEvents {
  all(): PollWindow[];
  onCreated(listener: (window: PollWindow) => void): void;
  onFocus(listener: () => void): void;
  onBlur(listener: () => void): void;
}

export interface PollVisibility {
  setVisible(visible: boolean): void;
  focus(): void;
}

export interface PollWindowEmitter {
  on(
    event: 'browser-window-created',
    listener: (event: unknown, window: PollWindow) => void
  ): unknown;
  on(event: 'browser-window-focus' | 'browser-window-blur', listener: () => void): unknown;
}

/** Adapts an Electron-like app emitter to `PollWindowEvents` without importing Electron. */
export function appWindowEvents(
  app: PollWindowEmitter,
  all: () => PollWindow[]
): PollWindowEvents {
  return {
    all,
    onCreated: (listener) => {
      app.on('browser-window-created', (_event, window) => listener(window));
    },
    onFocus: (listener) => {
      app.on('browser-window-focus', () => listener());
    },
    onBlur: (listener) => {
      app.on('browser-window-blur', () => listener());
    },
  };
}

/** Tracks visibility across a set of windows and feeds `setVisible` / `focus` to `SyncPoll`. */
export function trackWindowVisibility(poll: PollVisibility, events: PollWindowEvents): void {
  const tracked = new Set<PollWindow>();

  const sync = (): void => {
    poll.setVisible(events.all().some(isOnScreen));
  };

  const track = (window: PollWindow): void => {
    if (tracked.has(window)) return;
    tracked.add(window);
    for (const event of ['show', 'hide', 'minimize', 'restore'] as const) window.on(event, sync);
    window.on('closed', () => {
      tracked.delete(window);
      sync();
    });
  };

  for (const window of events.all()) track(window);
  events.onCreated((window) => {
    track(window);
    sync();
  });
  events.onFocus(() => {
    sync();
    poll.focus();
  });
  events.onBlur(sync);
  sync();
}

function isOnScreen(window: PollWindow): boolean {
  return !window.isDestroyed() && window.isVisible() && !window.isMinimized();
}
