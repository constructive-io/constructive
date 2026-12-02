import { EventEmitter } from 'node:events';

import type { NextFunction, Request, Response } from 'express';

import { getPerfRequest, startPerfTrace } from '../perf-trace';

describe('HTTP benchmark tracing', () => {
  it('traces only tagged requests and counts a disconnected request once', () => {
    const write = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    const trace = startPerfTrace('bench');
    try {
      const headers: Record<string, string> = {
        'x-cperf-run': 'other',
        'x-cperf-client': 'one',
        'x-cperf-phase': 'impact-1',
        'x-cperf-group': 'cold',
      };
      const req = { get: (name: string) => headers[name] } as Request;
      const res = new EventEmitter() as Response;
      const next = jest.fn() as NextFunction;
      trace.middleware(req, res, next);
      expect(getPerfRequest(req)).toBeUndefined();
      headers['x-cperf-run'] = 'bench';
      trace.middleware(req, res, next);
      getPerfRequest(req)?.('slot', { queuedMs: 12, granted: false });
      res.emit('close');
      res.emit('finish');
      const records = write.mock.calls.map(([line]) => JSON.parse(String(line)));
      expect(records.map((r) => r.event)).toEqual(['sample', 'received', 'slot', 'complete']);
      expect(records[3]).toMatchObject({ id: records[1].id, runId: 'bench', aborted: true, status: null });
    } finally {
      trace.stop();
      write.mockRestore();
    }
  });
});
