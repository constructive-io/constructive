// Monotonic durable event log with bounded in-memory ring + optional append-only
// JSONL WAL persistence on disk.
//
// Directly adopts Pine's battle-tested replay contract:
//  - Durable events get strictly increasing integer `seq` (1, 2, 3...)
//  - Ephemeral live deltas (`text_delta`, `thinking_delta`) get `seq: 0` (live-only)
//  - `bounds()` + `replayPage(after, limit, maxSeq)` let SSE streams capture a
//    watermark, hold live events in order while replaying missed pages, emit
//    `: gap` if the caller's cursor was compacted out of the ring, drain held
//    frames, and go live — ZERO lost events, ZERO duplicates.

import fs from 'node:fs';
import path from 'node:path';

import type { HostEvent, HostEventLogLike, HostEventPayload } from './types.js';

export interface EventLogOptions {
  /** Optional path to an append-only JSONL WAL file. Omit for in-memory mode. */
  walPath?: string;
  /** Maximum durable events kept in memory (oldest compacted out; triggers `: gap`). */
  maxEntries?: number;
}

const DEFAULT_MAX_ENTRIES = 20_000;

export class HostEventLog implements HostEventLogLike {
  private readonly walPath?: string;
  private readonly maxEntries: number;
  private readonly listeners = new Set<(event: HostEvent) => void>();
  private entries: HostEvent[] = [];
  private nextSeq = 1;

  constructor(options: EventLogOptions = {}) {
    this.walPath = options.walPath;
    this.maxEntries = Math.max(100, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    if (this.walPath) {
      this.loadWal(this.walPath);
    }
  }

  private loadWal(walPath: string): void {
    if (!fs.existsSync(walPath)) return;
    const raw = fs.readFileSync(walPath, 'utf8');
    const loaded: HostEvent[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as HostEvent;
        if (typeof parsed.seq === 'number' && parsed.seq > 0 && parsed.payload) {
          loaded.push(parsed);
          if (parsed.seq >= this.nextSeq) {
            this.nextSeq = parsed.seq + 1;
          }
        }
      } catch {
        // Ignore truncated trailing WAL line after an unclean shutdown.
      }
    }
    this.entries =
      loaded.length > this.maxEntries ? loaded.slice(loaded.length - this.maxEntries) : loaded;
  }

  /** Append a durable event (monotonic seq > 0), persist to WAL, and fan out to subscribers. */
  append(payload: HostEventPayload, ts = Date.now()): HostEvent {
    const event: HostEvent = {
      seq: this.nextSeq++,
      ts,
      payload,
    };
    this.entries.push(event);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    if (this.walPath) {
      fs.mkdirSync(path.dirname(this.walPath), { recursive: true, mode: 0o700 });
      fs.appendFileSync(this.walPath, `${JSON.stringify(event)}\n`, { mode: 0o600 });
    }
    this.notify(event);
    return event;
  }

  /** Emit a live-only ephemeral event (`seq: 0`, e.g. text/thinking deltas) without WAL write. */
  emitLive(payload: HostEventPayload, ts = Date.now()): HostEvent {
    const event: HostEvent = { seq: 0, ts, payload };
    this.notify(event);
    return event;
  }

  private notify(event: HostEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // Never allow one broken subscriber to kill fan-out to other viewers.
      }
    }
  }

  lastSeq(): number {
    return this.nextSeq - 1;
  }

  bounds(): { min: number; max: number } | undefined {
    if (this.entries.length === 0) return undefined;
    return {
      min: this.entries[0].seq,
      max: this.entries[this.entries.length - 1].seq,
    };
  }

  replayPage(
    after: number,
    limit: number,
    maxSeq: number,
  ): { events: HostEvent[]; cursor: number; done: boolean } {
    const page: HostEvent[] = [];
    let cursor = after;
    for (const entry of this.entries) {
      if (entry.seq <= after) continue;
      if (entry.seq > maxSeq) break;
      page.push(entry);
      cursor = entry.seq;
      if (page.length >= limit) {
        return { events: page, cursor, done: cursor >= maxSeq };
      }
    }
    return { events: page, cursor, done: true };
  }

  subscribe(listener: (event: HostEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Read all retained durable events for a chat (useful for snapshot reconstruction). */
  forChat(chatId: string): HostEvent[] {
    return this.entries.filter(
      (e) => 'chatId' in e.payload && (e.payload as { chatId?: string }).chatId === chatId,
    );
  }
}
