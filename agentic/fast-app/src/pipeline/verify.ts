import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { findChromiumPath } from '../headless/chromium';
import { runSubcommand, startDevServer } from '../headless/process';
import {
  createChromiumRenderCheck,
  type RenderAccount,
  type RenderCheckResult
} from '../headless/render-check';
import {
  type AppFramework,
  detectAppFramework,
  detectAppOutDir
} from '../template/frameworks';
import { assertToolchain } from '../template/toolchain';
import { appDirOf, discoverAppRoutes, readBuildRecord, recordBuildVerification, withProjectLock } from './project';

export type RouteHttpCheck = {
  route: string;
  status: number;
  ok: boolean;
  error?: string;
};

export type VerifyAppOptions = {
  /** Routes to probe (defaults to static routes discovered under `packages/app/src/app`). */
  routes?: string[];
  /** Optional tenant app owner session for authenticated CDP rendering checks. */
  renderAccount?: RenderAccount | null;
  /** Run `pnpm lint:types` (`tsc --noEmit`). Defaults to true. */
  typecheck?: boolean;
  /** Start ephemeral `next dev` server and check HTTP 200 + optional CDP render. Defaults to true. */
  routesCheck?: boolean;
  /** Run headless Chromium CDP render check if a Chromium binary is installed. Defaults to true. */
  cdpCheck?: boolean;
  /** Reuse a caller-owned dev server. Only that caller may restart or stop it. */
  devServer?: { url: string; restart?: () => Promise<string> };
  /** Run static production export (`pnpm build`) and verify `out/index.html`. Defaults to false. */
  staticBuild?: boolean;
  /** Environment override. */
  env?: NodeJS.ProcessEnv;
  /** Cancellation signal. */
  signal?: AbortSignal;
};

export type VerifyAppResult = {
  ok: boolean;
  appDir: string;
  framework: AppFramework;
  typecheck: { ran: boolean; ok: boolean; output?: string };
  routes: RouteHttpCheck[];
  render?: RenderCheckResult;
  staticBuild: { ran: boolean; ok: boolean; outDir?: string; output?: string };
  failures: string[];
};

const ERROR_BODY_PATTERNS = [
  /__next_error__/i,
  /<vite-error-overlay/i,
  /Application error: a client-side exception/i,
  /data-app-error=/i
];

