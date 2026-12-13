import type { CdpEvent } from './cdp';
import { type Browser, launchChromium } from './chromium';
import { PAGE_TIMEOUT_MS, RENDER_SETUP_BUDGET_MS, STEP_TIMEOUT_MS } from './process';

export const AUTH_TOKEN_STORAGE_KEY = 'constructive-auth-token:admin';
export const REMEMBER_ME_STORAGE_KEY = 'constructive-remember-me:admin';

export type RenderAccount = { userId: string; token: string; expiresAt: number };

export type RenderFailure = { route: string; message: string };

export type RenderCheckResult = {
  failures: RenderFailure[];
  pages: number;
  opened?: string[];
  skipped?: string;
};

const QUIET_MS = 1_200;

const APP_ERROR_PROBE = `(() => {
  const shown = document.querySelector('[data-app-error]');
  if (!shown) return null;
  const text = (shown.innerText || shown.textContent || '').replace(/\\s+/g, ' ').trim();
  return { kind: shown.getAttribute('data-app-error') || 'other', text: text.slice(0, 240) };
})()`;

type Pending = { route: string; url: string };

function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const STOPPED = 'the check was stopped';

function untilStopped<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error(STOPPED));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

type Page = {
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>;
  onEvent(listener: (event: CdpEvent) => void): () => void;
  navigate(url: string, what: string): Promise<void>;
};

function offOrigin(url: unknown, origin: string): boolean {
  try {
    return new URL(String(url)).origin !== origin;
  } catch {
    return true;
  }
}

function bodyText(body: { body?: string; base64Encoded?: boolean }): string {
  if (!body.body) return '{}';
  return body.base64Encoded ? Buffer.from(body.body, 'base64').toString('utf8') : body.body;
}

async function openPage(browser: Browser, origin: string): Promise<Page> {
  const { cdp } = browser;
  const step = <T = Record<string, unknown>>(method: string, params: Record<string, unknown>) =>
    within(cdp.send<T>(method, params), STEP_TIMEOUT_MS, method);
  const { browserContextId } = await step<{ browserContextId: string }>('Target.createBrowserContext', {
    disposeOnDetach: true
  });
  const { targetId } = await step<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
    browserContextId
  });
  cdp.onEvent(({ method, params }) => {
    const info = params?.targetInfo as { type?: string; browserContextId?: string; targetId?: string } | undefined;
    if (method !== 'Target.targetCreated' || info?.type !== 'page') return;
    if (info.browserContextId !== browserContextId || info.targetId === targetId) return;
    cdp.send('Target.closeTarget', { targetId: info.targetId }).catch(() => {});
  });
  await step('Target.setDiscoverTargets', { discover: true });
  const { sessionId } = await step<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true
  });
  const send = <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) =>
    cdp.send<T>(method, params, sessionId);
  const onEvent = (listener: (event: CdpEvent) => void) =>
    cdp.onEvent((event) => {
      if (event.sessionId === sessionId) listener(event);
    });
  onEvent(({ method, params }) => {
    if (method !== 'Fetch.requestPaused') return;
    const req = params.request as { url?: string } | undefined;
    const answer = offOrigin(req?.url, origin)
      ? send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' })
      : send('Fetch.continueRequest', { requestId: params.requestId });
    answer.catch(() => {});
  });
  await within(send('Page.enable'), STEP_TIMEOUT_MS, 'Page.enable');
  await within(
    send('Fetch.enable', {
      patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Request' }]
    }),
    STEP_TIMEOUT_MS,
    'Fetch.enable'
  );
  const navigate = async (url: string, what: string) => {
    const load = cdp.waitFor(
      (event) => event.sessionId === sessionId && event.method === 'Page.loadEventFired'
    );
    try {
      await within(
        (async () => {
          const result = await send<{ errorText?: string }>('Page.navigate', { url });
          if (result.errorText) throw new Error(result.errorText);
          await load.event;
        })(),
        PAGE_TIMEOUT_MS,
        what
      );
    } finally {
      load.cancel();
    }
  };
  return { send, onEvent, navigate };
}

