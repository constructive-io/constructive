import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';

import type { AppSpec } from '../app-spec/types';
import { generatedMetaTables } from '../blueprints/generated-tables';
import { fetchLiveMeta, isPlatformTable, type LiveMetaTable } from '../meta/live-meta';
import type { SeededIds } from '../seed/seed';
import { type AppFramework, detectAppFramework, frameworkDescriptor } from '../template/frameworks';
import { APP_SUBDIR } from '../template/init';

export const PROJECT_CONSTRUCTIVE_DIR = '.constructive';
export const PROJECT_BUILD_FILE = path.join(PROJECT_CONSTRUCTIVE_DIR, 'build.json');
export const PROJECT_LOCK_FILE = path.join(PROJECT_CONSTRUCTIVE_DIR, '.lock');

export const APP_SPEC_RELATIVE = path.join('.constructive', 'app-spec.json');
export const APP_META_RELATIVE = path.join('.constructive', 'meta.json');
export const APP_ENV_RELATIVE = '.env.local';

export type AppEndpointsConfig = {
  databaseName: string;
  databaseId?: string;
  appEndpoint: string;
  authEndpoint: string;
  adminEndpoint?: string;
  storageEndpoint?: string;
};

export type BuildStepState = 'pending' | 'done' | 'failed';

export type FastAppBuildRecord = {
  version: 1;
  updatedAt: string;
  /** Generation of the app output; receipts written before revisions start at 0. */
  revision?: number;
  /** Output revision checked by the recorded verify step. */
  verifyRevision?: number;
  /** Output revision published by the recorded deploy step. */
  deployRevision?: number;
  framework?: AppFramework;
  outDir?: string;
  databaseId?: string;
  databaseName?: string;
  siteId?: string;
  siteName?: string;
  siteUrl?: string;
  lastCommitId?: string;
  specName?: string;
  /** Landed seed row ids per normalized table key, in spec row order (null for skipped rows). */
  seeded?: SeededIds;
  steps: Partial<Record<'init' | 'provision' | 'schema' | 'seed' | 'generate' | 'verify' | 'deploy', BuildStepState>>;
};

export function appDirOf(projectDir: string): string {
  return path.join(path.resolve(projectDir), APP_SUBDIR);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readBuildRecord(projectDir: string): FastAppBuildRecord | null {
  const file = path.join(path.resolve(projectDir), PROJECT_BUILD_FILE);
  if (!existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isPlainObject(parsed)) return null;
    const record = parsed as FastAppBuildRecord;
    if (isPlainObject(record.steps) && record.revision !== undefined && record.verifyRevision !== record.revision) {
      delete record.steps.verify;
      delete record.verifyRevision;
    }
    if (isPlainObject(record.steps) && record.deployRevision !== undefined && record.deployRevision !== (record.revision ?? 0)) {
      delete record.steps.deploy;
      delete record.deployRevision;
    }
    return record;
  } catch {
    return null;
  }
}

export function writeBuildRecord(projectDir: string, record: Partial<FastAppBuildRecord>): FastAppBuildRecord {
  return updateBuildRecord(projectDir, () => record);
}

export function recordBuildVerification(
  projectDir: string,
  expectedRevision: number,
  verdict: 'done' | 'failed'
): boolean {
  return updateBuildRecord(projectDir, (existing) =>
    (existing.revision ?? 0) === expectedRevision ? { steps: { verify: verdict } } : null
  ) !== null;
}

function updateBuildRecord(
  projectDir: string,
  edit: (existing: Partial<FastAppBuildRecord>) => Partial<FastAppBuildRecord> | null
): FastAppBuildRecord | null {
  const file = path.join(path.resolve(projectDir), PROJECT_BUILD_FILE);
  const lock = `${file}.lock`;
  mkdirSync(path.dirname(file), { recursive: true });
  acquireBuildRecordLock(file, lock);
  try {
    const existing = readBuildRecord(projectDir) ?? {};
    const record = edit(existing);
    if (!record) return null;
    const next = mergeBuildRecord(existing, record);
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { flag: 'wx' });
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
    return next;
  } finally {
    rmdirSync(lock);
  }
}

function acquireBuildRecordLock(file: string, lock: string): void {
  const deadline = performance.now() + 2_000;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      mkdirSync(lock);
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (performance.now() >= deadline) {
        throw new Error(`Another fast-app operation is writing ${file}. If no writer is running, remove ${lock} and retry.`);
      }
      Atomics.wait(wait, 0, 0, 10);
    }
  }
}

