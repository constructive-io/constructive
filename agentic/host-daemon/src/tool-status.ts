import type { HostToolCall } from './types.js';

// The status a tool call settles at when the harness reports its end. A call the
// user denied keeps `denied`: the harness reports the blocked call as an error,
// and folding that into `error` would lose why it did not run.
export function settledToolStatus(
  current: HostToolCall['status'],
  aborted: boolean,
  isError: boolean | undefined,
): HostToolCall['status'] {
  if (aborted) return 'aborted';
  if (current === 'denied') return 'denied';
  return isError ? 'error' : 'ok';
}
