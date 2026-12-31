import { appstash, ConfigStore, createConfigStore, DIRECTORY_MODE } from 'appstash';
import * as fs from 'fs';
import * as path from 'path';

import { type BackendEndpoints, OPTIONAL_PLATFORM_PLANES } from './backend-store';
import { type ConstructiveEnv, getConstructiveEnv, STASH_DIR_ENV } from './env';

/**
 * Directory identity shared by every Constructive binary and the desktop app,
 * so a sign-in through one is a sign-in through all of them.
 */
export const STASH_NAME = 'constructive';

export { STASH_DIR_ENV } from './env';

/** An empty value is an error: treating it as unset would open the real store under the home directory. */
export function stashBaseDir(env: ConstructiveEnv = getConstructiveEnv()): string | undefined {
  const dir = env[STASH_DIR_ENV];
  if (dir === '') {
    throw new Error(`${STASH_DIR_ENV} is set but empty, so it names no directory. Set it to a directory, or unset it to use the store under the home directory.`);
  }
  return dir;
}

/**
 * A directory of the store cannot be made, or a file of it holds no valid JSON, so the store was not opened and
 * nothing went anywhere else.
 */
export class StoreUnusableError extends Error {
  /** What failed and why, without the fix. */
  readonly problem: string;

  constructor(
    readonly path: string,
    readonly kind: 'directory' | 'file',
    reason: string,
    readonly fix: string
  ) {
    const problem = `The store cannot use ${path}: ${reason}. Nothing was read or written.`;
    super(`${problem} ${fix}`);
    this.name = 'StoreUnusableError';
    this.problem = problem;
  }
}

const STORE_DIRS = new WeakMap<ConfigStore, { config: string; cache: string }>();

function unusableReason(err: unknown): string {
  switch ((err as NodeJS.ErrnoException).code) {
  case 'EEXIST':
  case 'ENOTDIR':
    return 'a file is where a directory must be, at that path or above it';
  case 'EACCES':
  case 'EPERM':
    return 'this user may not create it';
  case 'EROFS':
    return 'the disk is read-only';
  default:
    return (err as Error).message;
  }
}

/**
 * createConfigStore moves a store whose directory it cannot make to the XDG folders, then to the temp folder, and says
 * nothing; so the store's directories are made here first, and one that cannot be made stops the store.
 */
function makeStoreDirs(dirs: ReturnType<typeof appstash>, baseDir: string | undefined): void {
  const fix = baseDir
    ? `Set ${STASH_DIR_ENV} to a directory this user can write, or unset it to use the store under the home directory.`
    : `Move away what is in the way, or give this user write access there, or set ${STASH_DIR_ENV} to a directory this user can write.`;
  for (const dir of new Set([dirs.root, dirs.config, dirs.cache, dirs.data, dirs.logs])) {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: DIRECTORY_MODE });
    } catch (err) {
      throw new StoreUnusableError(dir, 'directory', unusableReason(err), fix);
    }
  }
}

/**
 * A store file that holds no valid JSON (a cut write, a hand edit) stops every read of it with the parser's words, so
 * it is found when the store opens, and named.
 */
function checkStoreFiles(config: string): void {
  const contexts = path.join(config, 'contexts');
  const named = fs.existsSync(contexts) ? fs.readdirSync(contexts).filter((name) => name.endsWith('.json')).map((name) => path.join(contexts, name)) : [];
  for (const file of [path.join(config, 'settings.json'), path.join(config, 'credentials.json'), ...named]) {
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw err;
    }
    try {
      JSON.parse(raw);
    } catch {
      const then = path.basename(file) === 'credentials.json'
        ? 'then sign in again. A key it held stays valid until it ends; revoke it in the app if you no longer use it.'
        : 'then sign in again, or add the backend again with context add.';
      throw new StoreUnusableError(file, 'file', 'it holds no valid JSON, such as after a cut write or a hand edit', `Move it away, for example: mv "${file}" "${file}.damaged", ${then}`);
    }
  }
}

