import { withRequestSignal } from '@agentic-kit/db-tools';
import { auth } from '@constructive-io/sdk';
import { ConfigStore } from 'appstash';
import { spawn } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import * as http from 'http';
import type { AddressInfo } from 'net';

import { appAuthEndpoint, type AppSession, loadAppDeviceToken, saveAppDeviceToken, saveAppSession } from './app-session';
import { endSignIn, type PasswordSignIn, type SignInResult, signInWithOperation } from './auth';
import { SignInError, type SignInErrorKind, signInFailure, trackedFetch } from './auth-error';
import { type BackendConfig, backendConflict, contextNameFor, type Endpoint, hostedPagesOrigin } from './backend-store';
import { afterStop, OperationStoppedError } from './operation';

const LOOPBACK_HOST = '127.0.0.1';
const LOOPBACK_PATH = '/auth/callback';
const DEFAULT_BROWSER_TIMEOUT_MS = 5 * 60_000;

const DONE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Return to your terminal</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f7f9;color:#1b1f24}main{max-width:28rem;padding:2rem;text-align:center}p{color:#5c6470}</style>
</head><body><main><h1>Return to your terminal</h1><p>Check your terminal to confirm sign-in completed. You can close this tab.</p></main></body></html>`;

/** A PKCE verifier and its S256 challenge (RFC 7636). */
export interface PkcePair {
  verifier: string;
  challenge: string;
}

/** An identity provider enabled on the auth plane (for example Google). */
export interface SignInProvider {
  slug: string;
  kind: string;
  displayName: string;
}

/** What sign-in methods the auth plane enables for a realm. */
export interface SignInOptions {
  password: boolean;
  identity: boolean;
  providers: SignInProvider[];
  nativeSignUpHandoff: boolean;
}

/** A 43-character PKCE verifier (32 random bytes) and its S256 challenge. */
export function createPkcePair(): PkcePair {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/** The hosted browser SSO start URL for a provider with native PKCE loopback handoff. */
export function providerStartUrl(
  siteOrigin: string,
  input: { provider: string; redirectUri: string; challenge: string }
): string {
  const url = new URL('/auth/start', siteOrigin);
  url.searchParams.set('provider', input.provider);
  url.searchParams.set('native_redirect_uri', input.redirectUri);
  url.searchParams.set('code_challenge', input.challenge);
  return url.toString();
}

type SignInOptionsRecord = {
  allowPasswordSignIn?: boolean | null;
  allowIdentitySignIn?: boolean | null;
  identityProviders?: unknown;
  nativeSignUpHandoff?: boolean | null;
};

const SIGN_IN_OPTIONS_BASE_FIELDS = ['allowPasswordSignIn', 'allowIdentitySignIn', 'identityProviders'];

function signInOptionsQuery(withHandoff: boolean): string {
  const fields = withHandoff ? [...SIGN_IN_OPTIONS_BASE_FIELDS, 'nativeSignUpHandoff'] : SIGN_IN_OPTIONS_BASE_FIELDS;
  return `query SignInOptions { signInOptions { ${fields.join(' ')} } }`;
}

function browserSignInError(kind: SignInErrorKind, message: string, code?: string): SignInError {
  return new SignInError(kind, message, code, { flow: 'browser' });
}

function asBrowserSignInError(err: SignInError): SignInError {
  return err.flow === 'browser' ? err : new SignInError(err.kind, err.message, err.code, { flow: 'browser' });
}

function browserSignInFailure(err: unknown, endpoint: string, status: number | undefined, what: string): SignInError {
  return asBrowserSignInError(signInFailure(err, endpoint, status, what));
}

function stoppedBrowserSignIn(what: 'browser sign-in' | 'app owner sign-in'): OperationStoppedError {
  return new OperationStoppedError(`The ${what} was cancelled before it finished, so nothing was stored.`);
}

function runWithSignal<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  return signal ? withRequestSignal(signal, work) : work();
}

/** Strips ANSI CSI/OSC escape sequences and C0/C1 control characters from untrusted text. */
function sanitizeVisibleText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x1b) {
      const next = raw.charCodeAt(i + 1);
      if (next === 0x5b) {
        i += 2;
        while (i < raw.length && (raw.charCodeAt(i) < 0x40 || raw.charCodeAt(i) > 0x7e)) i += 1;
        continue;
      }
      if (next === 0x5d) {
        i += 2;
        while (i < raw.length) {
          const ch = raw.charCodeAt(i);
          if (ch === 0x07) break;
          if (ch === 0x1b && raw.charCodeAt(i + 1) === 0x5c) {
            i += 1;
            break;
          }
          i += 1;
        }
        continue;
      }
      continue;
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += ' ';
      continue;
    }
    out += raw[i];
  }
  const collapsed = out.replace(/\s+/g, ' ').trim();
  return collapsed.length > 120 ? `${collapsed.slice(0, 120)}…` : collapsed;
}

function parseSignInOptions(record: SignInOptionsRecord): SignInOptions {
  const providers = Array.isArray(record.identityProviders)
    ? record.identityProviders.flatMap((entry): SignInProvider[] => {
      if (!entry || typeof entry !== 'object') return [];
      const { slug: rawSlug, kind, display_name: rawDisplayName } = entry as Record<string, unknown>;
      if (typeof rawSlug !== 'string') return [];
      const slug = rawSlug.trim();
      if (!slug) return [];
      const displayName = typeof rawDisplayName === 'string' ? sanitizeVisibleText(rawDisplayName) : '';
      return [{ slug, kind: typeof kind === 'string' ? kind.trim() : '', displayName: displayName || slug }];
    })
    : [];
  return {
    password: record.allowPasswordSignIn === true,
    identity: record.allowIdentitySignIn === true,
    providers: record.allowIdentitySignIn === true ? providers : [],
    nativeSignUpHandoff: record.nativeSignUpHandoff === true
  };
}

class UnknownGraphQLFieldError extends Error {
  constructor(
    readonly field: 'signInOptions' | 'nativeSignUpHandoff',
    message: string
  ) {
    super(message);
    this.name = 'UnknownGraphQLFieldError';
  }
}

function isUnknownField(err: unknown, field: string): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (message.includes(`"${field}"`) || message.includes(`'${field}'`)) && /Cannot query field|Unknown field|not defined/i.test(message);
}

async function querySignInOptions(authEndpoint: Endpoint, withHandoff: boolean): Promise<SignInOptions> {
  const httpClient = trackedFetch(authEndpoint);
  let response: Response;
  let body: unknown;
  try {
    response = await httpClient.fetch(authEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: signInOptionsQuery(withHandoff) })
    });
    const text = await response.text();
    body = text ? (JSON.parse(text) as unknown) : null;
  } catch (err) {
    throw browserSignInFailure(err, authEndpoint, httpClient.status(), 'sign-in options check');
  }

  const parsed = body && typeof body === 'object' && !Array.isArray(body)
    ? (body as { data?: { signInOptions?: SignInOptionsRecord | null }; errors?: unknown[] })
    : null;

  if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const messages = parsed.errors
      .map((entry) => (entry && typeof entry === 'object' && typeof (entry as { message?: unknown }).message === 'string' ? (entry as { message: string }).message : ''))
      .filter(Boolean);
    for (const message of messages) {
      if (isUnknownField(message, 'signInOptions')) {
        throw new UnknownGraphQLFieldError('signInOptions', message);
      }
    }
    if (withHandoff) {
      for (const message of messages) {
        if (isUnknownField(message, 'nativeSignUpHandoff')) {
          throw new UnknownGraphQLFieldError('nativeSignUpHandoff', message);
        }
      }
    }
    throw browserSignInFailure({ errors: parsed.errors }, authEndpoint, httpClient.status(), 'sign-in options check');
  }

  if (!response.ok) {
    throw browserSignInFailure(new Error(`HTTP ${response.status}`), authEndpoint, response.status, 'sign-in options check');
  }

  if (!parsed || !parsed.data || typeof parsed.data !== 'object' || !('signInOptions' in parsed.data)) {
    throw browserSignInError('server-error', `The server at ${authEndpoint} returned no sign-in options.`);
  }

  return parsed.data.signInOptions ? parseSignInOptions(parsed.data.signInOptions) : parseSignInOptions({});
}

/**
 * Reads the auth plane's enabled sign-in providers and native handoff flag.
 * Returns null if the server predates `signInOptions`.
 */
export async function fetchSignInOptions(authEndpoint: Endpoint): Promise<SignInOptions | null> {
  try {
    return await querySignInOptions(authEndpoint, true);
  } catch (err) {
    if (err instanceof UnknownGraphQLFieldError && err.field === 'nativeSignUpHandoff') {
      try {
        return await querySignInOptions(authEndpoint, false);
      } catch (legacyErr) {
        if (legacyErr instanceof UnknownGraphQLFieldError && legacyErr.field === 'signInOptions') return null;
        throw legacyErr;
      }
    }
    if (err instanceof UnknownGraphQLFieldError && err.field === 'signInOptions') return null;
    throw err;
  }
}

/** Exchanges the one-time handoff code and PKCE verifier for a temporary bearer or refresh token. */
export async function exchangeNativeHandoff(
  authEndpoint: Endpoint,
  input: { code: string; verifier: string; credentialKind?: 'refresh_token' }
): Promise<{ userId: string; accessToken: string; accessTokenExpiresAt?: string }> {
  const httpClient = trackedFetch(authEndpoint);
  const client = auth.createClient({ endpoint: authEndpoint, fetch: httpClient.fetch });
  let record: { userId?: string | null; accessToken?: string | null; accessTokenExpiresAt?: string | null } | null | undefined;
  try {
    const data = (await client.mutation
      .exchangeNativeHandoff(
        {
          input: {
            code: input.code,
            codeVerifier: input.verifier,
            ...(input.credentialKind ? { credentialKind: input.credentialKind } : {})
          }
        },
        { select: { result: { select: { userId: true, accessToken: true, accessTokenExpiresAt: true } } } }
      )
      .unwrap()) as { exchangeNativeHandoff?: { result?: typeof record } } | undefined;
    record = data?.exchangeNativeHandoff?.result;
  } catch (err) {
    throw browserSignInFailure(err, authEndpoint, httpClient.status(), 'browser sign-in exchange');
  }
  if (!record?.userId || !record.accessToken) {
    throw browserSignInError(
      'invalid-credentials',
      `The server at ${authEndpoint} did not accept the browser sign-in code. The code expires quickly and works once; retry the browser sign-in.`
    );
  }
  return {
    userId: record.userId,
    accessToken: record.accessToken,
    ...(record.accessTokenExpiresAt ? { accessTokenExpiresAt: record.accessTokenExpiresAt } : {})
  };
}

function sanitizeEmail(raw: string): string {
  const cleaned = sanitizeVisibleText(raw);
  if (!cleaned || cleaned.length > 254 || /\s/.test(cleaned) || !cleaned.includes('@')) return '';
  return cleaned;
}

/** Best-effort lookup of the signed-in account's primary email after browser SSO. */
async function primaryEmailOf(authEndpoint: Endpoint, bearer: string): Promise<string> {
  try {
    const client = auth.createClient({
      endpoint: authEndpoint,
      headers: { Authorization: `Bearer ${bearer}` },
      fetch: trackedFetch(authEndpoint).fetch
    });
    const data = (await client.email.findMany({ select: { email: true, isPrimary: true }, first: 20 }).unwrap()) as
      | { emails?: { nodes?: Array<{ email?: unknown; isPrimary?: boolean | null }> } }
      | undefined;
    const nodes = (data?.emails?.nodes ?? [])
      .map((node) => ({
        email: typeof node.email === 'string' ? sanitizeEmail(node.email) : '',
        isPrimary: node.isPrimary
      }))
      .filter((node) => node.email.length > 0);
    return (nodes.find((node) => node.isPrimary) ?? nodes[0])?.email ?? '';
  } catch {
    return '';
  }
}

export interface BrowserLaunchSpec {
  bin: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

/**
 * Builds the platform-native command to open `url` in the system browser without letting a shell split query
 * parameters like `&native_redirect_uri=...&code_challenge=...` (Windows `cmd /c start` splits unescaped `&`).
 */
export function browserLaunchSpec(
  url: string,
  platform: NodeJS.Platform = process.platform,
  baseEnv: NodeJS.ProcessEnv = process.env
): BrowserLaunchSpec {
  if (platform === 'darwin') return { bin: 'open', args: [url] };
  if (platform === 'win32') {
    return {
      bin: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:CONSTRUCTIVE_AUTH_URL'],
      env: { ...baseEnv, CONSTRUCTIVE_AUTH_URL: url }
    };
  }
  return { bin: 'xdg-open', args: [url] };
}

function spawnDetached(spec: BrowserLaunchSpec): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(spec.bin, spec.args, {
        stdio: 'ignore',
        detached: true,
        ...(spec.env ? { env: spec.env } : {})
      });
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      child.once('error', () => done(false));
      child.once('spawn', () => {
        child.unref();
        done(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Fallback Windows browser launch spec via `cmd /c start "" <url>` when `powershell.exe` is absent.
 * Escapes `cmd` metacharacters (`&`, `|`, `<`, `>`, `^`) with `^` without doubling `%` (`%%` is only a batch-file
 * escape; under interactive `cmd /c` it emits literal `%%` and breaks percent-encoded sequences like `%3A%2F%2F`).
 */
export function windowsCmdFallbackSpec(url: string): BrowserLaunchSpec {
  const escaped = url.replace(/[&|<>^]/g, '^$&');
  return { bin: 'cmd', args: ['/c', 'start', '', escaped] };
}

/** Opens a URL in the user's default system browser without blocking the CLI process. */
export async function openSystemBrowser(url: string): Promise<boolean> {
  const launched = await spawnDetached(browserLaunchSpec(url));
  if (launched || process.platform !== 'win32') return launched;
  return spawnDetached(windowsCmdFallbackSpec(url));
}

type HandoffCallback = { code: string } | { error: string };

interface LoopbackListener {
  redirectUri: string;
  wait: (timeoutMs: number, signal?: AbortSignal) => Promise<HandoffCallback>;
  close: () => void;
}

const LOOPBACK_SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  connection: 'close'
} as const;

async function startLoopbackListener(): Promise<LoopbackListener> {
  let resolveCallback: ((result: HandoffCallback) => void) | undefined;
  let pending: HandoffCallback | undefined;
  let accepted = false;
  let loopbackBase = `http://${LOOPBACK_HOST}`;
  let expectedHost = LOOPBACK_HOST;

  const server = http.createServer((req, res) => {
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
    if (hostHeader !== expectedHost) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Bad Request');
      return;
    }
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/') || rawUrl.startsWith('//') || rawUrl.startsWith('/\\')) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Bad Request');
      return;
    }
    let url: URL;
    try {
      url = new URL(rawUrl, loopbackBase);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Bad Request');
      return;
    }
    if (url.origin !== loopbackBase) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Bad Request');
      return;
    }
    const code = url.searchParams.get('code')?.trim() || '';
    const error = url.searchParams.get('error')?.trim() || '';
    if (req.method !== 'GET' || url.pathname !== LOOPBACK_PATH || (!code && !error)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Not Found');
      return;
    }
    if (accepted) {
      res.writeHead(409, { 'content-type': 'text/plain; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
      res.end('Browser sign-in callback already received.');
      return;
    }
    accepted = true;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...LOOPBACK_SECURITY_HEADERS });
    res.end(DONE_PAGE);
    const result: HandoffCallback = code ? { code } : { error };
    if (resolveCallback) {
      const deliver = resolveCallback;
      resolveCallback = undefined;
      deliver(result);
    } else {
      pending = result;
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });

  const port = (server.address() as AddressInfo).port;
  expectedHost = `${LOOPBACK_HOST}:${port}`;
  loopbackBase = `http://${expectedHost}`;
  const redirectUri = `${loopbackBase}${LOOPBACK_PATH}`;

  const close = () => {
    server.closeAllConnections?.();
    server.close();
  };

  const wait = (timeoutMs: number, signal?: AbortSignal): Promise<HandoffCallback> => {
    if (signal?.aborted) {
      pending = undefined;
      return Promise.reject(stoppedBrowserSignIn('browser sign-in'));
    }
    if (pending) {
      const result = pending;
      pending = undefined;
      return Promise.resolve(result);
    }
    return new Promise<HandoffCallback>((resolve, reject) => {
      const onAbort = () => {
        cleanup();
        reject(stoppedBrowserSignIn('browser sign-in'));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(
          browserSignInError(
            'refused',
            `Browser sign-in timed out after ${Math.round(timeoutMs / 1000)} seconds before the browser returned a code. Retry and click the "Open" button on the confirmation page.`
          )
        );
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolveCallback = undefined;
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      resolveCallback = (result) => {
        cleanup();
        resolve(result);
      };
    });
  };

  return { redirectUri, wait, close };
}

