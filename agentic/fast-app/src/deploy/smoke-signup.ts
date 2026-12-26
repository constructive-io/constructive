import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

import { findChromiumPath, launchChromium } from '../headless/chromium';
import { PAGE_TIMEOUT_MS } from '../headless/process';

export type SignupCheckResult =
  | { ran: false; ok: true; skippedReason: 'chromium-not-found' | 'signup-form-not-found' }
  | { ran: true; ok: boolean; url: string; error?: string };

const findForm = `
  const emailInput = Array.from(document.querySelectorAll('input[type=email], input[autocomplete=email]'))
    .find((input) => input.form && input.getClientRects().length && !input.disabled &&
      (/signup|sign-up/.test(location.pathname) || /sign up|sign-up|register|create (an )?account/i.test(input.form.innerText)));
  const form = emailInput?.form;
  const button = form?.querySelector('button[type=submit], button:not([type]), input[type=submit]');
`;

const pageError = `(() => {
  if (document.querySelector('[data-app-error]')) return 'Rendered an app error boundary';
  if (/could not reach the server/i.test(document.body?.innerText || '')) return 'Could not reach the server';
  return null;
})()`;

export async function smokeSignup(
  origin: string,
  options: { email?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal }
): Promise<SignupCheckResult> {
  const chromiumPath = findChromiumPath(options.env);
  if (!chromiumPath) return { ran: false, ok: true, skippedReason: 'chromium-not-found' };

  let url = origin;
  let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
  const timeout = AbortSignal.timeout(3 * PAGE_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const bounded = async <T>(work: Promise<T>) => {
    let onAbort: () => void;
    const stopped = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error(options.signal?.aborted ? 'Signup check aborted' : 'Signup check timed out'));
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([work, stopped]);
    } finally {
      signal.removeEventListener('abort', onAbort!);
    }
  };
  try {
    browser = await launchChromium({ chromiumPath, stateDir: tmpdir(), startTimeoutMs: PAGE_TIMEOUT_MS, untrustedPage: true });
    const { cdp } = browser;
    const { targetId } = await bounded(cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' }));
    const { sessionId } = await bounded(cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true }));
    const send = <T = Record<string, unknown>>(method: string, params?: Record<string, unknown>) =>
      bounded(cdp.send<T>(method, params, sessionId));
    const evaluate = async <T>(expression: string): Promise<T> => {
      const result = await send<{ result: { value?: T }; exceptionDetails?: unknown }>('Runtime.evaluate', {
        expression, returnByValue: true
      });
      if (result.exceptionDetails) throw new Error('Could not inspect the signup page');
      return result.result.value as T;
    };

    const requests = new Map<unknown, { endpoint: string; signup: boolean; inspectBody: boolean; status?: number }>();
    const responseChecks = new Set<Promise<void>>();
    let submitted = false;
    let completed = false;
    let networkError: string | undefined;
    cdp.onEvent(({ method, params, sessionId: source }) => {
      if (source !== sessionId) return;
      const { requestId, type } = params;
      if (method === 'Network.requestWillBeSent') {
        const request = params.request as { url: string; method: string };
        if (type === 'Fetch' || type === 'XHR' || (submitted && type === 'Document' && request.method === 'POST')) {
          const signup = requests.get(requestId)?.signup ?? (submitted && !/^(GET|HEAD|OPTIONS)$/.test(request.method));
          requests.set(requestId, { endpoint: request.url, signup, inspectBody: signup && (type === 'Fetch' || type === 'XHR') });
        }
      }
      const request = requests.get(requestId);
      if (!request) return;
      if (method === 'Network.loadingFailed') {
        requests.delete(requestId);
        if (!params.canceled || params.corsErrorStatus) {
          networkError ??= `${request.endpoint}: ${params.corsErrorStatus ? 'CORS failure' : String(params.errorText)}`;
        }
      } else if (method === 'Network.responseReceived') {
        const { status } = params.response as { status: number };
        request.status = status;
        if (status >= 400) networkError ??= `${request.endpoint}: HTTP ${status}`;
      } else if (method === 'Network.loadingFinished') {
        requests.delete(requestId);
        if (request.signup) completed = true;
        if (request.inspectBody && request.status === 200) {
          const check = send<{ body: string; base64Encoded?: boolean }>('Network.getResponseBody', { requestId })
            .then(({ body, base64Encoded }) => {
              const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
              let payload: { errors?: unknown } | null;
              try {
                payload = JSON.parse(text);
              } catch {
                return;
              }
              if (Array.isArray(payload?.errors) && payload.errors.length) {
                networkError ??= `${request.endpoint}: HTTP 200 with GraphQL errors`;
              }
            })
            .catch(() => { networkError ??= `${request.endpoint}: Could not inspect the signup response`; })
            .finally(() => { responseChecks.delete(check); });
          responseChecks.add(check);
        }
      }
    });
    await send('Page.enable');
    await send('Network.enable');
    for (const route of ['/signup', '/sign-up', '/']) {
      url = new URL(route, origin).href;
      requests.clear();
      networkError = undefined;
      const load = cdp.waitFor((event) => event.sessionId === sessionId && event.method === 'Page.loadEventFired');
      try {
        const navigation = await send<{ errorText?: string }>('Page.navigate', { url });
        if (navigation.errorText) throw new Error(navigation.errorText);
        await bounded(load.event);
      } finally {
        load.cancel();
      }
      const formDeadline = Date.now() + 1_500;
      let found = false;
      do {
        const error = networkError ?? await evaluate<string | null>(pageError);
        if (error) throw new Error(error);
        found = await evaluate<boolean>(`(() => {
          ${findForm}
          return location.origin === ${JSON.stringify(origin)} && !!button;
        })()`);
        if (found) break;
        await delay(100, undefined, { signal });
      } while (Date.now() < formDeadline);
      if (!found) continue;

      const email = options.email ?? `smoke-${Date.now()}@example.com`;
      const password = `Smoke-${randomUUID()}!1a`;
      requests.clear();
      submitted = true;
      const clicked = await evaluate<boolean>(`(() => {
        ${findForm}
        if (!button || location.origin !== ${JSON.stringify(origin)} || new URL(form.action).origin !== location.origin) return false;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const fill = (input, value) => {
          setValue.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        fill(emailInput, ${JSON.stringify(email)});
        for (const input of form.querySelectorAll('input[type=password]')) fill(input, ${JSON.stringify(password)});
        button.click();
        return true;
      })()`);
      if (!clicked) throw new Error('Could not submit the signup form on the deployed origin');
      const submitDeadline = Date.now() + 10_000;
      let settledAt: number | undefined;
      do {
        if (networkError) throw new Error(networkError);
        if (completed && requests.size === 0 && responseChecks.size === 0) {
          settledAt ??= Date.now();
          if (Date.now() - settledAt >= 1_000) {
            const error = networkError ?? await evaluate<string | null>(pageError);
            if (error) throw new Error(error);
            return { ran: true, ok: true, url };
          }
        } else {
          settledAt = undefined;
        }
        await delay(100, undefined, { signal });
      } while (Date.now() < submitDeadline);
      throw new Error('Signup did not complete a network request');
    }
    return { ran: false, ok: true, skippedReason: 'signup-form-not-found' };
  } catch (err) {
    return { ran: true, ok: false, url, error: err instanceof Error ? err.message : String(err) };
  } finally {
    await browser?.close();
  }
}
