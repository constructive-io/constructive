import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { BUNDLED_APP_SPEC_SCHEMA } from '../app-spec/contract/schema-data';
import { APP_SPEC_SCHEMA_FILE } from '../app-spec/validate';
import {
  type AppFramework,
  detectAppFramework,
  detectAppOutDir,
  frameworkDescriptor,
  parseAppFramework
} from './frameworks';
import { resolveZeroConfigTemplateArchive } from './source';
import { assertToolchain, type ToolchainInfo } from './toolchain';
import { unpackTemplateTarball } from './unpack';

export const APP_SUBDIR = path.join('packages', 'app');

export type InitAppProjectOptions = {
  /** Target React framework (`nextjs`, `vite`, `tanstack`). Defaults to `CONSTRUCTIVE_APP_FRAMEWORK` or `nextjs`. */
  framework?: AppFramework;
  /** Path to an Option B pre-composed template `.tgz` archive. */
  archivePath?: string;
  /** Expected SHA-256 hex digest when unpacking an Option B archive. */
  expectedSha256?: string;
  /** Path to an Option A `sandbox-templates` checkout containing `scripts/compose.ts`. */
  templateDir?: string;
  /** Overwrite an existing `packages/app/` directory. Defaults to false. */
  force?: boolean;
  /** Run `pnpm install` inside `packages/app/` after scaffolding. Defaults to true. */
  install?: boolean;
  /** Force refreshing cached remote templates before unpacking. Defaults to false. */
  refreshTemplate?: boolean;
  /** Skip checking Node/pnpm toolchain (testing only). */
  skipToolchainCheck?: boolean;
  /** Environment override. */
  env?: NodeJS.ProcessEnv;
  /** Optional custom fetch implementation (testing). */
  fetchImpl?: typeof globalThis.fetch;
  /** Cancellation signal. */
  signal?: AbortSignal;
};

export type InitAppProjectMode =
  | 'option-b-archive'
  | 'option-b-remote-release'
  | 'option-b-auto-composed'
  | 'option-a-compose'
  | 'existing';

export type InitAppProjectResult = {
  projectDir: string;
  appDir: string;
  framework: AppFramework;
  outDir: string;
  mode: InitAppProjectMode;
  source: string;
  installed: boolean;
  toolchain?: ToolchainInfo;
  filesWritten?: number;
};

function ensureAppSpecSchemaFile(appDir: string): void {
  const schemaPath = path.join(appDir, APP_SPEC_SCHEMA_FILE);
  if (existsSync(schemaPath)) return;
  mkdirSync(path.dirname(schemaPath), { recursive: true });
  writeFileSync(schemaPath, `${JSON.stringify(BUNDLED_APP_SPEC_SCHEMA, null, 2)}\n`, 'utf8');
}

function hasExistingApp(appDir: string): boolean {
  return existsSync(path.join(appDir, 'package.json'));
}

/**
 * Scaffolds a Constructive fast-app project preserving Desktop's exact
 * `<projectDir>/packages/app/` + `<projectDir>/.constructive/` layout.
 *
 * Supports React frameworks: `nextjs` (default), `vite` (Vite + React Router),
 * and `tanstack` (Vite + TanStack Router).
 *
 * Template resolution order (zero-config on cold machines):
 *   1. Explicit `--archive` or `CONSTRUCTIVE_TEMPLATE_ARCHIVE`
 *   2. Explicit `--template-dir` or `CONSTRUCTIVE_TEMPLATE_DIR` via `scripts/compose.ts --template <fw>/app --out <appDir>`
 *   3. Zero-config cached/remote pre-composed archive (`~/.constructive/cache/templates/` -> GitHub Release -> auto-compose from `constructive-io/sandbox-templates`)
 *
 * Always checks Node >= 22.19.0 and `pnpm` loudly before running any compose/install step.
 */