export interface BrowserSignInOptions {
  store: ConfigStore;
  backend: BackendConfig;
  /** The context to file the session under. Default: `contextNameFor(backend)`. */
  context?: string;
  /** Identity provider slug (for example `google`). Default: the provider enabled by the backend. */
  provider?: string;
  /** Override the hosted pages origin (defaults to `hostedPagesOrigin(backend)`). */
  siteOrigin?: string;
  /** Timeout while waiting for the browser callback in milliseconds (default: 5 minutes). */
  timeoutMs?: number;
  /** Cancels the wait and closes the loopback listener when aborted. */
  signal?: AbortSignal;
  /** Called with the sign-in URL and provider right before opening the browser. */
  onUrl?: (info: { url: string; provider: string; displayName: string; opened?: boolean }) => void;
  /** Browser launcher override (defaults to the OS default browser opener). */
  openBrowser?: (url: string) => Promise<boolean>;
}

/**
 * Resolves which provider slug to start browser SSO with, verifying that the realm supports native handoff and the
 * chosen provider is enabled.
 */
async function resolveProvider(
  authEndpoint: Endpoint,
  requested?: string
): Promise<{ slug: string; displayName: string }> {
  if (requested !== undefined && !requested.trim()) {
    throw browserSignInError(
      'invalid-input',
      'The browser sign-in provider cannot be empty. Pass a provider slug such as --provider google, or omit --provider to use the default.'
    );
  }
  const options = await fetchSignInOptions(authEndpoint);
  if (!options) {
    const slug = requested?.trim() || 'google';
    return { slug, displayName: slug === 'google' ? 'Google' : slug };
  }
  if (!options.identity || options.providers.length === 0) {
    throw browserSignInError(
      'refused',
      `The backend at ${authEndpoint} has no browser identity provider enabled. Sign in with --email and password instead.`
    );
  }
  if (!options.nativeSignUpHandoff) {
    throw browserSignInError(
      'refused',
      `The backend at ${authEndpoint} does not enable native browser sign-in handoff. Sign in with --email and password instead.`
    );
  }
  if (requested !== undefined) {
    const wanted = requested.trim().toLowerCase();
    const matched = options.providers.find((p) => p.slug.toLowerCase() === wanted);
    if (!matched) {
      const slugs = options.providers.map((p) => p.slug).join(', ');
      throw browserSignInError(
        'invalid-input',
        `Unknown browser sign-in provider "${requested.trim()}". Enabled providers on this backend: ${slugs}.`
      );
    }
    return { slug: matched.slug, displayName: matched.displayName };
  }
  if (options.providers.length === 1) {
    return { slug: options.providers[0].slug, displayName: options.providers[0].displayName };
  }
  const slugs = options.providers.map((p) => p.slug).join(', ');
  throw browserSignInError(
    'invalid-input',
    `Multiple browser sign-in providers are enabled (${slugs}). Pass --provider <slug> to choose one.`
  );
}