function mergeBuildRecord(
  existing: Partial<FastAppBuildRecord>,
  record: Partial<FastAppBuildRecord>
): FastAppBuildRecord {
  const existingSteps: FastAppBuildRecord['steps'] = isPlainObject(existing.steps)
    ? (existing.steps as FastAppBuildRecord['steps'])
    : {};
  const recordSteps: FastAppBuildRecord['steps'] = isPlainObject(record.steps)
    ? (record.steps as FastAppBuildRecord['steps'])
    : {};
  const databaseChanged =
    Boolean(record.databaseId) &&
    Boolean(existing.databaseId) &&
    record.databaseId !== existing.databaseId;
  const generated = recordSteps.generate === 'done';
  const revision = (existing.revision ?? 0) + (generated ? 1 : 0);
  const { deploy, ...otherSteps } = recordSteps;
  const currentDeploy = deploy && (record.deployRevision === undefined || record.deployRevision === revision);
  const next: FastAppBuildRecord = {
    ...existing,
    ...record,
    ...(databaseChanged && record.seeded === undefined ? { seeded: undefined } : {}),
    version: 1,
    updatedAt: record.updatedAt ?? new Date().toISOString(),
    revision: generated || recordSteps.verify ? revision : existing.revision,
    verifyRevision: recordSteps.verify ? revision : existing.verifyRevision,
    deployRevision: currentDeploy ? record.deployRevision : existing.deployRevision,
    steps: {
      ...existingSteps,
      ...(databaseChanged && recordSteps.seed === undefined ? { seed: undefined } : {}),
      ...otherSteps,
      ...(currentDeploy ? { deploy } : {})
    }
  };
  if (next.seeded === undefined) delete next.seeded;
  if (next.steps.seed === undefined) delete next.steps.seed;
  if (generated) {
    delete next.steps.verify;
    delete next.steps.deploy;
    delete next.verifyRevision;
    delete next.deployRevision;
  }
  if (next.revision === undefined) delete next.revision;
  if (next.verifyRevision === undefined) delete next.verifyRevision;
  if (next.deployRevision === undefined) delete next.deployRevision;
  return next;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Cross-process project lock using atomic O_CREAT|O_EXCL `.constructive/.lock`,
 * automatically reclaiming locks left behind by dead PIDs.
 */
export async function withProjectLock<T>(projectDir: string, work: () => Promise<T>): Promise<T> {
  const lockPath = path.join(path.resolve(projectDir), PROJECT_LOCK_FILE);
  mkdirSync(path.dirname(lockPath), { recursive: true });

  const acquire = (): number => {
    try {
      const fd = openSync(lockPath, 'wx');
      writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
      return fd;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err;
      try {
        const raw = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid?: number };
        if (typeof raw.pid === 'number' && !isPidAlive(raw.pid)) {
          rmSync(lockPath, { force: true });
          const fd = openSync(lockPath, 'wx');
          writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
          return fd;
        }
      } catch {
        // Re-throw contention error below.
      }
      throw new Error(`Another fast-app operation is already running in ${projectDir} (${lockPath}).`);
    }
  };

  const fd = acquire();
  try {
    return await work();
  } finally {
    try {
      closeSync(fd);
    } catch {
      // Ignore close error.
    }
    rmSync(lockPath, { force: true });
  }
}

/** Writes `packages/app/.env.local` using the active framework's public env prefix (`NEXT_PUBLIC_*` or `VITE_*`, zero secrets). */
export function writeAppEnvLocal(projectDir: string, config: AppEndpointsConfig): string {
  const appDir = appDirOf(projectDir);
  mkdirSync(appDir, { recursive: true });
  const envFile = path.join(appDir, APP_ENV_RELATIVE);
  const prefix = frameworkDescriptor(detectAppFramework(appDir)).envPrefix;
  const lines = [
    '# Generated by @agentic-kit/fast-app — public endpoints only, no secrets.',
    `${prefix}DB_NAME=${config.databaseName}`,
    `${prefix}APP_ENDPOINT=${config.appEndpoint}`,
    `${prefix}AUTH_ENDPOINT=${config.authEndpoint}`
  ];
  if (config.adminEndpoint) lines.push(`${prefix}ADMIN_ENDPOINT=${config.adminEndpoint}`);
  if (config.storageEndpoint) lines.push(`${prefix}STORAGE_ENDPOINT=${config.storageEndpoint}`);
  writeFileSync(envFile, `${lines.join('\n')}\n`, 'utf8');
  return envFile;
}

