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

export const WEBHOOK_URL_REQUIREMENT = 'must use https (http is allowed only on loopback) without embedded credentials';

export function webhookUrl(value: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.username || url.password) return undefined;
  const loopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) return url;
  return undefined;
}

export function createWebhookAlertSink(config: RunnerAlertConfig, options: WebhookAlertOptions = {}) {
  const { fetch: request = fetch, logger } = options;
  const fail = (error: string, status?: number): WebhookAlertResult => {
    logger?.warn(`machine-runner: alert webhook delivery failed: ${error}`);
    return { ok: false, ...(status === undefined ? {} : { status }), error };
  };

  return async (alert: RunnerAlert): Promise<WebhookAlertResult> => {
    const url = webhookUrl(config.webhookUrl);
    if (!url) return fail(`webhook URL ${WEBHOOK_URL_REQUIREMENT}`);
    let signal: AbortSignal | undefined;
    try {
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
