import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { AppSpec } from '../app-spec/types';
import { runSubcommand } from '../headless/process';
import { type LiveMetaTable, parseLiveMetaTables } from '../meta/live-meta';
import { detectAppFramework, detectAppOutDir, frameworkDescriptor } from '../template/frameworks';
import { assertToolchain } from '../template/toolchain';
import {
  APP_META_RELATIVE,
  APP_SPEC_RELATIVE,
  appDirOf,
  type AppEndpointsConfig,
  fetchAndSaveLiveMeta,
  saveLiveMeta,
  withProjectLock,
  writeAppEnvLocal,
  writeAppSpecFile,
  writeBuildRecord
} from './project';
import { applyAppSchema, type AppSchemaOptions } from './schema';

export type GenerateAppOptions = {
  endpoints?: AppEndpointsConfig;
  spec?: AppSpec;
  /** Bearer token for `_meta` introspection (optional; anonymous works for public schemas). */
  bearer?: string;
  /** Apply an approved schema plan and use the settled API metadata for generation. */
  schema?: Omit<AppSchemaOptions, 'signal'>;
  /** Without a schema phase, use the existing `packages/app/.constructive/meta.json`. */
  skipMetaFetch?: boolean;
  /** Skip running `pnpm codegen`. */
  skipCodegen?: boolean;
  /** Skip running `pnpm gen:resources`. */
  skipResources?: boolean;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
};

export type GenerateAppResult = {
  appDir: string;
  envFile?: string;
  metaFile?: string;
  specFile?: string;
  tablesDiscovered?: number;
  /** Live `_meta` tables fetched (or loaded from `meta.json`) during generation. */
  metaTables?: LiveMetaTable[];
  codegenRan: boolean;
  resourcesRan: boolean;
  resourcesOutput?: string;
};

/**
 * Generates typed GraphQL SDKs (`pnpm codegen`) and Next.js CRUD screens (`pnpm gen:resources`)
 * inside `<projectDir>/packages/app/` from the live database schema and AppSpec.
 */
export async function generateApp(
  projectDir: string,
  options: GenerateAppOptions = {}
): Promise<GenerateAppResult> {
  const env = options.env ?? process.env;
  assertToolchain({ env });

  const resolvedProject = path.resolve(projectDir);
  const appDir = appDirOf(resolvedProject);
  if (!existsSync(path.join(appDir, 'package.json'))) {
    throw new Error(
      `No fast-app project found at ${appDir}. Run "constructive app init" first.`
    );
  }

  return withProjectLock(resolvedProject, async () => {
    const settled = options.schema
      ? await applyAppSchema({ ...options.schema, signal: options.signal })
      : undefined;
    let envFile: string | undefined;
    if (options.endpoints) {
      envFile = writeAppEnvLocal(resolvedProject, options.endpoints);
    }

    let specFile: string | undefined;
    if (options.spec) {
      specFile = writeAppSpecFile(resolvedProject, options.spec);
    }

    let metaFile: string | undefined;
    let tablesDiscovered: number | undefined;
    let metaTables: LiveMetaTable[] | undefined;
    if (settled || (!options.skipMetaFetch && options.endpoints?.appEndpoint)) {
      const fetched = settled
        ? { ...saveLiveMeta(resolvedProject, settled), allTables: settled }
        : await fetchAndSaveLiveMeta(resolvedProject, {
          dataEndpoint: options.endpoints.appEndpoint,
          bearer: options.bearer
        });
      metaFile = fetched.metaFile;
      tablesDiscovered = fetched.tables.length;
      metaTables = fetched.allTables;
    } else if (existsSync(path.join(appDir, APP_META_RELATIVE))) {
      metaFile = path.join(appDir, APP_META_RELATIVE);
      try {
        metaTables = parseLiveMetaTables(JSON.parse(readFileSync(metaFile, 'utf8')));
      } catch {
        // Leave metaTables undefined if the existing meta.json is unreadable.
      }
    }

    const framework = detectAppFramework(appDir);
    const outDir = detectAppOutDir(appDir);
    const envPrefix = frameworkDescriptor(framework).envPrefix;
    const codegenEnv: NodeJS.ProcessEnv = {
      ...env,
      ...(options.endpoints
        ? {
          CODEGEN_APP_ENDPOINT: options.endpoints.appEndpoint,
          CODEGEN_AUTH_ENDPOINT: options.endpoints.authEndpoint,
          [`${envPrefix}DB_NAME`]: options.endpoints.databaseName,
          [`${envPrefix}APP_ENDPOINT`]: options.endpoints.appEndpoint,
          [`${envPrefix}AUTH_ENDPOINT`]: options.endpoints.authEndpoint
        }
        : {})
    };

    let codegenRan = false;
    if (!options.skipCodegen) {
      const codegen = await runSubcommand('pnpm', ['run', 'codegen'], {
        cwd: appDir,
        env: codegenEnv,
        timeoutMs: 120_000,
        signal: options.signal
      });
      if (codegen.code !== 0) {
        throw new Error(
          `pnpm run codegen failed (exit ${codegen.code}):\n${(codegen.stderr || codegen.stdout).trim()}`
        );
      }
      codegenRan = true;
    }

    let resourcesRan = false;
    let resourcesOutput: string | undefined;
    if (!options.skipResources) {
      const effectiveMeta = path.join(appDir, APP_META_RELATIVE);
      if (!existsSync(effectiveMeta)) {
        throw new Error(
          `Cannot run gen:resources: ${effectiveMeta} is missing. Provide live endpoints or generate meta.json first.`
        );
      }
      const args = ['--silent', 'gen:resources', '--meta', APP_META_RELATIVE];
      const effectiveSpec = path.join(appDir, APP_SPEC_RELATIVE);
      if (existsSync(effectiveSpec)) {
        args.push('--spec', APP_SPEC_RELATIVE);
      }
      const gen = await runSubcommand('pnpm', args, {
        cwd: appDir,
        env: codegenEnv,
        timeoutMs: 120_000,
        signal: options.signal
      });
      if (gen.code !== 0) {
        throw new Error(
          `pnpm run gen:resources failed (exit ${gen.code}):\n${(gen.stderr || gen.stdout).trim()}`
        );
      }
      resourcesRan = true;
      resourcesOutput = gen.stdout.trim();
    }

    writeBuildRecord(resolvedProject, {
      framework,
      outDir,
      ...(options.endpoints?.databaseId ? { databaseId: options.endpoints.databaseId } : {}),
      ...(options.endpoints?.databaseName ? { databaseName: options.endpoints.databaseName } : {}),
      ...(options.spec?.name ? { specName: options.spec.name } : {}),
      steps: { generate: 'done' }
    });

    return {
      appDir,
      ...(envFile ? { envFile } : {}),
      ...(metaFile ? { metaFile } : {}),
      ...(specFile ? { specFile } : {}),
      ...(tablesDiscovered !== undefined ? { tablesDiscovered } : {}),
      ...(metaTables ? { metaTables } : {}),
      codegenRan,
      resourcesRan,
      ...(resourcesOutput ? { resourcesOutput } : {})
    };
  });
}
