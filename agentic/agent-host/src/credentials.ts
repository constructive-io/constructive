// How the host reaches the platform: with the same machine-local account
// credential the `constructive` CLI and the Desktop use — appstash's
// `constructive` store, `agent` target (the run log is the agent module's
// GraphQL surface, `agent_run`/`agent_event`). appstash resolves the active
// context's credential, then the `CONSTRUCTIVE_*` environment, and throws an
// actionable error when neither is configured; nothing here reads a token
// file of its own. The model key is not the platform's concern: pi keeps it in
// its own auth storage under its agent directory.
//
// The credential value is held in the returned headers and never logged.

import type { ClientConfig } from 'appstash';
import { createConfigStore } from 'appstash';

export const PLATFORM_TARGET = 'agent';

export interface PlatformCredential {
  endpoint: string;
  /** Headers to send with every request; built per call so nothing is captured. */
  headers: () => Record<string, string>;
}

export function platformCredential(contextName?: string): PlatformCredential {
  const store = createConfigStore('constructive');
  let config: ClientConfig;
  try {
    config = store.getClientConfig(PLATFORM_TARGET, contextName);
  } catch (err) {
    throw new Error(
      `agent-host: no platform credential for the '${PLATFORM_TARGET}' target` +
        `${contextName ? ` in context '${contextName}'` : ''}: ${(err as Error).message}`,
      { cause: err }
    );
  }
  if (!config.endpoint) {
    throw new Error(`agent-host: the '${PLATFORM_TARGET}' target has no endpoint configured`);
  }
  return {
    endpoint: config.endpoint,
    headers: () => ({ ...config.headers })
  };
}
