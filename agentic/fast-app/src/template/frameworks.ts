import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const APP_FRAMEWORKS = ['nextjs', 'vite', 'tanstack'] as const;

export type AppFramework = (typeof APP_FRAMEWORKS)[number];

export type FrameworkDescriptor = {
  id: AppFramework;
  displayName: string;
  description: string;
  templatePath: string;
  archiveName: string;
  metaName: string;
  defaultOutDir: string;
  envPrefix: string;
  devCommand(port: number, host: string): [string, string[]];
};

const FRAMEWORK_MAP: Record<AppFramework, FrameworkDescriptor> = {
  nextjs: {
    id: 'nextjs',
    displayName: 'Next.js (App Router)',
    description: 'Next.js 16 App Router static export (out/) with per-route HTML pages',
    templatePath: 'nextjs/app',
    archiveName: 'nextjs-app.tgz',
    metaName: 'nextjs-app.meta.json',
    defaultOutDir: 'out',
    envPrefix: 'NEXT_PUBLIC_',
    devCommand: (port, host) => ['pnpm', ['exec', 'next', 'dev', '--port', String(port), '--hostname', host]]
  },
  vite: {
    id: 'vite',
    displayName: 'Vite + React Router',
    description: 'Vite + React 19 + React Router SPA (dist/) with sub-second builds and per-route static HTML',
    templatePath: 'vite/app',
    archiveName: 'vite-app.tgz',
    metaName: 'vite-app.meta.json',
    defaultOutDir: 'dist',
    envPrefix: 'VITE_',
    devCommand: (port, host) => ['pnpm', ['exec', 'vite', '--port', String(port), '--host', host, '--strictPort']]
  },
  tanstack: {
    id: 'tanstack',
    displayName: 'Vite + TanStack Router',
    description: 'Vite + React 19 + TanStack Router SPA (dist/) with type-safe routes and per-route static HTML',
    templatePath: 'tanstack/app',
    archiveName: 'tanstack-app.tgz',
    metaName: 'tanstack-app.meta.json',
    defaultOutDir: 'dist',
    envPrefix: 'VITE_',
    devCommand: (port, host) => ['pnpm', ['exec', 'vite', '--port', String(port), '--host', host, '--strictPort']]
  }
};

export function isAppFramework(value: unknown): value is AppFramework {
  return typeof value === 'string' && (APP_FRAMEWORKS as readonly string[]).includes(value);
}

export function parseAppFramework(value: string | undefined, fallback: AppFramework = 'nextjs'): AppFramework {
  if (!value || !value.trim()) return fallback;
  const normalized = value.trim().toLowerCase();
  if (isAppFramework(normalized)) return normalized;
  throw new Error(
    `Unsupported app framework "${value}". Supported frameworks: ${APP_FRAMEWORKS.join(', ')}.`
  );
}

export function frameworkDescriptor(framework: AppFramework): FrameworkDescriptor {
  return FRAMEWORK_MAP[framework];
}

export function listAppFrameworks(): FrameworkDescriptor[] {
  return APP_FRAMEWORKS.map((id) => FRAMEWORK_MAP[id]);
}

function readJsonRecord(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Detects the React framework of an initialized `packages/app` directory from
 * `.constructive/compose.json`, `.constructive/template.json`, or `package.json`.
 */
export function detectAppFramework(appDir: string): AppFramework {
  const resolved = path.resolve(appDir);
  const compose = readJsonRecord(path.join(resolved, '.constructive', 'compose.json'));
  if (isAppFramework(compose?.framework)) return compose.framework;

  const template = readJsonRecord(path.join(resolved, '.constructive', 'template.json'));
  if (isAppFramework(template?.framework)) return template.framework;

  const pkg = readJsonRecord(path.join(resolved, 'package.json'));
  const deps = {
    ...(pkg?.dependencies && typeof pkg.dependencies === 'object' ? (pkg.dependencies as Record<string, unknown>) : {}),
    ...(pkg?.devDependencies && typeof pkg.devDependencies === 'object' ? (pkg.devDependencies as Record<string, unknown>) : {})
  };
  if (typeof deps['@tanstack/react-router'] === 'string') return 'tanstack';
  if (typeof deps.next === 'string') return 'nextjs';
  if (typeof deps.vite === 'string') return 'vite';

  return 'nextjs';
}

/**
 * Resolves the static production build output directory name (`out` or `dist`)
 * relative to `appDir`.
 */
export function detectAppOutDir(appDir: string): string {
  const resolved = path.resolve(appDir);
  const compose = readJsonRecord(path.join(resolved, '.constructive', 'compose.json'));
  if (typeof compose?.outDir === 'string' && compose.outDir.trim()) {
    return compose.outDir.trim();
  }
  const template = readJsonRecord(path.join(resolved, '.constructive', 'template.json'));
  if (typeof template?.outDir === 'string' && template.outDir.trim()) {
    return template.outDir.trim();
  }
  return frameworkDescriptor(detectAppFramework(resolved)).defaultOutDir;
}
