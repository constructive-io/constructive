import { startRun } from '@agentic-kit/pi';
import type { AgentSession, PromptOptions } from '@earendil-works/pi-coding-agent';

export type EmbeddedCodingSessionOptions = Parameters<typeof startRun>[0];
export type EmbeddedCodingSession = Awaited<ReturnType<typeof startRun>>;

/** Starts Pi with the caller's session, resource loader and lanes, without stdio. */
export function createEmbeddedCodingSession(
  options: EmbeddedCodingSessionOptions
): Promise<EmbeddedCodingSession> {
  return startRun(options);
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