async function checkRouteHttp(baseUrl: string, route: string, signal?: AbortSignal): Promise<RouteHttpCheck> {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(15_000);
  try {
    const res = await fetch(new URL(route, baseUrl).toString(), {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    const body = await res.text();
    if (!res.ok) {
      return { route, status: res.status, ok: false, error: `HTTP ${res.status}` };
    }
    for (const pattern of ERROR_BODY_PATTERNS) {
      if (pattern.test(body)) {
        return {
          route,
          status: res.status,
          ok: false,
          error: `Rendered error boundary (${pattern.source})`
        };
      }
    }
    return { route, status: res.status, ok: true };
  } catch (err) {
    signal?.throwIfAborted();
    return {
      route,
      status: 0,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Verifies a fast-app project end-to-end:
 *   1. `pnpm lint:types` (`tsc --noEmit`)
 *   2. Ephemeral `next dev` server on a free port -> HTTP 200 route checks (always cleaned up via `-pid`)
 *   3. Optional pure-Node CDP render-check (auto-discovers Chromium; gracefully skips if unavailable)
 *   4. Optional `pnpm build` static export check (`packages/app/out/index.html`)
 */
export async function verifyApp(
  projectDir: string,
  options: VerifyAppOptions = {}
): Promise<VerifyAppResult> {
  const env = options.env ?? process.env;
  assertToolchain({ env });

  const resolvedProject = path.resolve(projectDir);
  const appDir = appDirOf(resolvedProject);
  if (!existsSync(path.join(appDir, 'package.json'))) {
    throw new Error(`No fast-app project found at ${appDir}. Run "constructive app init" first.`);
  }
  const revision = await withProjectLock(resolvedProject, async () => readBuildRecord(resolvedProject)?.revision ?? 0);
  const framework = detectAppFramework(appDir);
  const outDirName = detectAppOutDir(appDir);

  const failures: string[] = [];
  const typecheckResult: VerifyAppResult['typecheck'] = { ran: false, ok: true };
  const routeChecks: RouteHttpCheck[] = [];
  let renderResult: RenderCheckResult | undefined;
  const staticBuildResult: VerifyAppResult['staticBuild'] = { ran: false, ok: true };

  if (options.typecheck !== false) {
    typecheckResult.ran = true;
    const tc = await runSubcommand('pnpm', ['run', 'lint:types'], {
      cwd: appDir,
      env,
      timeoutMs: 120_000,
      signal: options.signal
    });
    typecheckResult.ok = tc.code === 0;
    if (!typecheckResult.ok) {
      typecheckResult.output = (tc.stderr || tc.stdout).trim().slice(-2_000);
      failures.push(`Typecheck failed (exit ${tc.code}): ${typecheckResult.output}`);
    }
  }

  if (options.routesCheck !== false) {
    const routes = options.routes?.length ? options.routes : discoverAppRoutes(resolvedProject);
    const server = options.devServer
      ? undefined
      : await startDevServer({ appDir, framework, env, signal: options.signal });
    let url = options.devServer?.url ?? server.url;
    try {
      for (const route of routes) {
        routeChecks.push(await checkRouteHttp(url, route, options.signal));
      }
      if (options.devServer?.restart && routeChecks.some(({ status }) => status === 404)) {
        options.signal?.throwIfAborted();
        url = await options.devServer.restart();
        for (const [index, check] of routeChecks.entries()) {
          if (check.status === 404) {
            routeChecks[index] = await checkRouteHttp(url, check.route, options.signal);
          }
        }
      }
      for (const check of routeChecks) {
        if (!check.ok) {
          failures.push(`Route ${check.route} failed: ${check.error ?? `HTTP ${check.status}`}`);
        }
      }

      if (options.cdpCheck !== false) {
        const chromiumPath = findChromiumPath(env);
        if (!chromiumPath) {
          renderResult = {
            failures: [],
            pages: 0,
            skipped: 'No Chromium binary found on this machine (set CHROMIUM_PATH to enable CDP render checks).'
          };
        } else {
          const checker = createChromiumRenderCheck({
            chromiumPath,
            stateDir: os.tmpdir()
          });
          try {
            renderResult = await checker.check(
              url,
              routeChecks.filter(({ ok }) => ok).map(({ route }) => route),
              options.renderAccount,
              options.signal
            );
            for (const f of renderResult.failures) {
              failures.push(`CDP render failure on ${f.route}: ${f.message}`);
            }
          } finally {
            await checker.dispose();
          }
        }
      }
    } finally {
      await server?.stop();
    }
  }

  if (options.staticBuild) {
    staticBuildResult.ran = true;
    const outDir = path.join(appDir, outDirName);
    const build = await runSubcommand('pnpm', ['run', 'build'], {
      cwd: appDir,
      env,
      timeoutMs: 180_000,
      signal: options.signal
    });
    const hasIndex = existsSync(path.join(outDir, 'index.html'));
    staticBuildResult.ok = build.code === 0 && hasIndex;
    staticBuildResult.outDir = outDir;
    if (!staticBuildResult.ok) {
      staticBuildResult.output =
        build.code !== 0
          ? (build.stderr || build.stdout).trim().slice(-2_000)
          : `Static build succeeded but ${path.join(outDir, 'index.html')} was not produced.`;
      failures.push(`Static build failed: ${staticBuildResult.output}`);
    }
  }

  const recorded = await withProjectLock(resolvedProject, async () =>
    recordBuildVerification(resolvedProject, revision, failures.length === 0 ? 'done' : 'failed')
  );
  if (!recorded) failures.push('App output changed during verification. Run verification again.');

  return {
    ok: failures.length === 0,
    appDir,
    framework,
    typecheck: typecheckResult,
    routes: routeChecks,
    ...(renderResult ? { render: renderResult } : {}),
    staticBuild: staticBuildResult,
    failures
  };
}
