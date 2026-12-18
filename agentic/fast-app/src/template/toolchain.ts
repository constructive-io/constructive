import { spawnSync } from 'node:child_process';

export const MIN_NODE_VERSION = [22, 19, 0] as const;
export const MIN_NODE_VERSION_STR = MIN_NODE_VERSION.join('.');
export const MIN_SAFE_NODE_26_VERSION = [26, 15, 1] as const;
export const MIN_SAFE_NODE_26_VERSION_STR = MIN_SAFE_NODE_26_VERSION.join('.');

export type ToolchainErrorCode = 'node-too-old' | 'node-vulnerable' | 'pnpm-missing';

export class ToolchainError extends Error {
  readonly code: ToolchainErrorCode;
  readonly fix: string;

  constructor(code: ToolchainErrorCode, message: string, fix: string) {
    super(`${message}\nFix: ${fix}`);
    this.name = 'ToolchainError';
    this.code = code;
    this.fix = fix;
  }
}

export type ToolchainInfo = {
  nodeVersion: string;
  pnpmVersion: string;
};

export function parseSemver(raw: string): [number, number, number] | null {
  const m = raw.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isAtLeast(actual: [number, number, number], minimum: readonly [number, number, number]): boolean {
  if (actual[0] !== minimum[0]) return actual[0] > minimum[0];
  if (actual[1] !== minimum[1]) return actual[1] > minimum[1];
  return actual[2] >= minimum[2];
}

/**
 * Detects Node.js releases affected by CVE-2026-143945 (V8 14.6 JSON.parse memory corruption):
 *   - Node.js 26.x < 26.15.1
 *   - Node.js 27.0.0-alpha.0.0 through 27.0.0-alpha.0.3(.0) (fixed in 27.0.0-alpha.0.4.0)
 */
export function isVulnerableNodeVersion(raw: string): boolean {
  const parsed = parseSemver(raw);
  if (!parsed) return false;
  if (parsed[0] === 26 && !isAtLeast(parsed, MIN_SAFE_NODE_26_VERSION)) {
    return true;
  }
  if (parsed[0] === 27 && parsed[1] === 0 && parsed[2] === 0) {
    const normalized = raw.trim().replace(/^v/, '');
    const alpha = normalized.match(/^27\.0\.0-alpha\.(\d+)\.(\d+)(?:\.(\d+))?(?:$|[+-])/i);
    if (alpha && Number(alpha[1]) === 0 && Number(alpha[2]) < 4) {
      return true;
    }
  }
  return false;
}

export type AssertToolchainOptions = {
  /** Override Node version string for testing (defaults to process.versions.node). */
  nodeVersion?: string;
  /** Override PATH / environment when probing pnpm. */
  env?: NodeJS.ProcessEnv;
  /** Skip checking pnpm (when only inspecting schema/blueprints without scaffolding or building). */
  requirePnpm?: boolean;
};

/**
 * Loudly verifies that the local toolchain meets Constructive fast-app requirements:
 *   - Node.js >= 22.19.0 (for TypeScript stripping + modern fetch/AbortSignal)
 *   - pnpm on PATH (required for template install, codegen, gen:resources, and next build)
 *
 * Throws `ToolchainError` with a concrete fix instead of letting downstream steps
 * silently fall through into misleading errors like "No AppSpec schema".
 */
export function assertToolchain(options: AssertToolchainOptions = {}): ToolchainInfo {
  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const parsed = parseSemver(nodeVersion);
  if (!parsed || !isAtLeast(parsed, MIN_NODE_VERSION)) {
    throw new ToolchainError(
      'node-too-old',
      `Node.js v${nodeVersion} is too old for Constructive fast-app (requires Node.js >= ${MIN_NODE_VERSION_STR}).`,
      `Install Node.js ${MIN_NODE_VERSION_STR} or newer (e.g. "nvm install 22 && nvm use 22" or https://nodejs.org/) and retry.`
    );
  }

  if (isVulnerableNodeVersion(nodeVersion)) {
    throw new ToolchainError(
      'node-vulnerable',
      `Node.js v${nodeVersion} is affected by CVE-2026-143945 (V8 JSON.parse memory corruption; https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).`,
      `Upgrade to Node.js ${MIN_SAFE_NODE_26_VERSION_STR}+ (or Node.js 24 LTS / 22 LTS >= ${MIN_NODE_VERSION_STR}) and retry.`
    );
  }

  if (options.requirePnpm === false) {
    return { nodeVersion, pnpmVersion: 'skipped' };
  }

  const probe = spawnSync('pnpm', ['--version'], {
    encoding: 'utf8',
    env: options.env ?? process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  if (probe.error || probe.status !== 0) {
    const code = (probe.error as NodeJS.ErrnoException | undefined)?.code;
    const detail =
      code === 'ENOENT'
        ? '"pnpm" was not found on PATH.'
        : `Failed to run "pnpm --version": ${probe.error?.message ?? (probe.stderr?.trim() || `exit ${probe.status}`)}`;
    throw new ToolchainError(
      'pnpm-missing',
      `Constructive fast-app requires pnpm to install dependencies and build the Next.js app, but ${detail}`,
      'Install pnpm ("corepack enable && corepack prepare pnpm@10 --activate" or "npm install -g pnpm") and make sure it is on PATH.'
    );
  }

  return {
    nodeVersion,
    pnpmVersion: probe.stdout.trim() || 'unknown'
  };
}
