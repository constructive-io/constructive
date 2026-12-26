import type { RunnerAlert } from './runner';

export interface RunnerAlertConfig {
  webhookUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface WebhookAlertOptions {
  fetch?: typeof fetch;
  logger?: { warn(message: string): void };
}

export type WebhookAlertResult =
  | { ok: true; status: number }
  | { ok: false; status?: number; error: string };

export function createWebhookAlertSink(config: RunnerAlertConfig, options: WebhookAlertOptions = {}) {
  const { fetch: request = fetch, logger } = options;
  const fail = (error: string, status?: number): WebhookAlertResult => {
    logger?.warn(`machine-runner: alert webhook delivery failed: ${error}`);
    return { ok: false, ...(status === undefined ? {} : { status }), error };
  };

  return async (alert: RunnerAlert): Promise<WebhookAlertResult> => {
    let signal: AbortSignal | undefined;
    try {
      const url = new URL(config.webhookUrl);
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
        return fail('webhook URL must use http or https without embedded credentials');
      }
      const headers = new Headers(config.headers);
      headers.set('Content-Type', 'application/json');
      signal = AbortSignal.timeout(config.timeoutMs ?? 10_000);
      const { machineId, state, since, layer, detail } = alert;
      const response = await request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ machineId, state, since, sinceIso: new Date(since).toISOString(), layer, detail }),
        signal,
        redirect: 'manual'
      });
      void response.body?.cancel().catch((): void => undefined);
      if (!response.ok) return fail(`HTTP ${response.status}`, response.status);
      return { ok: true, status: response.status };
    } catch {
      // Fetch errors can include config values; keep credentials out of logs.
      return fail(signal?.aborted ? 'request timed out' : 'request failed');
    }
  };
}