export async function initAppProject(
  projectDir: string,
  options: InitAppProjectOptions = {}
): Promise<InitAppProjectResult> {
  const env = options.env ?? process.env;
  const requestedFramework = options.framework ?? parseAppFramework(env.CONSTRUCTIVE_APP_FRAMEWORK, 'nextjs');
  const fw = frameworkDescriptor(requestedFramework);

  const toolchain = options.skipToolchainCheck
    ? undefined
    : assertToolchain({
      env,
      requirePnpm: options.install !== false || Boolean(options.templateDir || env.CONSTRUCTIVE_TEMPLATE_DIR)
    });

  const resolvedProject = path.resolve(projectDir);
  const appDir = path.join(resolvedProject, APP_SUBDIR);
  mkdirSync(path.join(resolvedProject, '.constructive'), { recursive: true });

  if (hasExistingApp(appDir) && !options.force) {
    ensureAppSpecSchemaFile(appDir);
    const detectedFramework = detectAppFramework(appDir);
    return {
      projectDir: resolvedProject,
      appDir,
      framework: detectedFramework,
      outDir: detectAppOutDir(appDir),
      mode: 'existing',
      source: appDir,
      installed: existsSync(path.join(appDir, 'node_modules')),
      toolchain
    };
  }

  const explicitArchive = options.archivePath ?? env.CONSTRUCTIVE_TEMPLATE_ARCHIVE;
  const templateDir = options.templateDir ?? env.CONSTRUCTIVE_TEMPLATE_DIR;

  let mode: Exclude<InitAppProjectMode, 'existing'>;
  let source: string;
  let filesWritten: number | undefined;

  if (explicitArchive) {
    const resolvedArchive = path.resolve(explicitArchive);
    if (!existsSync(resolvedArchive)) {
      throw new Error(`Template archive not found: ${resolvedArchive}`);
    }
    const unpacked = unpackTemplateTarball(resolvedArchive, appDir, {
      expectedSha256: options.expectedSha256
    });
    mode = 'option-b-archive';
    source = resolvedArchive;
    filesWritten = unpacked.filesWritten;
  } else if (templateDir) {
    const resolvedTemplateDir = path.resolve(templateDir);
    const composeScript = path.join(resolvedTemplateDir, 'scripts', 'compose.ts');
    if (!existsSync(composeScript)) {
      throw new Error(
        `CONSTRUCTIVE_TEMPLATE_DIR (${resolvedTemplateDir}) does not contain scripts/compose.ts.`
      );
    }
    mkdirSync(path.dirname(appDir), { recursive: true });
    const composeArgs = [
      '--experimental-strip-types',
      '--disable-warning=ExperimentalWarning',
      composeScript,
      '--template',
      fw.templatePath,
      '--out',
      appDir,
      '--no-install',
      '--force'
    ];
    if (env.CONSTRUCTIVE_REGISTRY_URL) {
      composeArgs.push('--registry-url', env.CONSTRUCTIVE_REGISTRY_URL);
    }
    const run = spawnSync(process.execPath, composeArgs, {
      cwd: resolvedTemplateDir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    if (run.error || run.status !== 0) {
      throw new Error(
        `Composing template "${fw.templatePath}" from ${resolvedTemplateDir} failed: ${
          run.error?.message ?? (run.stderr?.trim() || run.stdout?.trim() || `exit ${run.status}`)
        }`
      );
    }
    mode = 'option-a-compose';
    source = resolvedTemplateDir;
  } else {
    const resolved = await resolveZeroConfigTemplateArchive(requestedFramework, {
      env,
      refresh: options.refreshTemplate,
      fetchImpl: options.fetchImpl,
      signal: options.signal
    });
    const unpacked = unpackTemplateTarball(resolved.archivePath, appDir, {
      expectedSha256: options.expectedSha256 ?? resolved.sha256
    });
    mode = resolved.mode;
    source = resolved.source;
    filesWritten = unpacked.filesWritten;
  }

  ensureAppSpecSchemaFile(appDir);

  let installed = false;
  if (options.install !== false) {
    const installRun = spawnSync('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: appDir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    if (installRun.error || installRun.status !== 0) {
      throw new Error(
        `pnpm install in ${appDir} failed: ${
          installRun.error?.message ??
          (installRun.stderr?.trim() || installRun.stdout?.trim() || `exit ${installRun.status}`)
        }`
      );
    }
    installed = readdirSync(path.join(appDir, 'node_modules')).length > 0;
  }

  const finalFramework = detectAppFramework(appDir);
  return {
    projectDir: resolvedProject,
    appDir,
    framework: finalFramework,
    outDir: detectAppOutDir(appDir),
    mode,
    source,
    installed,
    toolchain,
    ...(filesWritten !== undefined ? { filesWritten } : {})
  };
}