async function runBrowserHandoff(
  authEndpoint: Endpoint,
  origin: string,
  chosen: { slug: string; displayName: string },
  options: {
    timeoutMs: number;
    signal?: AbortSignal;
    onUrl?: BrowserSignInOptions['onUrl'];
    openBrowser: (url: string) => Promise<boolean>;
  }
): Promise<PasswordSignIn> {
  const { verifier, challenge } = createPkcePair();
  const listener = await startLoopbackListener();
  try {
    const startUrl = providerStartUrl(origin, {
      provider: chosen.slug,
      redirectUri: listener.redirectUri,
      challenge
    });
    const opened = await options.openBrowser(startUrl).catch(() => false);
    options.onUrl?.({ url: startUrl, provider: chosen.slug, displayName: chosen.displayName, opened });
    const callback = await listener.wait(options.timeoutMs, options.signal);
    if ('error' in callback) {
      const detail = sanitizeVisibleText(callback.error);
      throw browserSignInError(
        'refused',
        detail ? `Browser sign-in was refused by the server (${detail}).` : 'Browser sign-in was refused by the server.'
      );
    }
    const exchanged = await exchangeNativeHandoff(authEndpoint, {
      code: callback.code,
      verifier
    });
    const email = options.signal?.aborted ? '' : await primaryEmailOf(authEndpoint, exchanged.accessToken);
    return {
      userId: exchanged.userId,
      email,
      accessToken: exchanged.accessToken,
      ...(exchanged.accessTokenExpiresAt ? { accessTokenExpiresAt: exchanged.accessTokenExpiresAt } : {})
    };
  } finally {
    listener.close();
  }
}