export async function checkRendering(
  open: () => Promise<Browser>,
  devUrl: string,
  routes: readonly string[],
  account?: RenderAccount | null,
  signal?: AbortSignal,
  options: { setupMs?: number } = {}
): Promise<RenderCheckResult> {
  if (!routes.length) return { failures: [], pages: 0 };
  const origin = new URL(devUrl).origin;
  const failures: RenderFailure[] = [];
  const graphql = new Map<string, Pending>();
  const statuses = new Map<string, number>();
  const bodies = new Set<Promise<void>>();
  let route = '/';
  let lastActivity = Date.now();
  let pages = 0;
  const opened: string[] = [];
  let browser: Browser | null = null;
  let gaveUp = false;

  const setUp = async (): Promise<Page> => {
    const started = await open();
    if (gaveUp) {
      await started.close();
      throw new Error('the set-up was given up');
    }
    browser = started;
    const page = await openPage(started, origin);
    await page.navigate(new URL('/sign-in', devUrl).toString(), 'sign-in');
    page.onEvent(({ method, params }) => {
      const req = params.request as { url?: string } | undefined;
      const reqId = String(params.requestId ?? '');
      if (method === 'Network.requestWillBeSent' && /\/graphql\b/.test(req?.url ?? '')) {
        graphql.set(reqId, { route, url: req?.url ?? '' });
        lastActivity = Date.now();
      } else if (
        (method === 'Network.responseReceived' || method === 'Network.responseReceivedExtraInfo') &&
        graphql.has(reqId)
      ) {
        const resp = params.response as { status?: number } | undefined;
        const status = resp?.status ?? (params.statusCode as number | undefined);
        if (typeof status === 'number') statuses.set(reqId, status);
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        const request = graphql.get(reqId);
        if (!request) return;
        graphql.delete(reqId);
        const status = statuses.get(reqId);
        statuses.delete(reqId);
        lastActivity = Date.now();
        if (method === 'Network.loadingFailed') {
          if (!params.canceled) {
            const errorText = String(params.errorText ?? 'request failed');
            failures.push({
              route: request.route,
              message: `GraphQL request failed (${status ?? errorText}): ${request.url}`
            });
          }
          return;
        }
        const read = page
          .send<{ body?: string; base64Encoded?: boolean }>('Network.getResponseBody', {
            requestId: reqId
          })
          .then((body) => {
            const parsed = JSON.parse(bodyText(body)) as { errors?: Array<{ message?: string }> };
            if (parsed.errors?.length) {
              failures.push({
                route: request.route,
                message: `GraphQL error: ${parsed.errors[0].message}`
              });
            }
          })
          .catch(() => {});
        bodies.add(read);
        void read.finally(() => bodies.delete(read));
      } else if (method === 'Runtime.exceptionThrown') {
        const detail = params.exceptionDetails as
          | { exception?: { description?: string }; text?: string }
          | undefined;
        const text = detail?.exception?.description ?? detail?.text ?? 'uncaught exception';
        failures.push({ route, message: `uncaught exception: ${String(text).split('\n')[0]}` });
      }
    });
    await within(page.send('Network.enable'), STEP_TIMEOUT_MS, 'Network.enable');
    await within(page.send('Runtime.enable'), STEP_TIMEOUT_MS, 'Runtime.enable');
    if (account) {
      const stored = JSON.stringify({
        id: account.userId,
        userId: account.userId,
        accessToken: account.token,
        accessTokenExpiresAt: new Date(account.expiresAt).toISOString()
      });
      const set = await within(
        page.send<{ exceptionDetails?: { text?: string } }>('Runtime.evaluate', {
          expression: `localStorage.setItem(${JSON.stringify(AUTH_TOKEN_STORAGE_KEY)}, ${JSON.stringify(stored)});
            localStorage.setItem(${JSON.stringify(REMEMBER_ME_STORAGE_KEY)}, 'true'); true`,
          returnByValue: true
        }),
        STEP_TIMEOUT_MS,
        'storing the session'
      );
      if (set.exceptionDetails) {
        throw new Error(`storing the session failed: ${set.exceptionDetails.text ?? 'exception'}`);
      }
    }
    return page;
  };

  let page: Page;
  try {
    page = await within(
      untilStopped(setUp(), signal),
      options.setupMs ?? RENDER_SETUP_BUDGET_MS,
      'setting up the page'
    );
  } catch (err) {
    gaveUp = true;
    const reason = signal?.aborted ? STOPPED : (err as Error).message;
    await browser?.close();
    return { failures: [], pages: 0, skipped: reason };
  }

  try {
    for (const next of routes) {
      if (signal?.aborted) break;
      route = next;
      pages += 1;
      opened.push(next);
      lastActivity = Date.now();
      const started = Date.now();
      try {
        await page.navigate(new URL(next, devUrl).toString(), 'the page');
      } catch (err) {
        failures.push({ route: next, message: `did not load: ${(err as Error).message}` });
        continue;
      }
      while (Date.now() - started < PAGE_TIMEOUT_MS) {
        await sleep(200);
        const openReq = [...graphql.values()].some((p) => p.route === next);
        if (!openReq && Date.now() - lastActivity > QUIET_MS) break;
      }
      const shown = await within(
        page.send<{ result?: { value?: { kind: string; text: string } | null } }>(
          'Runtime.evaluate',
          { expression: APP_ERROR_PROBE, returnByValue: true }
        ),
        STEP_TIMEOUT_MS,
        'reading the page'
      )
        .then((answer) => answer.result?.value ?? null)
        .catch((): null => null);
      if (shown) {
        failures.push({
          route: next,
          message: `the page shows the app's error screen (${shown.kind}): ${shown.text}`
        });
      }
    }
    await within(Promise.allSettled([...bodies]), STEP_TIMEOUT_MS, 'the answers').catch(() => {});
  } finally {
    await browser.close();
  }

  const seen = new Set<string>();
  const unique = failures.filter((f) => {
    const key = `${f.route}\n${f.message}`;
    return !seen.has(key) && seen.add(key);
  });
  if (signal?.aborted) return { failures: unique, pages, opened, skipped: STOPPED };
  return { failures: unique, pages, opened };
}

export function createChromiumRenderCheck(options: { chromiumPath: string; stateDir: string }) {
  const live = new Set<Browser>();
  const open = async (): Promise<Browser> => {
    const browser = await launchChromium({ ...options, startTimeoutMs: PAGE_TIMEOUT_MS });
    live.add(browser);
    return {
      cdp: browser.cdp,
      pid: browser.pid,
      close: async () => {
        live.delete(browser);
        await browser.close();
      }
    };
  };
  return {
    check: (
      devUrl: string,
      routes: readonly string[],
      account?: RenderAccount | null,
      signal?: AbortSignal
    ) => checkRendering(open, devUrl, routes, account, signal),
    dispose: async () => {
      await Promise.all([...live].map((b) => b.close()));
      live.clear();
    }
  };
}
