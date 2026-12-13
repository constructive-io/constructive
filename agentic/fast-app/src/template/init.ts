import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BUNDLED_APP_SPEC_SCHEMA } from '../app-spec/contract/schema-data';
import { APP_SPEC_SCHEMA_FILE } from '../app-spec/validate';
import { assertToolchain, type ToolchainInfo } from './toolchain';
import { unpackTemplateTarball } from './unpack';

export const APP_SUBDIR = path.join('packages', 'app');

export type InitAppProjectOptions = {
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
  /** Skip checking Node/pnpm toolchain (testing only). */
  skipToolchainCheck?: boolean;
  /** Environment override. */
  env?: NodeJS.ProcessEnv;
};

export type InitAppProjectResult = {
  projectDir: string;
  appDir: string;
  mode: 'option-b-archive' | 'option-a-compose' | 'existing';
  source: string;
  installed: boolean;
  toolchain?: ToolchainInfo;
  filesWritten?: number;
};

function defaultCachedArchive(env: NodeJS.ProcessEnv): string | null {
  const stashBase = env.CONSTRUCTIVE_STASH_DIR ?? path.join(os.homedir(), '.constructive');
  const candidate = path.join(stashBase, 'cache', 'templates', 'nextjs-app.tgz');
  return existsSync(candidate) ? candidate : null;
}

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
 * Template resolution order:
 *   1. Option B pre-composed `.tgz` archive (`archivePath`, `CONSTRUCTIVE_TEMPLATE_ARCHIVE`, or cached archive)
 *   2. Option A `sandbox-templates` checkout (`templateDir` or `CONSTRUCTIVE_TEMPLATE_DIR`) via `scripts/compose.ts`
 *
 * Always checks Node >= 22.19.0 and `pnpm` loudly before running any compose/install step.
 */
export function initAppProject(
  projectDir: string,
  options: InitAppProjectOptions = {}
): InitAppProjectResult {
  const env = options.env ?? process.env;
  const toolchain = options.skipToolchainCheck
    ? undefined
    : assertToolchain({ env, requirePnpm: options.install !== false || Boolean(options.templateDir || env.CONSTRUCTIVE_TEMPLATE_DIR) });

  const resolvedProject = path.resolve(projectDir);
  const appDir = path.join(resolvedProject, APP_SUBDIR);
  mkdirSync(path.join(resolvedProject, '.constructive'), { recursive: true });

  if (hasExistingApp(appDir) && !options.force) {
    ensureAppSpecSchemaFile(appDir);
    return {
      projectDir: resolvedProject,
      appDir,
      mode: 'existing',
      source: appDir,
      installed: existsSync(path.join(appDir, 'node_modules')),
      toolchain
    };
  }

  const archivePath =
    options.archivePath ?? env.CONSTRUCTIVE_TEMPLATE_ARCHIVE ?? defaultCachedArchive(env);
  const templateDir = options.templateDir ?? env.CONSTRUCTIVE_TEMPLATE_DIR;

  let mode: 'option-b-archive' | 'option-a-compose';
  let source: string;
  let filesWritten: number | undefined;

  if (archivePath) {
    const resolvedArchive = path.resolve(archivePath);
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
    const run = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--disable-warning=ExperimentalWarning',
        composeScript,
        'nextjs/app',
        appDir
      ],
      {
        cwd: resolvedTemplateDir,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );
    if (run.error || run.status !== 0) {
      throw new Error(
        `Composing template from ${resolvedTemplateDir} failed: ${
          run.error?.message ?? (run.stderr?.trim() || run.stdout?.trim() || `exit ${run.status}`)
        }`
      );
    }
    mode = 'option-a-compose';
    source = resolvedTemplateDir;
  } else {
    throw new Error(
      'No app template source configured. Provide --archive <path-to-nextjs-app.tgz> (or set CONSTRUCTIVE_TEMPLATE_ARCHIVE) for fast offline unpacking, or set CONSTRUCTIVE_TEMPLATE_DIR to a sandbox-templates checkout.'
    );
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

  return {
    projectDir: resolvedProject,
    appDir,
    mode,
    source,
    installed,
    toolchain,
    ...(filesWritten !== undefined ? { filesWritten } : {})
  };
}