/**
 * Signs in to `backend` through the user's system browser (RFC 8252 loopback + PKCE), exchanges the one-time handoff
 * code for a fresh session, mints a 30-day API key, stores the backend context and session atomically, revokes any
 * replaced key, and ends the temporary handoff session.
 */
export async function browserSignIn({
  store,
  backend,
  context = contextNameFor(backend),
  provider,
  siteOrigin,
  timeoutMs = DEFAULT_BROWSER_TIMEOUT_MS,
  signal,
  onUrl,
  openBrowser = openSystemBrowser
}: BrowserSignInOptions): Promise<SignInResult> {
  const conflict = backendConflict(store, backend, context, { replacing: true });
  if (conflict) throw conflict;
  const origin = siteOrigin ?? hostedPagesOrigin(backend);
  if (!origin) {
    throw browserSignInError(
      'refused',
      `Browser sign-in requires a backend on a standard host grid (api.<domain> -> app.<domain>), which ${backend.apiEndpoint} does not use. Sign in with --email and password instead.`
    );
  }
  if (signal?.aborted) throw stoppedBrowserSignIn('browser sign-in');
  let chosen: { slug: string; displayName: string };
  try {
    chosen = await runWithSignal(signal, () => resolveProvider(backend.authEndpoint, provider));
  } catch (err) {
    if (signal?.aborted) throw stoppedBrowserSignIn('browser sign-in');
    throw err;
  }

  try {
    return await signInWithOperation({
      store,
      backend,
      context,
      signal,
      authenticate: () =>
        runWithSignal(signal, () =>
          runBrowserHandoff(backend.authEndpoint, origin, chosen, {
            timeoutMs,
            signal,
            onUrl,
            openBrowser
          })
        )
    });
  } catch (err) {
    if (err instanceof SignInError) throw asBrowserSignInError(err);
    throw err;
  }
}

