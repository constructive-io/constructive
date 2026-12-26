// Incremental Server-Sent Events (SSE) parser for both WebSocket-carried and
// HTTP-streamed daemon event feeds. Handles arbitrary chunk boundaries, CRLF,
// `id:` cursors, `: gap` / `: ping` comments, and multi-line `data:` blocks.

import type { HostEvent } from './host-types';

/** What the parser needs of an event: anything with a payload. */
export interface SseEvent {
  payload: unknown;
  seq?: number;
}

export interface SseCallbacks<E extends SseEvent = HostEvent> {
  onEvent(event: E, id?: number): void;
  onGap(): void;
  onPing?(): void;
}

export class SseStreamParser<E extends SseEvent = HostEvent> {
  private buffer = '';
  private eventId: number | undefined;
  private dataLines: string[] = [];
  private readonly cb: SseCallbacks<E>;

  constructor(callbacks: SseCallbacks<E>) {
    this.cb = callbacks;
  }

  feed(chunk: string): void {
    this.buffer += chunk;
    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf('\n')) >= 0) {
      let line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      this.processLine(line);
    }
  }

  reset(): void {
    this.buffer = '';
    this.eventId = undefined;
    this.dataLines = [];
  }

  private processLine(line: string): void {
    if (line === '') {
      this.flush();
      return;
    }
    if (line.startsWith(':')) {
      const comment = line.slice(1).trim();
      if (comment === 'gap') {
        this.cb.onGap();
      } else if (comment === 'ping') {
        this.cb.onPing?.();
      }
      return;
    }
    const colon = line.indexOf(':');
    const field = colon >= 0 ? line.slice(0, colon) : line;
    let value = colon >= 0 ? line.slice(colon + 1) : '';
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'id') {
      if (/^\d+$/.test(value.trim())) {
        const parsed = Number(value.trim());
        if (Number.isSafeInteger(parsed)) {
          this.eventId = parsed;
        }
      }
    } else if (field === 'data') {
      this.dataLines.push(value);
    }
  }

  private flush(): void {
    if (this.dataLines.length === 0) {
      this.eventId = undefined;
      return;
    }
    const raw = this.dataLines.join('\n');
    const id = this.eventId;
    this.dataLines = [];
    this.eventId = undefined;
    try {
      const parsed = JSON.parse(raw) as E;
      if (parsed && typeof parsed === 'object' && parsed.payload) {
        this.cb.onEvent(parsed, id ?? (parsed.seq > 0 ? parsed.seq : undefined));
      }
    } catch {
      // Ignore malformed JSON event line
    }
  }
}
