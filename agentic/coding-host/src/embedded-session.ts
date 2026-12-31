import { addAbortListener } from 'node:events';

import { startRun } from '@agentic-kit/pi';
import type { AgentSession, PromptOptions } from '@earendil-works/pi-coding-agent';

export type EmbeddedCodingSessionOptions = Parameters<typeof startRun>[0];
export type EmbeddedCodingSession = Awaited<ReturnType<typeof startRun>>;

type ApprovalChannel = NonNullable<NonNullable<EmbeddedCodingSessionOptions['permissions']>['approvals']>;
type ApprovalOutcome = Awaited<ReturnType<ApprovalChannel['request']>>;

function stopApprovalsOnClose(channel: ApprovalChannel, signal: AbortSignal): ApprovalChannel {
  const stopped: ApprovalOutcome = { decision: 'deny', reason: 'The embedded session is closing.' };
  return {
    async request(request) {
      if (signal.aborted) return stopped;
      let listener!: ReturnType<typeof addAbortListener>;
      const canceled = new Promise<ApprovalOutcome>((resolve) => {
        listener = addAbortListener(signal, () => resolve(stopped));
      });
      try {
        return await Promise.race([channel.request(request), canceled]);
      } finally {
        listener[Symbol.dispose]();
      }
    }
  };
}

/** Starts Pi with the caller's session, resource loader and lanes, without stdio. */
export async function createEmbeddedCodingSession(
  options: EmbeddedCodingSessionOptions
): Promise<EmbeddedCodingSession> {
  const { permissions, gate } = options;
  const approvals = new AbortController();
  const embedded = await startRun({
    ...options,
    ...(permissions?.approvals && {
      permissions: { ...permissions, approvals: stopApprovalsOnClose(permissions.approvals, approvals.signal) }
    }),
    ...(gate?.approvals && {
      gate: { ...gate, approvals: stopApprovalsOnClose(gate.approvals, approvals.signal) }
    })
  });
  let closing: Promise<void> | undefined;
  async function close(): Promise<void> {
    try {
      // Mark the turn as aborted before allowing its blocked tool calls to settle.
      const aborting = embedded.session.abort();
      approvals.abort();
      await aborting;
      // Pi reports extension errors without rethrowing them. Drain the usage
      // reporter first so its shutdown hook cannot consume a delivery error.
      try {
        await embedded.run.lanes.usageReport?.flush();
      } finally {
        await embedded.session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
      }
    } finally {
      await embedded.close();
    }
  }
  return { ...embedded, close: () => closing ??= Promise.resolve().then(close) };
}

type PromptDisposition = Parameters<NonNullable<PromptOptions['preflightResult']>>[0];

export type EmbeddedPromptResult =
  | { status: 'accepted'; disposition: PromptDisposition | undefined }
  | { status: 'refused'; disposition: Exclude<PromptDisposition, 'started'> | undefined; error: unknown };

/** Preserves Pi's preflight callback and separates a refused prompt from a failed run. */
export async function promptEmbeddedSession(
  session: Pick<AgentSession, 'prompt'>,
  text: string,
  options?: PromptOptions
): Promise<EmbeddedPromptResult> {
  let disposition: PromptDisposition | undefined;
  let startedCallbackFailure: { error: unknown } | undefined;
  try {
    await session.prompt(text, {
      ...options,
      preflightResult(result) {
        disposition = result;
        if (result !== 'started') {
          options?.preflightResult?.(result);
          return;
        }
        try {
          options?.preflightResult?.(result);
        } catch (error) {
          // Pi calls this before installing its run cleanup.
          startedCallbackFailure = { error };
        }
      }
    });
  } catch (error) {
    if (disposition !== 'started') return { status: 'refused', disposition, error };
    throw error;
  }
  if (startedCallbackFailure) throw startedCallbackFailure.error;
  return { status: 'accepted', disposition };
}