const MINT_TENANT_OWNER_HANDOFF = `
  mutation MintTenantOwnerHandoff($input: MintTenantOwnerHandoffInput!) {
    mintTenantOwnerHandoff(input: $input) {
      code
      userId
      mfaRequired
      mfaSetupRequired
      deviceApprovalRequired
      mfaChallengeToken
      deviceToken
    }
  }
`;

interface MintTenantOwnerHandoffRecord {
  code?: string | null;
  userId?: string | null;
  mfaRequired?: boolean | null;
  mfaSetupRequired?: boolean | null;
  deviceApprovalRequired?: boolean | null;
  deviceToken?: string | null;
}

const REQUEST_DEVICE_APPROVAL = `
  mutation RequestDeviceApproval($input: RequestDeviceApprovalInput!) {
    requestDeviceApproval(input: $input) {
      result
    }
  }
`;

async function requestTenantDeviceApproval(
  tenantAuthEndpoint: Endpoint,
  userId: string,
  deviceToken: string
): Promise<boolean> {
  try {
    const httpClient = trackedFetch(tenantAuthEndpoint);
    const response = await httpClient.fetch(tenantAuthEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: REQUEST_DEVICE_APPROVAL,
        variables: { input: { userId, deviceToken } }
      })
    });
    if (!response.ok) return false;
    const body = (await response.json()) as { data?: { requestDeviceApproval?: { result?: unknown } | null } } | null;
    return body?.data?.requestDeviceApproval?.result === true;
  } catch {
    return false;
  }
}

