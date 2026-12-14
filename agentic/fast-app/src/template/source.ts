import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type AppFramework, frameworkDescriptor } from './frameworks';

export const DEFAULT_TEMPLATE_REPO = 'constructive-io/sandbox-templates';
export const DEFAULT_TEMPLATE_RELEASE_TAG = 'templates-latest';
export const DEFAULT_TEMPLATE_REF = 'main';

type CachePointer = {
  framework: AppFramework;
  archivePath: string;
  sha256: string;
  source: 'release' | 'source-compose';
  sourceUrl: string;
  cachedAt: string;
};

export type ResolvedTemplateArchive = {
  archivePath: string;
  sha256?: string;
  mode: 'option-b-archive' | 'option-b-remote-release' | 'option-b-auto-composed';
  source: string;
};

export type ResolveRemoteTemplateOptions = {
  env?: NodeJS.ProcessEnv;
  refresh?: boolean;
  fetchImpl?: typeof globalThis.fetch;
  signal?: AbortSignal;
};

export function templateCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const stashBase = env.CONSTRUCTIVE_STASH_DIR || path.join(os.homedir(), '.constructive');
  return path.join(stashBase, 'cache', 'templates');
}

function sha256OfBuffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function sha256OfFile(filePath: string): string {
  return sha256OfBuffer(readFileSync(filePath));
}

function pointerPathFor(cacheDir: string, framework: AppFramework): string {
  return path.join(cacheDir, `${framework}-app.latest.json`);
}

export function readCachedArchive(
  framework: AppFramework,
  env: NodeJS.ProcessEnv = process.env
): { archivePath: string; sha256?: string; source: string } | null {
  const cacheDir = templateCacheDir(env);
  const pointerFile = pointerPathFor(cacheDir, framework);
  if (existsSync(pointerFile)) {
    try {
      const pointer = JSON.parse(readFileSync(pointerFile, 'utf8')) as Partial<CachePointer>;
      if (
        pointer.framework === framework &&
        typeof pointer.archivePath === 'string' &&
        existsSync(pointer.archivePath)
      ) {
        if (!pointer.sha256 || sha256OfFile(pointer.archivePath) === pointer.sha256) {
          return {
            archivePath: pointer.archivePath,
            sha256: pointer.sha256,
            source: pointer.archivePath
          };
        }
      }
    } catch {
      // Ignore corrupt cache pointer and re-fetch cleanly.
    }
  }

  const legacy = path.join(cacheDir, frameworkDescriptor(framework).archiveName);
  if (existsSync(legacy)) {
    return { archivePath: legacy, source: legacy };
  }
  return null;
}

function writeCachePointer(cacheDir: string, pointer: CachePointer): void {
  mkdirSync(cacheDir, { recursive: true });
  const target = pointerPathFor(cacheDir, pointer.framework);
  const tmp = `${target}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(pointer, null, 2)}\n`, 'utf8');
  renameSync(tmp, target);
}

/**
 * Attempts to download a pre-composed Option B tarball + `.meta.json` from
 * GitHub Releases (e.g. `constructive-io/sandbox-templates` `templates-latest`),
 * verifies its SHA-256 digest, and caches it under `~/.constructive/cache/templates/`.
 * Returns `null` when the release or asset does not exist yet (404).
 */