/**
 * The store under `baseDir`, or under the home directory when `baseDir` is
 * undefined. Called with no argument, it reads CONSTRUCTIVE_STASH_DIR from the
 * process's environment; a caller that resolved an injected environment passes its
 * result, undefined included, so the ambient variable never overrides it.
 */
export function openStore(...args: [baseDir?: string | undefined]): ConfigStore {
  const baseDir = args.length ? args[0] : stashBaseDir();
  const dirs = appstash(STASH_NAME, { baseDir });
  makeStoreDirs(dirs, baseDir);
  checkStoreFiles(dirs.config);
  const store = createConfigStore(STASH_NAME, { stashName: STASH_NAME, baseDir });
  STORE_DIRS.set(store, { config: dirs.config, cache: dirs.cache });
  return store;
}

/**
 * The directories of a store `openStore` opened: `config` holds files beside
 * the credentials, `cache` files that may be deleted at any time.
 */
export function storeDirs(store: ConfigStore): { config: string; cache: string } {
  const dirs = STORE_DIRS.get(store);
  if (!dirs) throw new Error('This store was not opened with openStore, so its directory is unknown. Open it with openStore().');
  return dirs;
}

/**
 * Every directory the store `openStore` opens uses (root, config, cache, data,
 * logs, tmp), from the same appstash resolution, so a caller can refuse a path
 * inside the store. Creates nothing.
 */
export function stashDirectories(env: ConstructiveEnv = getConstructiveEnv()): string[] {
  const dirs = appstash(STASH_NAME, { baseDir: stashBaseDir(env) });
  return [...new Set([dirs.root, dirs.config, dirs.cache, dirs.data, dirs.logs, dirs.tmp])];
}

/**
 * A context name is the stem of a file in the store, so it is checked before
 * any read or write: no separator, no `..`, no leading dot, and lower case
 * only, so two names never reach one file on a disk that ignores letter case.
 * No lookaround, so a JSON Schema that states it reads the same in every
 * validator: a dot is always followed by another character or ends the name.
 */
export const CONTEXT_NAME_PATTERN = /^[a-z0-9](\.?[a-z0-9_-])*\.?$/;

/** The longest context name. */
export const CONTEXT_NAME_MAX = 100;

/** The rule of `CONTEXT_NAME_PATTERN` in words. */
export const CONTEXT_NAME_RULE = 'A context name has 1 to 100 characters: lower-case letters, digits, ".", "-" and "_", starting with a letter or a digit, with no "..".';

/** A context name that cannot name a file in the store's contexts directory. */
export class ContextNameError extends Error {
  constructor(readonly value: string) {
    super(`"${value.length > 120 ? `${value.slice(0, 120)}…` : value}" is not a valid context name. ${CONTEXT_NAME_RULE}`);
    this.name = 'ContextNameError';
  }
}

export const isContextName = (name: unknown): name is string => typeof name === 'string' && name.length <= CONTEXT_NAME_MAX && CONTEXT_NAME_PATTERN.test(name);

export function checkContextName(name: string): string {
  if (!isContextName(name)) throw new ContextNameError(String(name));
  return name;
}

export interface AccountSession {
  userId: string;
  email: string;
  accessToken: string;
  accessTokenExpiresAt?: string;
  apiKey?: string;
  keyId?: string;
  apiKeyExpiresAt?: string;
  signedInAt: number;
  /**
   * The whole backend the session was issued for, as recorded: text from the disk, used to compare and never sent to
   * unchecked. Absent for a session stored before it was recorded, or by another app.
   */
  issuedFor?: BackendEndpoints;
  /** The auth endpoint that issued the session, the field Desktop reads and writes. Written from `issuedFor` when it is known. */
  authEndpoint?: string;
}