async function mintTenantOwnerHandoff(
  authEndpoint: Endpoint,
  tenantAuthEndpoint: Endpoint,
  store: ConfigStore,
  context: string,
  platformBearer: string,
  databaseId: string,
  codeChallenge: string,
  deviceToken?: string
): Promise<string> {
  const httpClient = trackedFetch(authEndpoint);
  let response: Response;
  let body: unknown;
  try {
    response = await httpClient.fetch(authEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${platformBearer}`
      },
      body: JSON.stringify({
        query: MINT_TENANT_OWNER_HANDOFF,
        variables: {
          input: {
            databaseId,
            codeChallenge,
            ...(deviceToken ? { deviceToken } : {})
          }
        }
      })
    });
    body = (await response.json()) as unknown;
  } catch (err) {
    throw browserSignInFailure(err, authEndpoint, httpClient.status(), 'app owner handoff');
  }
  const parsed = body && typeof body === 'object' && !Array.isArray(body)
    ? (body as { data?: { mintTenantOwnerHandoff?: MintTenantOwnerHandoffRecord | null }; errors?: unknown[] })
    : null;
  if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    throw browserSignInFailure({ errors: parsed.errors }, authEndpoint, httpClient.status(), 'app owner handoff');
  }
  if (!response.ok) {
    throw browserSignInFailure(new Error(`HTTP ${response.status}`), authEndpoint, response.status, 'app owner handoff');
  }
  if (!parsed) {
    throw browserSignInError('server-error', `The server at ${authEndpoint} returned no app owner handoff result.`);
  }
  const record = parsed.data?.mintTenantOwnerHandoff;
  if (!record) {
    throw browserSignInError('server-error', `The server at ${authEndpoint} returned no app owner handoff result.`);
  }
  if (record.mfaSetupRequired) {
    throw browserSignInError(
      'second-factor-unsupported',
      'The app database requires setting up a second factor before issuing an owner session. Complete setup in the app UI and retry.'
    );
  }
  if (record.mfaRequired) {
    throw browserSignInError(
      'second-factor-unsupported',
      'The app database requires a second factor for this owner sign-in. Complete sign-in in the app UI or use email and password with --code-stdin.'
    );
  }
  if (record.deviceApprovalRequired) {
    const nextToken = typeof record.deviceToken === 'string' && record.deviceToken.length > 0 ? record.deviceToken : undefined;
    let approvalSent = false;
    if (nextToken) {
      saveAppDeviceToken(store, context, databaseId, nextToken);
      if (typeof record.userId === 'string' && record.userId.length > 0) {
        approvalSent = await requestTenantDeviceApproval(tenantAuthEndpoint, record.userId, nextToken);
      }
    }
    throw browserSignInError(
      'refused',
      approvalSent
        ? 'The app database requires device approval before issuing an owner session. An approval email was sent — approve this device and retry.'
        : 'The app database requires device approval by email before issuing an owner session. Approve this device and retry.'
    );
  }
  if (typeof record.deviceToken === 'string' && record.deviceToken.length > 0) {
    saveAppDeviceToken(store, context, databaseId, record.deviceToken);
  }
  if (!record.code) {
    throw browserSignInError('refused', `The server at ${authEndpoint} returned no handoff code for the app database.`);
  }
  return record.code;
}

async function refreshTenantAccessToken(
  tenantAuthEndpoint: Endpoint,
  refreshToken: string,
  expectedUserId: string
): Promise<{ userId: string; accessToken: string; accessTokenExpiresAt?: string }> {
  const httpClient = trackedFetch(tenantAuthEndpoint);
  const client = auth.createClient({ endpoint: tenantAuthEndpoint, fetch: httpClient.fetch });
  let record: { accessToken?: string | null; accessExpiresAt?: string | null; principalUserId?: string | null } | null | undefined;
  try {
    const data = (await client.mutation
      .refreshAccessToken(
        { input: { token: refreshToken } },
        { select: { result: { select: { accessToken: true, accessExpiresAt: true, principalUserId: true } } } }
      )
      .unwrap()) as { refreshAccessToken?: { result?: typeof record } } | undefined;
    record = data?.refreshAccessToken?.result;
  } catch (err) {
    throw browserSignInFailure(err, tenantAuthEndpoint, httpClient.status(), 'app session refresh');
  }
  if (!record?.accessToken) {
    throw browserSignInError('server-error', `The app auth server at ${tenantAuthEndpoint} returned no access token.`);
  }
  if (record.principalUserId && record.principalUserId !== expectedUserId) {
    throw browserSignInError('refused', `The app auth server at ${tenantAuthEndpoint} refreshed a different user session.`);
  }
  return {
    userId: expectedUserId,
    accessToken: record.accessToken,
    ...(record.accessExpiresAt ? { accessTokenExpiresAt: record.accessExpiresAt } : {})
  };
}

export interface AppBrowserSignInOptions {
  store: ConfigStore;
  context: string;
  backend: BackendConfig;
  database: { id: string; name: string };
  provider?: string;
  siteOrigin?: string;
  /** Override tenant auth endpoint (defaults to `appAuthEndpoint(backend, database.name)`). */
  tenantAuthEndpoint?: Endpoint;
  timeoutMs?: number;
  signal?: AbortSignal;
  onUrl?: BrowserSignInOptions['onUrl'];
  openBrowser?: (url: string) => Promise<boolean>;
}

/**
 * Signs the database owner into the tenant app (`auth-<db>`) through browser SSO without a password:
 * completes platform browser SSO to record fresh sign-in evidence, invokes `mintTenantOwnerHandoff`,
 * exchanges the tenant handoff code + PKCE verifier for a tenant refresh token, mints a tenant access
 * token, stores the `AppSession` under `context`, and ends the temporary platform session.
 */
export async function appBrowserSignIn({
  store,
  context,
  backend,
  database,
  provider,
  siteOrigin,
  tenantAuthEndpoint,
  timeoutMs = DEFAULT_BROWSER_TIMEOUT_MS,
  signal,
  onUrl,
  openBrowser = openSystemBrowser
}: AppBrowserSignInOptions): Promise<AppSession> {
  const origin = siteOrigin ?? hostedPagesOrigin(backend);
  if (!origin) {
    throw browserSignInError(
      'refused',
      `Browser app sign-in requires a backend on a standard host grid (api.<domain> -> app.<domain>), which ${backend.apiEndpoint} does not use. Sign in with --email and password instead.`
    );
  }
  const tenantAuth = tenantAuthEndpoint ?? appAuthEndpoint(backend, database.name);
  if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');

  let freshPlatform: PasswordSignIn;
  try {
    const chosen = await runWithSignal(signal, () => resolveProvider(backend.authEndpoint, provider));
    if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
    freshPlatform = await runWithSignal(signal, () =>
      runBrowserHandoff(backend.authEndpoint, origin, chosen, {
        timeoutMs,
        signal,
        onUrl,
        openBrowser
      })
    );
  } catch (err) {
    if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
    throw err;
  }

  let tenantAccessToken: string | null = null;
  let storedAppSession = false;
  try {
    return await runWithSignal(signal, async () => {
      if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
      const tenantPkce = createPkcePair();
      const savedDeviceToken = loadAppDeviceToken(store, context, database.id);
      const handoffCode = await mintTenantOwnerHandoff(
        backend.authEndpoint,
        tenantAuth,
        store,
        context,
        freshPlatform.accessToken,
        database.id,
        tenantPkce.challenge,
        savedDeviceToken ?? undefined
      );
      if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
      const exchanged = await exchangeNativeHandoff(tenantAuth, {
        code: handoffCode,
        verifier: tenantPkce.verifier,
        credentialKind: 'refresh_token'
      });
      if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
      const tokens = await refreshTenantAccessToken(tenantAuth, exchanged.accessToken, exchanged.userId);
      tenantAccessToken = tokens.accessToken;
      if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
      const saved = saveAppSession(store, context, {
        databaseId: database.id,
        databaseName: database.name,
        userId: tokens.userId,
        email: freshPlatform.email,
        accessToken: tokens.accessToken,
        ...(tokens.accessTokenExpiresAt ? { accessTokenExpiresAt: tokens.accessTokenExpiresAt } : {})
      });
      storedAppSession = true;
      return saved;
    });
  } catch (err) {
    if (signal?.aborted) throw stoppedBrowserSignIn('app owner sign-in');
    throw err;
  } finally {
    if (!storedAppSession && tenantAccessToken) {
      await afterStop(signal, () => endSignIn(tenantAuth, tenantAccessToken as string)).catch((): void => undefined);
    }
    await afterStop(signal, () => endSignIn(backend.authEndpoint, freshPlatform.accessToken)).catch((): void => undefined);
  }
}
