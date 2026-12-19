import { startRun } from '@agentic-kit/pi';
import type { AgentSession, PromptOptions } from '@earendil-works/pi-coding-agent';

export type EmbeddedCodingSessionOptions = Parameters<typeof startRun>[0];
export type EmbeddedCodingSession = Awaited<ReturnType<typeof startRun>>;

/** Starts Pi with the caller's session, resource loader and lanes, without stdio. */
export async function createEmbeddedCodingSession(
  options: EmbeddedCodingSessionOptions
): Promise<EmbeddedCodingSession> {
  const embedded = await startRun(options);
  let closing: Promise<void> | undefined;
  async function close(): Promise<void> {
    try {
      await embedded.session.abort();
      await embedded.session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
    } finally {
      await embedded.close();
    }
  }
  return { ...embedded, close: () => closing ??= close() };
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
  try {
    await session.prompt(text, {
      ...options,
      preflightResult(result) {
        disposition = result;
        options?.preflightResult?.(result);
      }
    });
  } catch (error) {
    if (disposition !== 'started') return { status: 'refused', disposition, error };
    throw error;
  }
  return { status: 'accepted', disposition };
}
