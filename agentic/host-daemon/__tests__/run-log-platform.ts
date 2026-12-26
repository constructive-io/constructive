import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { hashMachineToken } from '@constructive-db/machine-protocol/token.js';

interface Input {
  machineId: string;
  secret: string;
  token: string;
  threadId: string;
  runId: string;
  tokenHash: string;
  contentSync?: boolean;
  events: Array<{ key: string; recordedAt: number; entry: Entry }>;
  status: string;
  final?: boolean;
  sessionId: string;
  startedAt: string;
}

/** Any entry of a log; tests read into it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Entry = Record<string, any>;

export interface PlatformCall {
  verb: string;
  input: Input;
  body: string;
}

class Refusal extends Error {}

const OVER = ['succeeded', 'failed', 'cancelled'];
const MAX_BODY_BYTES = 100 * 1024;
const APPROVAL_ANSWER = 'constructive.approval.resolution';

/** The platform's functions for a machine, over HTTP and with the rules the database has. */
export async function startRunLogPlatform() {
  const machine = { id: randomUUID(), secret: 'machine-secret', isRevoked: false };
  /** The chats its owner placed on the machine. */
  const threads = new Set<string>();
  const runs: Array<{ id: string; threadId: string; status: string; finishedAt?: number }> = [];
  const sessions: Array<{
    runId: string;
    state: string;
    contentSync: boolean;
    tokenHash?: string;
    expiresAt: number;
  }> = [];
  const events: Array<{ runId: string; key: string; entry: Entry; recordedAt: number }> = [];
  const receipts = new Map<string, string>();

  const refuseIf = (isWrong: unknown, code: string) => {
    if (isWrong) throw new Refusal(code);
  };
  const isOver = (run: (typeof runs)[number]) => run.finishedAt !== undefined || OVER.includes(run.status);
  const checkMachine = ({ machineId, secret }: Input) => {
    refuseIf(machineId !== machine.id || secret !== machine.secret, 'MACHINE_CREDENTIAL_INVALID');
    refuseIf(machine.isRevoked, 'MACHINE_REVOKED');
  };
  const sessionOf = ({ token }: Input) => {
    const session = sessions.find(({ tokenHash }) => tokenHash === hashMachineToken(token))!;
    refuseIf(!session, 'TASK_CREDENTIAL_INVALID');
    refuseIf(machine.isRevoked, 'MACHINE_REVOKED');
    return { session, run: runs.find(({ id }) => id === session.runId) };
  };
  const openRunOf = (input: Input) => {
    const { session, run } = sessionOf(input);
    refuseIf(session.expiresAt <= Date.now() || !run || !threads.has(run.threadId), 'TASK_CREDENTIAL_INVALID');
    refuseIf(isOver(run!), 'RUN_CLOSED');
    return { session, run: run! };
  };

  const verbs: Record<string, (input: Input) => unknown> = {
    machinesHostOpenTask(input) {
      checkMachine(input);
      const { threadId, runId, tokenHash, contentSync } = input;
      refuseIf(!/^[0-9a-f]{64}$/.test(tokenHash) || !runId, 'TASK_REFUSED');
      refuseIf(!threads.has(threadId), 'THREAD_NOT_HERE');
      if (!runs.some(({ id }) => id === runId)) {
        // A run goes with its chat, the session next to it stays.
        refuseIf(sessions.some((candidate) => candidate.runId === runId), 'UNIQUE_VIOLATION');
        runs.push({ id: runId, threadId, status: 'running' });
        sessions.push({ runId, state: 'running', contentSync: true, expiresAt: 0 });
      }
      const run = runs.find(({ id }) => id === runId)!;
      refuseIf(run.threadId !== threadId, 'THREAD_NOT_HERE');
      refuseIf(isOver(run), 'RUN_CLOSED');
      const session = sessions.find((candidate) => candidate.runId === runId)!;
      Object.assign(session, { tokenHash, expiresAt: Date.now() + 900_000 });
      session.contentSync = contentSync ?? session.contentSync;
      return { taskRunId: runId, expiresInSeconds: 900 };
    },
    machinesHostAppend(input) {
      const { session, run } = openRunOf(input);
      refuseIf(!session.contentSync, 'CONTENT_SYNC_OFF');
      refuseIf(input.events.length > 200, 'ENTRY_NOT_ALLOWED');
      refuseIf(
        input.events.some(({ entry }) =>
          [entry.customType, entry.message?.customType].includes(APPROVAL_ANSWER),
        ),
        'ENTRY_NOT_ALLOWED',
      );
      const rows = () => events.filter(({ runId }) => runId === run.id);
      const before = rows().length;
      for (const { key, entry, recordedAt } of input.events) {
        if (rows().some((row) => row.key === `host:${key}`)) continue;
        events.push({ runId: run.id, key: `host:${key}`, entry, recordedAt });
      }
      const lastSeq = rows().length;
      return { accepted: lastSeq - before, lastSeq, runStatus: run.status };
    },
    machinesHostSetState(input) {
      const { status, final = false, contentSync } = input;
      const { session, run } = sessionOf(input);
      if (final && (!run || isOver(run))) {
        session.state = 'exited';
        return run?.status ?? null;
      }
      openRunOf(input);
      refuseIf((final ? OVER : ['running', 'waiting', 'idle']).includes(status) === false, 'STATE_NOT_ALLOWED');
      run!.status = status;
      if (final) run!.finishedAt = Date.now();
      session.contentSync = contentSync ?? session.contentSync;
      session.state = final ? 'exited' : 'running';
      return status;
    },
    machinesHostReportTerminal(input) {
      checkMachine(input);
      refuseIf(!input.sessionId || !input.startedAt, 'RECEIPT_REFUSED');
      if (!receipts.has(input.sessionId)) receipts.set(input.sessionId, input.startedAt);
      return true;
    },
  };

  const platform = {
    url: '',
    /** What the names of its functions begin with. */
    machines: 'machines',
    machine,
    threads,
    runs,
    sessions,
    events,
    /** When each terminal was opened, by session. */
    receipts,
    /** Every call that arrived, also those nobody answered. */
    calls: [] as PlatformCall[],
    /**
     * What happens to a call: the connection breaks before (`down`) or after (`lost`)
     * the platform did its work, nobody answers (`silent`), or it is refused with a code.
     */
    fault: (_call: PlatformCall): string | undefined => undefined,
    /** Places a new chat on the machine and names it. */
    addThread: () => {
      const id = randomUUID();
      threads.add(id);
      return id;
    },
    /** A chat its owner deletes takes its runs with it. */
    deleteThread: (threadId: string) => {
      threads.delete(threadId);
      runs.splice(0, Infinity, ...runs.filter((run) => run.threadId !== threadId));
    },
    /** What a reader finds in the log of a chat, in order. */
    entriesOf: (threadId: string): Entry[] =>
      events
        .filter(({ runId }) => runs.find(({ id }) => id === runId)?.threadId === threadId)
        .map(({ entry }) => entry),
    callsOf: (verb: string) => platform.calls.filter((call) => call.verb === `${platform.machines}Host${verb}`),
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };

  const server = http.createServer(async (req, res) => {
    const answer = (status: number, body: object) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    let body = '';
    for await (const chunk of req) body += chunk;
    const { query, variables } = JSON.parse(body) as { query: string; variables: { input: Input } };
    const verb = /{ (\w+)\(input/.exec(query)![1];
    const call = { verb, input: variables.input, body };
    platform.calls.push(call);

    const fault = platform.fault(call);
    if (fault === 'silent') return;
    if (fault === 'down') return void req.socket.destroy();
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) return answer(413, {});
    try {
      if (fault && fault !== 'lost') throw new Refusal(fault);
      const result = verbs[verb.replace(platform.machines, 'machines')](variables.input);
      if (fault === 'lost') return void req.socket.destroy();
      answer(200, { data: { [verb]: { result } } });
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      const { message } = err;
      const extensions = { code: message, class: message === 'INTERNAL_SERVER_ERROR' ? 'internal' : 'public' };
      answer(200, { data: { [verb]: null }, errors: [{ message, extensions }] });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  platform.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
  return platform;
}

export type RunLogPlatform = Awaited<ReturnType<typeof startRunLogPlatform>>;