const BACKEND_KEYS = ['apiEndpoint', 'authEndpoint', 'modulesEndpoint', 'agentEndpoint', 'computeEndpoint'] as const;

/** `value` as the five recorded endpoints, or undefined when it lacks one. */
export function issuedForOf(value: unknown): BackendEndpoints | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (!BACKEND_KEYS.every((key) => typeof record[key] === 'string' && record[key] !== '')) return undefined;
  const core = Object.fromEntries(BACKEND_KEYS.map((key) => [key, record[key]]));
  const targets = record.platformEndpoints as Record<string, unknown> | undefined;
  const platformEndpoints = Object.fromEntries(OPTIONAL_PLATFORM_PLANES.flatMap((plane) => typeof targets?.[plane] === 'string' ? [[plane, targets[plane]]] : []));
  return { ...core, ...(Object.keys(platformEndpoints).length ? { platformEndpoints } : {}) } as unknown as BackendEndpoints;
}

type StoredCredentials = Parameters<ConfigStore['setCredentials']>[1] & { authEndpoint?: string; issuedFor?: BackendEndpoints };

/**
 * Sessions live in the shared Constructive stash, as the credentials of a
 * backend context. The store owns the file layout, the atomic 0600 writes and
 * the at-rest encoding; this module only maps between its `ContextCredentials`
 * and the session shape callers pass around.
 */
export function currentContextName(store: ConfigStore): string | null {
  const name = store.loadSettings().currentContext;
  // A name this package never writes, such as one another tool stored, is no context of ours: nothing is chosen.
  if (!isContextName(name)) return null;
  return store.loadContext(name) ? name : null;
}

/** The active context; a session is never filed under a backend nobody chose. */
function ensureContextName(store: ConfigStore): string {
  const name = currentContextName(store);
  if (!name) throw new Error('No backend chosen: select a backend before saving a session.');
  return name;
}

export function loadSession(store: ConfigStore, context?: string): AccountSession | null {
  const contextName = context === undefined ? currentContextName(store) : checkContextName(context);
  if (!contextName) return null;
  const creds = store.getCredentials(contextName) as StoredCredentials | null;
  if (!creds?.token || !creds.userId) return null;
  return {
    userId: creds.userId,
    email: creds.email ?? '',
    accessToken: creds.token,
    accessTokenExpiresAt: creds.expiresAt,
    apiKey: creds.apiKey,
    keyId: creds.keyId,
    apiKeyExpiresAt: creds.apiKeyExpiresAt,
    signedInAt: creds.signedInAt ?? 0,
    ...(issuedForOf(creds.issuedFor) ? { issuedFor: issuedForOf(creds.issuedFor) } : {}),
    ...(typeof creds.authEndpoint === 'string' && creds.authEndpoint ? { authEndpoint: creds.authEndpoint } : {})
  };
}

/**
 * `context` names the backend the session belongs to; it does not have to exist
 * as a context yet, so a sign-in can be filed before the backend is committed
 * and a failed sign-in leaves nothing behind.
 */
export function saveSession(store: ConfigStore, session: AccountSession, context?: string): void {
  const credentials: StoredCredentials = {
    token: session.accessToken,
    expiresAt: session.accessTokenExpiresAt,
    userId: session.userId,
    email: session.email,
    apiKey: session.apiKey,
    keyId: session.keyId,
    apiKeyExpiresAt: session.apiKeyExpiresAt,
    signedInAt: session.signedInAt,
    ...(session.issuedFor ? { issuedFor: session.issuedFor } : {}),
    ...(session.issuedFor || session.authEndpoint ? { authEndpoint: session.issuedFor?.authEndpoint ?? session.authEndpoint } : {})
  };
  store.setCredentials(context === undefined ? ensureContextName(store) : checkContextName(context), credentials);
}

export function clearSession(store: ConfigStore, context?: string): void {
  const contextName = context === undefined ? currentContextName(store) : checkContextName(context);
  if (contextName) store.removeCredentials(contextName);
}
