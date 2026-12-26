import {
  cursorAfter,
  IncompleteRunLogEntry,
  type RunEventRecord,
  type RunLogReadStore,
  RunLogReassembler,
  START,
} from '@agentic-kit/run-log';

import { DEFAULT_READ_LIMIT } from './client';

/** Read logical entries while retaining the physical sequence of each commit. */
export function withReassembledRunLog<T extends RunLogReadStore>(source: T): T {
  const read: RunLogReadStore['read'] = async (runId, cursor = START, limit = DEFAULT_READ_LIMIT) => {
    if (limit <= 0) return { records: [], cursor };
    const readFrom = async (start: typeof cursor): Promise<RunEventRecord[]> => {
      const decoder = new RunLogReassembler();
      const records: RunEventRecord[] = [];
      let position = start;
      for (;;) {
        const page = await source.read(runId, position, limit);
        for (const record of page.records) {
          const decoded = start.afterSeq === 0 ? decoder.pushOrKeep(record) : decoder.push(record);
          if (decoded && decoded.seq > cursor.afterSeq) records.push(decoded);
          if (records.length === limit) return records;
        }
        if (page.records.length < limit) return records;
        position = cursorAfter(page.records, position);
      }
    };
    let records: RunEventRecord[];
    try {
      records = await readFrom(cursor);
    } catch (error) {
      // Some of its pieces may lie before the cursor.
      if (!(error instanceof IncompleteRunLogEntry)) throw error;
      records = await readFrom(START);
    }
    return { records, cursor: cursorAfter(records, cursor) };
  };
  return new Proxy(source, {
    get(target, property) {
      if (property === 'read') return read;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