/** Saves validated AppSpec into `packages/app/.constructive/app-spec.json`. */
export function writeAppSpecFile(projectDir: string, spec: AppSpec): string {
  const appDir = appDirOf(projectDir);
  const specFile = path.join(appDir, APP_SPEC_RELATIVE);
  mkdirSync(path.dirname(specFile), { recursive: true });
  writeFileSync(specFile, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
  return specFile;
}

export function readAppSpecFile(projectDir: string): AppSpec | null {
  const specFile = path.join(appDirOf(projectDir), APP_SPEC_RELATIVE);
  if (!existsSync(specFile)) return null;
  return JSON.parse(readFileSync(specFile, 'utf8')) as AppSpec;
}

/**
 * Fetches live `_meta` from the app's data GraphQL endpoint and saves it to
 * `packages/app/.constructive/meta.json` in the format `pnpm gen:resources` expects.
 */
export async function fetchAndSaveLiveMeta(
  projectDir: string,
  options: { dataEndpoint: string; bearer?: string }
): Promise<{ metaFile: string; tables: LiveMetaTable[]; allTables: LiveMetaTable[] }> {
  const allTables = await fetchLiveMeta(options.dataEndpoint, options.bearer);
  const saved = saveLiveMeta(projectDir, allTables);
  return { ...saved, allTables };
}

export function saveLiveMeta(
  projectDir: string,
  allTables: LiveMetaTable[]
): { metaFile: string; tables: LiveMetaTable[] } {
  const generated = generatedMetaTables(allTables);
  const tables = allTables
    .filter((table) => !isPlatformTable(table) && !generated.has(table))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const appDir = appDirOf(projectDir);
  const metaFile = path.join(appDir, APP_META_RELATIVE);
  mkdirSync(path.dirname(metaFile), { recursive: true });
  writeFileSync(metaFile, `${JSON.stringify({ _meta: { tables } }, null, 2)}\n`, 'utf8');
  return { metaFile, tables };
}

const SPA_SHELL_ROUTES = [
  '/',
  '/access',
  '/account',
  '/sign-in',
  '/sign-up',
  '/check-email',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/register',
  '/login'
];

function discoverSpaRoutes(appDir: string): string[] {
  const routes = new Set<string>(SPA_SHELL_ROUTES);
  const generatedRoutesFile = path.join(appDir, 'src', 'routes.generated.tsx');
  if (existsSync(generatedRoutesFile)) {
    const content = readFileSync(generatedRoutesFile, 'utf8');
    const match = /STATIC_ROUTES[^=]*=\s*\[([\s\S]*?)\]/.exec(content);
    if (match) {
      for (const token of match[1].matchAll(/['"](\/[a-zA-Z0-9/_-]*)['"]/g)) {
        if (token[1]) routes.add(token[1]);
      }
      return [...routes].sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));
    }
  }
  const resourcesIndex = path.join(appDir, 'src', 'resources', 'index.ts');
  if (existsSync(resourcesIndex)) {
    const content = readFileSync(resourcesIndex, 'utf8');
    const match = /resourcePaths[^=]*=\s*\{([\s\S]*?)\}/.exec(content);
    if (match) {
      for (const token of match[1].matchAll(/:\s*['"](\/[a-zA-Z0-9/_-]+)['"]/g)) {
        if (token[1]) {
          routes.add(token[1]);
          routes.add(`${token[1]}/view`);
        }
      }
    }
  }
  return [...routes].sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));
}

/**
 * Discovers static routes of the fast-app project across supported frameworks:
 *   - Next.js: walks `packages/app/src/app` for `page.{tsx,ts,jsx,js}` (unwrapping `(groups)`).
 *   - Vite / TanStack Router: reads `STATIC_ROUTES` from `packages/app/src/routes.generated.tsx`.
 */
export function discoverAppRoutes(projectDir: string): string[] {
  const appDir = appDirOf(projectDir);
  const framework = detectAppFramework(appDir);
  if (framework !== 'nextjs') {
    return discoverSpaRoutes(appDir);
  }
  const appRoot = path.join(appDir, 'src', 'app');
  if (!existsSync(appRoot)) return ['/'];
  const routes = new Set<string>();

  const walk = (dir: string, segments: string[]) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && /^page\.(tsx|ts|jsx|js)$/.test(entry.name)) {
        const route = `/${segments.join('/')}`;
        routes.add(route === '' ? '/' : route);
      } else if (entry.isDirectory()) {
        if (entry.name.startsWith('_') || entry.name.startsWith('[')) continue;
        const nextSegments =
          entry.name.startsWith('(') && entry.name.endsWith(')')
            ? segments
            : [...segments, entry.name];
        walk(path.join(dir, entry.name), nextSegments);
      }
    }
  };

  walk(appRoot, []);
  return [...routes].sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));
}