export async function tryDownloadReleaseArchive(
  framework: AppFramework,
  options: ResolveRemoteTemplateOptions = {}
): Promise<ResolvedTemplateArchive | null> {
  const env = options.env ?? process.env;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const fw = frameworkDescriptor(framework);
  const repo = env.CONSTRUCTIVE_TEMPLATE_REPO || DEFAULT_TEMPLATE_REPO;
  const tag = env.CONSTRUCTIVE_TEMPLATE_RELEASE_TAG || DEFAULT_TEMPLATE_RELEASE_TAG;
  const baseUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const metaUrl = `${baseUrl}/${fw.metaName}`;
  const archiveUrl = `${baseUrl}/${fw.archiveName}`;

  let expectedSha: string | undefined;
  try {
    const metaResp = await fetchFn(metaUrl, { signal: options.signal ?? AbortSignal.timeout(15_000) });
    if (metaResp.status === 404) return null;
    if (metaResp.ok) {
      const meta = (await metaResp.json()) as { sha256?: unknown };
      if (typeof meta.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(meta.sha256)) {
        expectedSha = meta.sha256.toLowerCase();
      }
    }
  } catch {
    return null;
  }

  const cacheDir = templateCacheDir(env);
  if (expectedSha) {
    const cachedBySha = path.join(cacheDir, `${framework}-app-${expectedSha.slice(0, 12)}.tgz`);
    if (existsSync(cachedBySha) && sha256OfFile(cachedBySha) === expectedSha) {
      writeCachePointer(cacheDir, {
        framework,
        archivePath: cachedBySha,
        sha256: expectedSha,
        source: 'release',
        sourceUrl: archiveUrl,
        cachedAt: new Date().toISOString()
      });
      return {
        archivePath: cachedBySha,
        sha256: expectedSha,
        mode: 'option-b-archive',
        source: cachedBySha
      };
    }
  }

  let archiveResp: Response;
  try {
    archiveResp = await fetchFn(archiveUrl, { signal: options.signal ?? AbortSignal.timeout(45_000) });
  } catch {
    return null;
  }
  if (archiveResp.status === 404 || !archiveResp.ok) return null;

  const bytes = Buffer.from(await archiveResp.arrayBuffer());
  const actualSha = sha256OfBuffer(bytes);
  if (expectedSha && actualSha !== expectedSha) {
    throw new Error(
      `Downloaded template archive ${archiveUrl} failed SHA-256 verification: expected ${expectedSha}, got ${actualSha}.`
    );
  }

  mkdirSync(cacheDir, { recursive: true });
  const finalPath = path.join(cacheDir, `${framework}-app-${actualSha.slice(0, 12)}.tgz`);
  const tmpPath = `${finalPath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, bytes);
  renameSync(tmpPath, finalPath);

  writeCachePointer(cacheDir, {
    framework,
    archivePath: finalPath,
    sha256: actualSha,
    source: 'release',
    sourceUrl: archiveUrl,
    cachedAt: new Date().toISOString()
  });

  return {
    archivePath: finalPath,
    sha256: actualSha,
    mode: 'option-b-remote-release',
    source: archiveUrl
  };
}

/**
 * Fallback when no pre-composed GitHub Release asset exists yet (or when a
 * custom `CONSTRUCTIVE_TEMPLATE_SHA` is requested): downloads the public
 * `constructive-io/sandbox-templates` source tarball from `codeload.github.com`,
 * packs the requested framework template once with `scripts/pack-template.ts`,
 * and caches the resulting `.tgz` under `~/.constructive/cache/templates/`.
 */
export async function downloadAndPackFromSource(
  framework: AppFramework,
  options: ResolveRemoteTemplateOptions = {}
): Promise<ResolvedTemplateArchive> {
  const env = options.env ?? process.env;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const fw = frameworkDescriptor(framework);
  const repo = env.CONSTRUCTIVE_TEMPLATE_REPO || DEFAULT_TEMPLATE_REPO;
  const ref = env.CONSTRUCTIVE_TEMPLATE_SHA || DEFAULT_TEMPLATE_REF;
  const url = `https://codeload.github.com/${repo}/tar.gz/${encodeURIComponent(ref)}`;

  const response = await fetchFn(url, { signal: options.signal ?? AbortSignal.timeout(60_000) });
  if (!response.ok) {
    throw new Error(
      `Failed to download Constructive app templates from ${url}: HTTP ${response.status}. ` +
        'Check network connectivity or pass --archive <path.tgz> / --template-dir <checkout>.'
    );
  }

  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), `constructive-tpl-${framework}-`));
  try {
    const sourceTar = path.join(tmpRoot, 'source.tar.gz');
    const sourceDir = path.join(tmpRoot, 'repo');
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(sourceTar, Buffer.from(await response.arrayBuffer()));

    const extracted = spawnSync(
      'tar',
      ['-xzf', sourceTar, '--strip-components=1', '-C', sourceDir],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    if (extracted.error || extracted.status !== 0) {
      throw new Error(
        `Failed to extract template sources from ${url}: ${
          extracted.error?.message ?? (extracted.stderr?.trim() || extracted.stdout?.trim() || `exit ${extracted.status}`)
        }`
      );
    }

    const packScript = path.join(sourceDir, 'scripts', 'pack-template.ts');
    const templateManifest = path.join(sourceDir, fw.templatePath, 'template.json');
    if (!existsSync(packScript) || !existsSync(templateManifest)) {
      throw new Error(
        `Template "${fw.templatePath}" was not found in ${repo}@${ref}. ` +
          'Update CONSTRUCTIVE_TEMPLATE_SHA or pass --template-dir to a sandbox-templates checkout containing it.'
      );
    }

    const cacheDir = templateCacheDir(env);
    mkdirSync(cacheDir, { recursive: true });
    const stagedOut = path.join(tmpRoot, fw.archiveName);
    const packArgs = [
      '--experimental-strip-types',
      '--disable-warning=ExperimentalWarning',
      packScript,
      '--template',
      fw.templatePath,
      '--out',
      stagedOut
    ];
    if (env.CONSTRUCTIVE_REGISTRY_URL) {
      packArgs.push('--registry-url', env.CONSTRUCTIVE_REGISTRY_URL);
    }

    const packed = spawnSync(process.execPath, packArgs, {
      cwd: sourceDir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    if (packed.error || packed.status !== 0) {
      throw new Error(
        `Failed to compose "${fw.templatePath}" template from ${repo}@${ref}: ${
          packed.error?.message ?? (packed.stderr?.trim() || packed.stdout?.trim() || `exit ${packed.status}`)
        }`
      );
    }

    const sha256 = sha256OfFile(stagedOut);
    const finalPath = path.join(cacheDir, `${framework}-app-${sha256.slice(0, 12)}.tgz`);
    const tmpDest = `${finalPath}.${process.pid}.tmp`;
    writeFileSync(tmpDest, readFileSync(stagedOut));
    renameSync(tmpDest, finalPath);

    if (!env.CONSTRUCTIVE_TEMPLATE_SHA) {
      writeCachePointer(cacheDir, {
        framework,
        archivePath: finalPath,
        sha256,
        source: 'source-compose',
        sourceUrl: url,
        cachedAt: new Date().toISOString()
      });
    }

    return {
      archivePath: finalPath,
      sha256,
      mode: 'option-b-auto-composed',
      source: url
    };
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

/**
 * Zero-config template archive resolution for cold user machines:
 *   1. Validated local cache (`~/.constructive/cache/templates/<framework>-app.latest.json`)
 *   2. Pre-composed GitHub Release archive (`templates-latest/<framework>-app.tgz` + SHA-256 check)
 *   3. Pinned public `sandbox-templates` source download + one-time pack & cache
 */
export async function resolveZeroConfigTemplateArchive(
  framework: AppFramework,
  options: ResolveRemoteTemplateOptions = {}
): Promise<ResolvedTemplateArchive> {
  const env = options.env ?? process.env;
  const forceRefresh = options.refresh || env.CONSTRUCTIVE_TEMPLATE_REFRESH === '1';
  const customSha = Boolean(env.CONSTRUCTIVE_TEMPLATE_SHA);

  if (!forceRefresh && !customSha) {
    const cached = readCachedArchive(framework, env);
    if (cached) {
      return {
        archivePath: cached.archivePath,
        sha256: cached.sha256,
        mode: 'option-b-archive',
        source: cached.source
      };
    }
  }

  if (!customSha) {
    const released = await tryDownloadReleaseArchive(framework, options);
    if (released) return released;
  }

  return downloadAndPackFromSource(framework, options);
}
