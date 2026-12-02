import { randomUUID } from 'node:crypto';

import type { Request, RequestHandler } from 'express';
import { graphileCache } from 'graphile-cache';

type Emit = (event: string, values?: Record<string, unknown>) => void;
const requests = new WeakMap<Request, Emit>();
export const getPerfRequest = (req: Request): Emit | undefined => requests.get(req);

function memory() {
  const { rss, heapUsed } = process.memoryUsage();
  return {
    rss,
    heapUsed,
    handlers: graphileCache.size,
    cacheMax: graphileCache.max,
    cacheHeapBytes: graphileCache.calculatedSize,
    cacheBudgetBytes: graphileCache.maxSize,
  };
}

/** A dedicated machine-readable stdout record; ordinary server logs may be interleaved. */
export function startPerfTrace(runId: string): { middleware: RequestHandler; stop(): void } {
  const instance = randomUUID();
  let blocked = false;
  let lost = 0;
  const emit: Emit = (event, values) => {
    if (blocked) {
      lost++;
      return;
    }
    const ready = process.stdout.write(
      JSON.stringify({
        format: 'cnc-perf-v1',
        instance,
        pid: process.pid,
        runId,
        at: Date.now(),
        event,
        ...values,
      }) + '\n'
    );
    if (!ready) {
      blocked = true;
      process.stdout.once('drain', () => {
        blocked = false;
        if (lost) {
          const count = lost;
          lost = 0;
          emit('lost', { count });
        }
      });
    }
  };
  let sequence = 0;
  const sample = () => emit('sample', memory());
  const middleware: RequestHandler = (req, res, next) => {
    if (req.get('x-cperf-run') !== runId) return next();
    const phase = req.get('x-cperf-phase');
    const group = req.get('x-cperf-group');
    const client = req.get('x-cperf-client');
    if (![phase, group, client].every((v) => v && /^[a-zA-Z0-9_-]{1,64}$/.test(v))) return next();
    const id = ++sequence;
    const record: Emit = (event, values) => emit(event, { id, client, phase, group, ...values });
    requests.set(req, record);
    const start = performance.now();
    record('received');
    const finish = () => {
      const aborted = !res.writableFinished;
      record('complete', {
        aborted,
        status: aborted ? null : res.statusCode,
        durationMs: performance.now() - start,
        ...(group === 'checkpoint' && memory()),
      });
      res.off('finish', finish);
      res.off('close', finish);
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  };
  sample();
  const timer = setInterval(sample, 1000).unref();
  return {
    middleware,
    stop() {
      clearInterval(timer);
      sample();
    },
  };
}
