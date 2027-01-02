import {
  type ChangeCommand,
  CliError,
  type CommandContext,
  type CommandDefinition,
  ExitCode,
  isCliError,
  type Planned,
  type ReadCommand
} from '@agentic-kit/command';
import {
  appTokenExpiry,
  type ProjectApi,
  provisionBlueprintTool,
  provisionDatabaseTool
} from '@agentic-kit/db-tools';
import {
  APP_FRAMEWORKS,
  appDirOf,
  type AppEndpointsConfig,
  type AppFramework,
  type AppSpec,
  assertToolchain,
  createOriginsBackend,
  deployStaticApp,
  describeCorsFailure,
  detectAppOutDir,
  fetchLiveMeta,
  frameworkDescriptor,
  generateApp,
  initAppProject,
  listAppFrameworks,
  listCuratedBlueprints,
  loadAppSpecSchemaWithSource,
  originOf,
  parseAppFramework,
  pendingSeedRowCount,
  planAppSpec,
  readAppSpecFile,
  writeAppSpecFile,
  readBuildRecord,
  runAppDoctor,
  runSeedStep,
  runSubcommand,
  type SeedStepResult,
  skippedSeedText,
  smokeDeployedSite,
  type SmokeDeployedSiteResult,
  ToolchainError,
  verifyApp,
  writeBuildRecord
} from '@agentic-kit/fast-app';
import {
  type AnyHarnessTool,
  defineHarnessTool,
  failureText,
  type GateDecision,
  type HarnessToolResult,
  requireApproval,
  type ToolFailure
} from '@agentic-kit/harness';
import { appEndpoint, loadAppSession } from '@agentic-kit/session';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';

import type { CliCode } from '../errors';
import {
  activeAccount,
  activeBackend,
  appSignInSteps,
  backendError,
  bindTools,
  boundDatabaseId,
  changeExamples,
  CLI_NAME,
  controlPlane,
  openSession,
  personOnly,
  planAccount,
  refuseRejectedCredential,
  type Session,
  signedOutError,
  type StoredCredentialUse
} from '../session';
import { sdk, sendTyped } from '../typed';
import { afterAppSignIn, boundApp } from './app';
import { readBoundDatabase } from './bound-database';

function okTool(text: string, details?: unknown): HarnessToolResult {
  return { content: [{ type: 'text', text }], details };
}

function failTool(failure: ToolFailure): HarnessToolResult {
  return { content: [{ type: 'text', text: failureText(failure) }], details: undefined, failure };
}

function loadSpecInput(specFlag: string | undefined, cwd: string): unknown {
  if (!specFlag) {
    let existing: unknown;
    try {
      existing = readAppSpecFile(cwd);
    } catch (err) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `Could not read packages/app/.constructive/app-spec.json: ${err instanceof Error ? err.message : String(err)}`,
        hint: `Fix the JSON in packages/app/.constructive/app-spec.json or pass --spec @app-spec.json.`,
        exitCode: ExitCode.usage,
        details: { flag: '--spec' }
      });
    }
    if (!existing) {
      throw new CliError<CliCode>({
        code: 'missing-input',
        message: 'No AppSpec provided and packages/app/.constructive/app-spec.json does not exist.',
        hint: `Pass --spec @app-spec.json or inline JSON, or run "${CLI_NAME} app spec-schema" to inspect the schema.`,
        exitCode: ExitCode.usage,
        details: { flag: '--spec' }
      });
    }
    return existing;
  }
  let raw: string;
  if (specFlag.startsWith('@')) {
    const filePath = specFlag.slice(1);
    if (!filePath) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: 'No file path given after "@" in --spec.',
        hint: 'Pass --spec @app-spec.json or inline JSON.',
        exitCode: ExitCode.usage,
        details: { flag: '--spec' }
      });
    }
    try {
      raw = fs.readFileSync(path.resolve(cwd, filePath), 'utf8');
    } catch (err) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `Could not read AppSpec file "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
        hint: 'Check that the path exists and is a readable JSON file.',
        exitCode: ExitCode.usage,
        details: { flag: '--spec' }
      });
    }
  } else {
    raw = specFlag;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `Could not parse AppSpec JSON: ${err instanceof Error ? err.message : String(err)}`,
      exitCode: ExitCode.usage,
      details: { flag: '--spec' }
    });
  }
}

function resolveFrameworkFromEnv(envValue: string | undefined, fallback: AppFramework): AppFramework {
  try {
    return parseAppFramework(envValue, fallback);
  } catch (err) {
    throw new CliError<CliCode>({
      code: 'invalid-override',
      message: err instanceof Error ? err.message : String(err),
      hint: `Set CONSTRUCTIVE_APP_FRAMEWORK to one of: ${APP_FRAMEWORKS.join(', ')}, or unset it.`,
      exitCode: ExitCode.usage,
      details: { variable: 'CONSTRUCTIVE_APP_FRAMEWORK' }
    });
  }
}

function mapToolchainError(err: unknown): never {
  if (err instanceof ToolchainError) {
    throw new CliError<CliCode>({
      code: 'unsupported',
      message: err.message,
      hint: err.fix,
      exitCode: ExitCode.failure,
      details: { toolchain: err.code }
    });
  }
  throw err;
}

function appEndpointsOf(api: ProjectApi): AppEndpointsConfig {
  return {
    databaseName: api.name,
    databaseId: api.app,
    appEndpoint: appEndpoint(api, 'app'),
    authEndpoint: appEndpoint(api, 'auth'),
    adminEndpoint: api.endpoints.find(({ name }) => name === 'admin')?.url,
    storageEndpoint: api.endpoints.find(({ name }) => name === 'storage')?.url
  };
}

const EmptyInput = z.object({});

const appSpecSchemaCommand: ReadCommand<typeof EmptyInput, { source: string; file?: string; schema: Record<string, unknown> }> = {
  name: 'app spec-schema',
  summary: 'Show the AppSpec JSON Schema for fast-app building',
  description:
    'Returns the AppSpec JSON Schema contract used by app plan and app apply. Reads the project copy when present and falls back to the bundled schema shipped with the CLI.',
  effect: 'read',
  input: EmptyInput,
  examples: [{ command: `${CLI_NAME} app spec-schema`, description: 'Print the AppSpec JSON Schema' }],
  async run(_input, ctx) {
    const loaded = await loadAppSpecSchemaWithSource(ctx.cwd, { env: ctx.env });
    return {
      data: { source: loaded.source, ...(loaded.file ? { file: loaded.file } : {}), schema: loaded.schema },
      text: `AppSpec schema (${loaded.source}${loaded.file ? `: ${loaded.file}` : ''})\n${JSON.stringify(loaded.schema, null, 2)}`,
      next: [
        ctx.next(['app', 'blueprints'], 'List available curated blueprints'),
        ctx.next(['app', 'plan', '--spec', { placeholder: '@app-spec.json' }], 'Validate an AppSpec before applying')
      ]
    };
  }
};

const appBlueprintsCommand: ReadCommand<typeof EmptyInput, { blueprints: ReturnType<typeof listCuratedBlueprints> }> = {
  name: 'app blueprints',
  summary: 'List curated fast-app blueprints',
  description:
    'Lists the curated blueprints shipped with Constructive fast-app (agent, agentic_crm, data_room, fundraise) and the tables each provides.',
  effect: 'read',
  input: EmptyInput,
  examples: [{ command: `${CLI_NAME} app blueprints`, description: 'List curated blueprints' }],
  async run(_input, ctx) {
    const blueprints = listCuratedBlueprints();
    const lines = blueprints.map(
      (bp) => `${bp.slug}\t${bp.displayName}\t${bp.tables.length} tables (${bp.tables.slice(0, 6).join(', ')}${bp.tables.length > 6 ? ', ...' : ''})`
    );
    return {
      data: { blueprints },
      text: lines.join('\n'),
      next: [
        ctx.next(['app', 'spec-schema'], 'Inspect the AppSpec JSON Schema'),
        ctx.next(['app', 'plan', '--spec', { placeholder: '@app-spec.json' }], 'Validate an AppSpec')
      ]
    };
  }
};

const appFrameworksCommand: ReadCommand<
  typeof EmptyInput,
  { frameworks: Array<{ id: AppFramework; displayName: string; description: string; outDir: string; templatePath: string }> }
> = {
  name: 'app frameworks',
  summary: 'List supported React frameworks for fast-app building',
  description:
    'Lists the React frameworks supported by constructive app init and constructive app apply (nextjs, vite, tanstack) along with their static build output directories.',
  effect: 'read',
  input: EmptyInput,
  examples: [{ command: `${CLI_NAME} app frameworks`, description: 'List supported fast-app React frameworks' }],
  async run(_input, ctx) {
    const frameworks = listAppFrameworks().map((fw) => ({
      id: fw.id,
      displayName: fw.displayName,
      description: fw.description,
      outDir: fw.defaultOutDir,
      templatePath: fw.templatePath
    }));
    const lines = frameworks.map((fw) => `${fw.id}\t${fw.displayName}\t${fw.outDir}/\t${fw.description}`);
    return {
      data: { frameworks },
      text: lines.join('\n'),
      next: [
        ctx.next(['app', 'blueprints'], 'List available curated blueprints'),
        ctx.next(['app', 'apply', '--spec', { placeholder: '@app-spec.json' }, '--framework', 'vite'], 'Build a fast-app with Vite + React Router')
      ]
    };
  }
};

const FrameworkSchema = z
  .enum(APP_FRAMEWORKS)
  .optional()
  .describe('React framework to scaffold: nextjs (default), vite (Vite + React Router), or tanstack (Vite + TanStack Router)');

const AppInitInput = z.object({
  framework: FrameworkSchema,
  archive: z.string().optional().describe('Optional local pre-composed template .tgz archive path (otherwise auto-fetched and cached)'),
  sha256: z.string().optional().describe('Expected SHA-256 hex digest of the template archive'),
  template_dir: z.string().optional().describe('Optional local sandbox-templates checkout containing scripts/compose.ts'),
  refresh: z.boolean().optional().describe('Re-fetch the remote template archive instead of using the local cache'),
  no_install: z.boolean().optional().describe('Skip running pnpm install inside packages/app'),
  force: z.boolean().optional().describe('Re-unpack into packages/app even if package.json already exists')
});

type AppInitPlan = Planned & StoredCredentialUse & { projectDir: string; appDir: string; framework: AppFramework };

const appInitCommand: ChangeCommand<
  typeof AppInitInput,
  { projectDir: string; appDir: string; framework: AppFramework; outDir: string; mode: string; source: string; installed: boolean },
  AppInitPlan
> = {
  name: 'app init',
  summary: 'Scaffold a fast-app React project (Next.js, Vite, or TanStack) in packages/app',
  description:
    'Verifies Node.js >= 22.19.0 and pnpm on PATH, then scaffolds a Constructive React fast-app template (nextjs, vite, or tanstack) into packages/app/ and .constructive/. Auto-fetches and caches the template when no local --archive or --template-dir is provided.',
  effect: 'write',
  input: AppInitInput,
  examples: changeExamples('app init --framework vite', { plan: 'Check toolchain and see what will be created' }),
  async plan(input, ctx) {
    try {
      assertToolchain({ env: ctx.env, requirePnpm: !input.no_install || Boolean(input.template_dir || ctx.env.CONSTRUCTIVE_TEMPLATE_DIR) });
    } catch (err) {
      mapToolchainError(err);
    }
    const framework = input.framework ?? resolveFrameworkFromEnv(ctx.env.CONSTRUCTIVE_APP_FRAMEWORK, 'nextjs');
    const fw = frameworkDescriptor(framework);
    const appDir = appDirOf(ctx.cwd);
    const exists = fs.existsSync(path.join(appDir, 'package.json'));
    const lines = [
      exists && !input.force
        ? '= packages/app  already initialized'
        : `+ packages/app  scaffold ${fw.displayName} fast-app template`,
      ...(input.no_install ? [] : ['+ dependencies  run pnpm install in packages/app'])
    ];
    return {
      sendsStoredCredential: false,
      plan: {
        title: `${exists && !input.force ? 'Keep existing' : 'Scaffold'} ${fw.displayName} fast-app project in packages/app/`,
        message: lines.join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      projectDir: ctx.cwd,
      appDir,
      framework
    };
  },
  async apply(input, planned, ctx) {
    try {
      const result = await initAppProject(ctx.cwd, {
        framework: planned.framework,
        archivePath: input.archive,
        expectedSha256: input.sha256,
        templateDir: input.template_dir,
        refreshTemplate: Boolean(input.refresh),
        install: !input.no_install,
        force: Boolean(input.force),
        env: ctx.env,
        signal: ctx.signal
      });
      writeBuildRecord(ctx.cwd, {
        framework: result.framework,
        outDir: result.outDir,
        steps: { init: 'done' }
      });
      return {
        data: {
          projectDir: result.projectDir,
          appDir: result.appDir,
          framework: result.framework,
          outDir: result.outDir,
          mode: result.mode,
          source: result.source,
          installed: result.installed
        },
        text: `Initialized ${frameworkDescriptor(result.framework).displayName} fast-app in ${result.appDir} (${result.mode}${result.installed ? ', dependencies installed' : ''}).`,
        next: [
          ctx.next(['app', 'plan', '--spec', { placeholder: '@app-spec.json' }], 'Validate your AppSpec'),
          ctx.next(['app', 'apply', '--spec', { placeholder: '@app-spec.json' }], 'Provision database, apply schema, and generate screens')
        ]
      };
    } catch (err) {
      mapToolchainError(err);
    }
  }
};

const AppPlanInput = z.object({
  spec: z.string().optional().describe('AppSpec JSON or @path/to/app-spec.json (defaults to packages/app/.constructive/app-spec.json)')
});

const appPlanCommand: ReadCommand<typeof AppPlanInput, { schemaSource: string; summary: Record<string, unknown>; warnings: string[]; blueprintDefinition: Record<string, unknown> }> = {
  name: 'app plan',
  summary: 'Validate an AppSpec and preview its schema plan',
  description:
    'Validates an AppSpec against the AppSpec JSON Schema and reference rules, then translates it into the Constructive blueprint tables and relations without modifying any database or files.',
  effect: 'read',
  input: AppPlanInput,
  examples: [{ command: `${CLI_NAME} app plan --spec @app-spec.json`, description: 'Validate an AppSpec file' }],
  async run(input, ctx) {
    const raw = loadSpecInput(input.spec, ctx.cwd);
    const plan = await planAppSpec(ctx.cwd, raw, { schema: { env: ctx.env } });
    if ('errors' in plan) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `AppSpec validation failed:\n${plan.formattedErrors}`,
        hint: `Inspect the contract with "${CLI_NAME} app spec-schema" and fix the reported paths.`,
        exitCode: ExitCode.usage,
        details: { errors: plan.errors, schemaSource: plan.schemaSource }
      });
    }
    return {
      data: {
        schemaSource: plan.schemaSource,
        summary: plan.summary,
        warnings: plan.warnings,
        blueprintDefinition: plan.blueprintDefinition
      },
      text:
        `AppSpec "${plan.summary.name}" is valid (${plan.summary.backendKind}, schema: ${plan.schemaSource}).\n` +
        `Tables (${plan.summary.tables.length}): ${plan.summary.tables.join(', ')}\n` +
        `Relations: ${plan.summary.relationsCount} | Seed rows: ${plan.summary.seedRows}`,
      next: [
        ctx.next(['app', 'apply', ...(input.spec ? ['--spec', input.spec] : [])], 'Apply this AppSpec end-to-end (provisions DB with static site hosting, schema, and UI)')
      ]
    };
  }
};

const AppApplyInput = z.object({
  spec: z.string().optional().describe('AppSpec JSON or @path/to/app-spec.json (defaults to packages/app/.constructive/app-spec.json)'),
  database_name: z.string().optional().describe('Database name to create if this directory is not bound to one yet'),
  framework: FrameworkSchema,
  archive: z.string().optional().describe('Optional local pre-composed template .tgz archive path when scaffolding packages/app'),
  template_dir: z.string().optional().describe('Optional local sandbox-templates checkout path when scaffolding packages/app'),
  refresh: z.boolean().optional().describe('Re-fetch the remote template archive instead of using the local cache'),
  skip_init: z.boolean().optional().describe('Skip scaffolding packages/app (apply database schema only)'),
  skip_generate: z.boolean().optional().describe('Skip running pnpm codegen and pnpm gen:resources'),
  no_install: z.boolean().optional().describe('Skip pnpm install if scaffolding packages/app')
});

type AppApplyPlan = Planned & {
  specName: string;
  framework: AppFramework;
  willInit: boolean;
  willProvision: boolean;
  databaseName?: string;
  apiEndpoint: string;
  accountUserId?: string;
  tables: string[];
  relationsCount: number;
  blueprintDefinition: Record<string, unknown>;
  spec: Record<string, unknown>;
};

// Longest service subdomain prefix is "storage-" (8 chars); RFC 1035 caps labels at 63 chars.
const MAX_SUBDOMAIN_DB_NAME = 55;
const APP_DATABASE_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

function derivedDatabaseName(baseName: string, cwd: string, userId?: string): string {
  const cleaned = baseName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = cleaned
    ? (/^[a-z]/.test(cleaned) ? cleaned : `app-${cleaned}`)
    : 'app';
  const suffix = createHash('sha256')
    .update(`${userId ?? ''}\0${path.resolve(cwd)}\0${base}`)
    .digest('hex')
    .slice(0, 6);
  const maxBase = Math.max(1, MAX_SUBDOMAIN_DB_NAME - 1 - suffix.length);
  const trimmed = base.slice(0, maxBase).replace(/-+$/, '') || 'app';
  return `${trimmed}-${suffix}`;
}

function suggestedSiteDatabaseName(databaseName: string): string {
  const cleaned = databaseName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = cleaned
    ? (/^[a-z]/.test(cleaned) ? cleaned : `app-${cleaned}`)
    : 'app';
  const suffix = /-site$/i.test(base) ? '-2' : '-site';
  const maxBase = Math.max(1, MAX_SUBDOMAIN_DB_NAME - suffix.length);
  const trimmed = base.slice(0, maxBase).replace(/-+$/, '') || 'app';
  return `${trimmed}${suffix}`;
}

async function assertSiteHostingEnabled(
  modulesEndpoint: string,
  session: Session,
  databaseId: string,
  databaseName: string,
  ctx: CommandContext,
  purpose: 'deploy' | 'apply'
): Promise<void> {
  const cp = controlPlane(session);
  const siteCheck = await sendTyped(
    { endpoint: modulesEndpoint, bearer: cp.bearer },
    sdk.modules.siteSurfaceModule.findMany({
      where: { databaseId: { equalTo: databaseId } },
      select: { id: true }
    })
  );
  if (siteCheck.errors?.length) {
    throw backendError(siteCheck, `Checking static site hosting for "${databaseName}"`, session);
  }
  const nodes = siteCheck.data?.siteSurfaceModules?.nodes;
  if (!Array.isArray(nodes)) {
    throw new CliError<CliCode>({
      code: 'backend-error',
      message: `Could not verify whether database "${databaseName}" has static site hosting enabled: the modules plane returned no site hosting module list.`,
      hint: 'Check backend connectivity and permissions, then retry.',
      exitCode: ExitCode.failure,
      retryable: true,
      next: [ctx.next(['status'], 'Check backend connectivity and account status')]
    });
  }
  if (nodes.length > 0) return;
  const nextName = suggestedSiteDatabaseName(databaseName);
  throw new CliError<CliCode>({
    code: 'unsupported',
    message:
      purpose === 'apply'
        ? `Bound database "${databaseName}" does not have static site hosting enabled, so apps built on it cannot be deployed with "${CLI_NAME} app deploy".`
        : `Database "${databaseName}" does not have static site hosting enabled.`,
    hint:
      purpose === 'apply'
        ? `Rebind this directory to a new site-enabled database with "${CLI_NAME} db recreate ${nextName} --with-site" (use a new name — "${databaseName}" stays on the backend), or run "${CLI_NAME} app apply" in an unbound directory so it provisions one automatically.`
        : `Rebind this directory to a new site-enabled database with "${CLI_NAME} db recreate ${nextName} --with-site" (use a new name — "${databaseName}" stays on the backend), or bind a new directory and run "${CLI_NAME} app apply".`,
    exitCode: ExitCode.failure,
    next: [
      ctx.next(
        ['db', 'recreate', nextName, '--with-site'],
        'Bind this directory to a new database with static site hosting enabled'
      )
    ]
  });
}

function appSignedOutForDeploy(
  ctx: CommandContext,
  databaseName: string,
  email: string | undefined,
  expired: boolean
): CliError {
  return new CliError<CliCode>({
    code: 'app-signed-out',
    message: expired
      ? `The app owner sign-in for "${databaseName}" has expired. Deploying the site requires a fresh app owner sign-in.`
      : `Deploying the site for "${databaseName}" requires an app owner sign-in.`,
    hint: `Sign in to the app as its owner first ("${CLI_NAME} app login --email <email>" for password accounts, or "${CLI_NAME} app login --browser" for Google/SSO accounts), then re-run "${CLI_NAME} app deploy".`,
    exitCode: ExitCode.signInRequired,
    userActionRequired: true,
    next: appSignInSteps(
      ctx,
      email,
      `Sign in to app ${databaseName} as its owner with email and password`,
      `Or sign in to app ${databaseName} as its owner through your browser (for Google/SSO accounts)`
    )
  });
}

function appSignedOutForSeed(
  ctx: CommandContext,
  databaseName: string,
  email: string | undefined,
  expired: boolean
): CliError {
  return new CliError<CliCode>({
    code: 'app-signed-out',
    message: expired
      ? `The app owner sign-in for "${databaseName}" has expired. Seeding sample rows requires a fresh app owner sign-in.`
      : `Seeding sample rows for "${databaseName}" requires an app owner sign-in.`,
    hint: `Sign in to the app as its owner first ("${CLI_NAME} app login --email <email>" for password accounts, or "${CLI_NAME} app login --browser" for Google/SSO accounts), then re-run "${CLI_NAME} app seed".`,
    exitCode: ExitCode.signInRequired,
    userActionRequired: true,
    next: [
      ...appSignInSteps(
        ctx,
        email,
        `Sign in to app ${databaseName} as its owner with email and password`,
        `Or sign in to app ${databaseName} as its owner through your browser (for Google/SSO accounts)`
      ),
      ctx.next(['app', 'seed'], 'Insert AppSpec sample rows into the database', { drop: ['--as'] })
    ]
  });
}

const appApplyCommand: ChangeCommand<typeof AppApplyInput, Record<string, unknown>, AppApplyPlan> = {
  name: 'app apply',
  summary: 'Build a full Constructive fast-app end-to-end from an AppSpec',
  description:
    'Validates an AppSpec, scaffolds packages/app/ if needed, provisions a database with static site hosting enabled (or reuses the bound database), applies the schema blueprint, inserts spec.seed sample rows when an app owner sign-in is stored, and runs codegen + resource UI generation.',
  effect: 'write',
  input: AppApplyInput,
  examples: changeExamples('app apply --spec @app-spec.json', { plan: 'Preview database, schema, and UI generation steps' }),
  async plan(input, ctx) {
    const raw = loadSpecInput(input.spec, ctx.cwd);
    const plan = await planAppSpec(ctx.cwd, raw, { schema: { env: ctx.env } });
    if ('errors' in plan) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `AppSpec validation failed:\n${plan.formattedErrors}`,
        hint: `Inspect the contract with "${CLI_NAME} app spec-schema" and fix the reported paths.`,
        exitCode: ExitCode.usage,
        details: { errors: plan.errors }
      });
    }

    const appExists = fs.existsSync(path.join(appDirOf(ctx.cwd), 'package.json'));
    const willInit = !appExists && !input.skip_init;
    if (!input.skip_generate || willInit) {
      try {
        assertToolchain({ env: ctx.env });
      } catch (err) {
        mapToolchainError(err);
      }
    }

    let session = await openSession(ctx);
    const plane = controlPlane(session);
    const bound = await boundDatabaseId(ctx.cwd, session);
    if (bound.status === 'invalid') {
      throw new CliError<CliCode>({
        code: 'invalid-binding',
        message: bound.problem,
        hint: `Fix or remove .constructive/project.json, or rebind with "${CLI_NAME} db use <name-or-id>".`,
        exitCode: ExitCode.usage
      });
    }
    const hasDb = bound.status === 'valid';
    if (hasDb) {
      session = await refuseRejectedCredential(ctx);
      const backend = activeBackend(session);
      if (backend) {
        const db = await readBoundDatabase(ctx);
        await assertSiteHostingEnabled(backend.modulesEndpoint, session, db.id, db.name, ctx, 'apply');
      }
    }
    let dbName: string;
    if (input.database_name !== undefined) {
      const explicitName = input.database_name.trim();
      if (explicitName.length < 3 || explicitName.length > MAX_SUBDOMAIN_DB_NAME || !APP_DATABASE_NAME_PATTERN.test(explicitName)) {
        throw new CliError<CliCode>({
          code: 'invalid-input',
          message: `--database-name "${explicitName}" must be 3–${MAX_SUBDOMAIN_DB_NAME} characters, start with a letter, and contain only letters, digits, hyphens, or underscores.`,
          hint: 'Pass a valid database name with --database-name <name>, or omit --database-name to derive one automatically.',
          exitCode: ExitCode.usage,
          details: { flag: '--database-name' }
        });
      }
      dbName = explicitName;
    } else {
      dbName = derivedDatabaseName(plan.blueprintDefinition.name, ctx.cwd, activeAccount(session)?.userId);
    }

    const framework = input.framework ?? resolveFrameworkFromEnv(ctx.env.CONSTRUCTIVE_APP_FRAMEWORK, 'nextjs');
    const fw = frameworkDescriptor(framework);
    const lines: string[] = [];
    if (willInit) lines.push(`+ packages/app  scaffold ${fw.displayName} fast-app template`);
    if (!hasDb) {
      lines.push(`+ database  provision "${dbName}" with static site hosting enabled`);
    } else {
      lines.push(`= database  reuse bound database (${bound.value})`);
    }
    lines.push(`+ schema  apply ${plan.summary.tables.length} tables and ${plan.summary.relationsCount} relations`);
    if (!input.skip_generate) {
      lines.push('~ codegen & UI  fetch _meta, run codegen + gen:resources');
    }
    const seedTables = Object.entries(plan.spec.seed ?? {}).filter(([, rows]) => Array.isArray(rows) && rows.length > 0);
    if (seedTables.length > 0) {
      const seedRowTotal = seedTables.reduce((sum, [, rows]) => sum + rows.length, 0);
      lines.push(`+ seed  insert up to ${seedRowTotal} sample rows across ${seedTables.length} tables (requires app login)`);
    }

    return {
      plan: {
        title: `Build fast-app "${plan.summary.name}"`,
        message: lines.join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd, apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      specName: plan.summary.name,
      framework,
      willInit,
      willProvision: !hasDb,
      databaseName: dbName,
      apiEndpoint: plane.endpoint,
      accountUserId: activeAccount(session)?.userId,
      tables: plan.summary.tables,
      relationsCount: plan.summary.relationsCount,
      blueprintDefinition: plan.blueprintDefinition,
      spec: plan.spec as unknown as Record<string, unknown>
    };
  },
  async apply(input, planned, ctx) {
    const session = await openSession(ctx);
    const plane = controlPlane(session);
    if (plane.endpoint !== planned.apiEndpoint || activeAccount(session)?.userId !== planned.accountUserId) {
      throw new CliError<CliCode>({
        code: 'plan-changed',
        message: 'The active backend or signed-in account changed after this plan was created.',
        hint: 'Re-run with --dry-run to generate a new plan for the current backend and account.',
        exitCode: ExitCode.approvalRequired
      });
    }
    bindTools(session);
    const backend = activeBackend(session);
    if (!backend) throw signedOutError(session);

    let initResult: Awaited<ReturnType<typeof initAppProject>> | undefined;
    if (planned.willInit) {
      try {
        initResult = await initAppProject(ctx.cwd, {
          framework: planned.framework,
          archivePath: input.archive,
          templateDir: input.template_dir,
          refreshTemplate: Boolean(input.refresh),
          install: !input.no_install,
          env: ctx.env,
          signal: ctx.signal
        });
        writeBuildRecord(ctx.cwd, {
          framework: initResult.framework,
          outDir: initResult.outDir,
          steps: { init: 'done' }
        });
      } catch (err) {
        mapToolchainError(err);
      }
    }

    let databaseId: string | undefined;
    let databaseName: string | undefined;
    if (planned.willProvision) {
      const provRes = await provisionDatabaseTool.execute(
        { database_name: planned.databaseName, with_site: true },
        { cwd: ctx.cwd, signal: ctx.signal }
      );
      if (provRes.failure) {
        const isNameCollision = provRes.failure.code === 'name-taken' || provRes.failure.code === 'invalid-input';
        // A database of this account holds the name, which it can bind.
        const held = (provRes.failure.context?.heldBy as { databaseName?: unknown } | undefined)?.databaseName;
        const heldName = provRes.failure.code === 'name-taken' && typeof held === 'string' ? held : undefined;
        // The name may be held by a database this account requested a moment ago: the tool says to wait on it.
        const sameNameAgain = provRes.failure.calls?.some((call) => call.input.database_name === planned.databaseName) === true;
        // Another name comes before binding the database that holds this one: app apply needs site hosting, which a
        // database made for something else may not have.
        const collisionNext = isNameCollision
          ? [
            ...(sameNameAgain ? [ctx.followUp([], { why: 'Run app apply again in a minute with the same database name, to find the database requested earlier', drop: ['approve', 'yes'] })] : []),
            ctx.followUp(['--database-name', { placeholder: 'new-name' }], {
              why: 'Retry app apply with a different database name',
              drop: ['approve', 'yes', 'database-name']
            }),
            ...(heldName ? [ctx.next(['db', 'use', heldName], 'Bind this directory to the database of yours that has this name, if it was made for this app, then run app apply again')] : [])
          ]
          : undefined;
        throw new CliError<CliCode>({
          code: provRes.failure.code,
          message: provRes.failure.message,
          hint: provRes.failure.code !== 'name-taken' || sameNameAgain
            ? provRes.failure.hint
            : heldName
              ? 'Choose an unused database name and re-run with --database-name <new-name>, or bind this directory to that database, if it was made for this app, and re-run.'
              : 'Choose an unused database name and re-run with --database-name <new-name>.',
          exitCode: provRes.failure.code === 'invalid-input' ? ExitCode.usage : ExitCode.failure,
          ...(collisionNext ? { next: collisionNext } : {})
        });
      }
      const provDetails = provRes.details as { databaseId?: string; databaseName?: string } | undefined;
      databaseId = provDetails?.databaseId;
      databaseName = provDetails?.databaseName ?? planned.databaseName;
      writeBuildRecord(ctx.cwd, { databaseId, databaseName, steps: { provision: 'done' } });
    } else {
      const bound = await readBoundDatabase(ctx);
      databaseId = bound.id;
      databaseName = bound.name;
      await assertSiteHostingEnabled(backend.modulesEndpoint, session, databaseId, databaseName, ctx, 'apply');
    }

    const {
      name: bpName,
      display_name: _bpDisplayName,
      description: bpDescription,
      ...rawDefinition
    } = planned.blueprintDefinition as Record<string, unknown>;
    const cleanDefinition: Record<string, unknown> = {
      tables: rawDefinition.tables,
      ...(Array.isArray(rawDefinition.relations) && rawDefinition.relations.length > 0
        ? { relations: rawDefinition.relations }
        : {}),
      ...(Array.isArray(rawDefinition.storage) && rawDefinition.storage.length > 0
        ? { storage: rawDefinition.storage }
        : {}),
      ...(Array.isArray(rawDefinition.entity_types) && rawDefinition.entity_types.length > 0
        ? { entity_types: rawDefinition.entity_types }
        : {})
    };
    const bpRes = await provisionBlueprintTool.execute(
      {
        name: String(bpName || 'app'),
        description: String(bpDescription || planned.specName),
        definition: cleanDefinition as never
      },
      { cwd: ctx.cwd, signal: ctx.signal }
    );
    if (bpRes.failure) {
      throw new CliError<CliCode>({
        code: bpRes.failure.code,
        message: bpRes.failure.message,
        hint: bpRes.failure.hint,
        exitCode: ExitCode.failure
      });
    }
    const existingBuild = readBuildRecord(ctx.cwd);
    const sameDatabase = existingBuild?.databaseId === databaseId;
    const priorSeeded = sameDatabase ? (existingBuild?.seeded ?? {}) : {};
    writeBuildRecord(ctx.cwd, {
      databaseId,
      databaseName,
      specName: planned.specName,
      ...(sameDatabase ? {} : { seeded: {} }),
      steps: { schema: 'done' }
    });

    const endpoints = databaseId ? appEndpointsOf((await readBoundDatabase(ctx)).api) : undefined;
    const rawAppSignIn = !session.agent && session.context && databaseId
      ? loadAppSession(session.store, session.context, databaseId)
      : null;
    const appSignIn = rawAppSignIn && appTokenExpiry(rawAppSignIn.accessTokenExpiresAt).usable
      ? rawAppSignIn
      : null;

    let generated: Awaited<ReturnType<typeof generateApp>> | undefined;
    if (!input.skip_generate && endpoints && fs.existsSync(path.join(appDirOf(ctx.cwd), 'package.json'))) {
      generated = await generateApp(ctx.cwd, {
        endpoints,
        spec: planned.spec as never,
        bearer: appSignIn?.accessToken,
        env: ctx.env,
        signal: ctx.signal
      });
    } else {
      writeAppSpecFile(ctx.cwd, planned.spec as unknown as AppSpec);
    }

    const appSpec = planned.spec as unknown as AppSpec;
    const hasSeedRows = Object.values(appSpec.seed ?? {}).some((rows) => Array.isArray(rows) && rows.length > 0);
    const remainingSeedRows = pendingSeedRowCount(appSpec, priorSeeded);
    let seedData: 'pending' | { status: 'done'; inserted: number; tables: string[]; skipped: SeedStepResult['skipped'] } | undefined;
    let seedText = '';
    const warnings: string[] = [];

    if (hasSeedRows && remainingSeedRows === 0) {
      writeBuildRecord(ctx.cwd, { steps: { seed: 'done' } });
      seedData = { status: 'done', inserted: 0, tables: [], skipped: [] };
    } else if (remainingSeedRows > 0) {
      if (!appSignIn || !endpoints) {
        writeBuildRecord(ctx.cwd, { steps: { seed: 'pending' } });
        seedData = 'pending';
        seedText = ` Seed: pending (run "${CLI_NAME} app login" then "${CLI_NAME} app seed").`;
      } else {
        try {
          const metaTables = generated?.metaTables
            ?? await fetchLiveMeta(endpoints.appEndpoint, appSignIn.accessToken);
          const seedResult = await runSeedStep({
            spec: appSpec,
            tables: metaTables,
            session: {
              endpoint: endpoints.appEndpoint,
              token: appSignIn.accessToken,
              userId: appSignIn.userId
            },
            seeded: priorSeeded,
            signal: ctx.signal,
            onSkipped: (_skipped, ids) => {
              writeBuildRecord(ctx.cwd, { seeded: ids });
            },
            onLevel: (_landed, ids) => {
              writeBuildRecord(ctx.cwd, { seeded: ids });
            }
          });
          writeBuildRecord(ctx.cwd, {
            seeded: seedResult.ids,
            steps: { seed: 'done' }
          });
          seedData = {
            status: 'done',
            inserted: seedResult.inserted,
            tables: seedResult.seeded,
            skipped: seedResult.skipped
          };
          if (seedResult.inserted > 0) {
            seedText = ` Seeded ${seedResult.inserted} rows across ${seedResult.seeded.length} tables.`;
          }
          if (seedResult.skipped.length > 0) {
            warnings.push(skippedSeedText(seedResult.skipped));
          }
        } catch (err) {
          writeBuildRecord(ctx.cwd, { steps: { seed: 'failed' } });
          throw new CliError<CliCode>({
            code: 'backend-error',
            message: err instanceof Error ? err.message : String(err),
            hint: `Fix the seed data or re-run "${CLI_NAME} app seed" to resume from already-landed rows.`,
            exitCode: ExitCode.failure
          });
        }
      }
    }

    const postSignInSteps = seedData === 'pending'
      ? [
        ctx.next(['app', 'seed'], 'Insert AppSpec sample rows into the database', { drop: ['--as'] }),
        ctx.next(['app', 'deploy'], 'Build static bundle and publish live to Constructive static hosting', { drop: ['--as'] })
      ]
      : [
        ctx.next(['app', 'deploy'], 'Build static bundle and publish live to Constructive static hosting')
      ];
    const signInAndAfter = seedData === 'pending' && session.agent
      ? [
        ...appSignInSteps(
          ctx,
          activeAccount(session)?.email,
          `Sign in to app ${databaseName} as its owner with email and password`,
          `Or sign in to app ${databaseName} as its owner through your browser (for Google/SSO accounts)`
        ),
        ...postSignInSteps
      ]
      : await afterAppSignIn(ctx, postSignInSteps);

    return {
      data: {
        specName: planned.specName,
        database: { id: databaseId, name: databaseName, siteHosting: planned.willProvision ? true : undefined },
        tables: planned.tables,
        ...(initResult ? { init: { mode: initResult.mode, framework: initResult.framework, outDir: initResult.outDir, appDir: initResult.appDir } } : {}),
        ...(generated ? { generated: { tablesDiscovered: generated.tablesDiscovered, codegenRan: generated.codegenRan, resourcesRan: generated.resourcesRan } } : {}),
        ...(seedData !== undefined ? { seed: seedData } : {})
      },
      text:
        `Built fast-app "${planned.specName}" on database ${databaseName} (${planned.tables.length} tables).` +
        (generated ? ` Codegen and resource screens generated in ${generated.appDir}.` : '') +
        seedText,
      ...(warnings.length > 0 ? { warnings } : {}),
      next: [
        ...(seedData === 'pending' ? signInAndAfter : []),
        ctx.next(['app', 'verify'], 'Typecheck and verify rendered routes locally'),
        ...(seedData === 'pending' ? [] : signInAndAfter)
      ]
    };
  }
};

const AppSeedInput = z.object({
  spec: z.string().optional().describe('AppSpec JSON string or @path/to/app-spec.json (defaults to packages/app/.constructive/app-spec.json)')
});

type AppSeedPlan = Planned & {
  specName: string;
  databaseId: string;
  databaseName: string;
  pendingRows: number;
  spec: AppSpec;
};

const appSeedCommand: ChangeCommand<typeof AppSeedInput, Record<string, unknown>, AppSeedPlan> = {
  name: 'app seed',
  summary: 'Insert AppSpec sample rows into the bound database',
  description:
    'Runs only the seed phase of an AppSpec against the bound database using your app owner sign-in ("constructive app login"). Skips tables that already hold rows and records landed row IDs in .constructive/build.json so re-runs never double-insert.',
  effect: 'write',
  input: AppSeedInput,
  examples: changeExamples('app seed', { plan: 'Preview sample rows to insert into the bound database' }),
  async plan(input, ctx) {
    personOnly(ctx, 'app seed', 'inserts sample rows using your app owner sign-in, which an agent cannot use');
    const session = await refuseRejectedCredential(ctx);
    const app = await boundApp(session, ctx);
    if (!app.signIn || !appTokenExpiry(app.signIn.accessTokenExpiresAt).usable) {
      throw appSignedOutForSeed(ctx, app.database.name, activeAccount(session)?.email, Boolean(app.signIn));
    }

    const raw = loadSpecInput(input.spec, ctx.cwd);
    const plan = await planAppSpec(ctx.cwd, raw, { schema: { env: ctx.env } });
    if ('errors' in plan) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `AppSpec validation failed:\n${plan.formattedErrors}`,
        hint: `Inspect the contract with "${CLI_NAME} app spec-schema" and fix the reported paths.`,
        exitCode: ExitCode.usage,
        details: { errors: plan.errors }
      });
    }

    const existingBuild = readBuildRecord(ctx.cwd);
    const priorSeeded = existingBuild?.databaseId === app.database.id ? (existingBuild?.seeded ?? {}) : {};
    const pendingRows = pendingSeedRowCount(plan.spec, priorSeeded);
    const seedTableCount = Object.entries(plan.spec.seed ?? {}).filter(
      ([, rows]) => Array.isArray(rows) && rows.length > 0
    ).length;

    const message = pendingRows > 0
      ? `+ seed  insert up to ${pendingRows} sample rows across ${seedTableCount} tables on ${app.database.name}`
      : `= seed  no unseeded sample rows remaining for "${plan.summary.name}" on ${app.database.name}`;

    return {
      plan: {
        title: `Seed sample rows for "${plan.summary.name}"`,
        message,
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      specName: plan.summary.name,
      databaseId: app.database.id,
      databaseName: app.database.name,
      pendingRows,
      spec: plan.spec
    };
  },
  async apply(_input, planned, ctx) {
    personOnly(ctx, 'app seed', 'inserts sample rows using your app owner sign-in, which an agent cannot use');
    const session = await openSession(ctx);
    const app = await boundApp(session, ctx);
    if (!app.signIn || !appTokenExpiry(app.signIn.accessTokenExpiresAt).usable) {
      throw appSignedOutForSeed(ctx, app.database.name, activeAccount(session)?.email, Boolean(app.signIn));
    }

    const existingBuild = readBuildRecord(ctx.cwd);
    const priorSeeded = existingBuild?.databaseId === app.database.id ? (existingBuild?.seeded ?? {}) : {};
    if (pendingSeedRowCount(planned.spec, priorSeeded) === 0) {
      writeBuildRecord(ctx.cwd, {
        databaseId: app.database.id,
        databaseName: app.database.name,
        specName: planned.specName,
        steps: { seed: 'done' }
      });
      return {
        data: {
          specName: planned.specName,
          database: { id: app.database.id, name: app.database.name },
          status: 'done',
          inserted: 0,
          requests: 0,
          tables: [],
          skipped: []
        },
        text: `No unseeded sample rows remaining for "${planned.specName}" on ${app.database.name}.`,
        next: [ctx.next(['app', 'verify'], 'Typecheck and verify rendered routes locally')]
      };
    }

    const endpoints = appEndpointsOf(app.api);
    try {
      const metaTables = await fetchLiveMeta(endpoints.appEndpoint, app.signIn.accessToken);
      const seedResult = await runSeedStep({
        spec: planned.spec,
        tables: metaTables,
        session: {
          endpoint: endpoints.appEndpoint,
          token: app.signIn.accessToken,
          userId: app.signIn.userId
        },
        seeded: priorSeeded,
        signal: ctx.signal,
        onSkipped: (_skipped, ids) => {
          writeBuildRecord(ctx.cwd, {
            databaseId: app.database.id,
            databaseName: app.database.name,
            seeded: ids
          });
        },
        onLevel: (_landed, ids) => {
          writeBuildRecord(ctx.cwd, {
            databaseId: app.database.id,
            databaseName: app.database.name,
            seeded: ids
          });
        }
      });
      writeBuildRecord(ctx.cwd, {
        databaseId: app.database.id,
        databaseName: app.database.name,
        specName: planned.specName,
        seeded: seedResult.ids,
        steps: { seed: 'done' }
      });

      const warnings = seedResult.skipped.length > 0 ? [skippedSeedText(seedResult.skipped)] : undefined;
      return {
        data: {
          specName: planned.specName,
          database: { id: app.database.id, name: app.database.name },
          status: 'done',
          inserted: seedResult.inserted,
          requests: seedResult.requests,
          tables: seedResult.seeded,
          skipped: seedResult.skipped
        },
        text: seedResult.inserted > 0
          ? `Seeded ${seedResult.inserted} rows across ${seedResult.seeded.length} tables on ${app.database.name}.`
          : `No sample rows inserted on ${app.database.name}.`,
        ...(warnings ? { warnings } : {}),
        next: [ctx.next(['app', 'verify'], 'Typecheck and verify rendered routes locally')]
      };
    } catch (err) {
      writeBuildRecord(ctx.cwd, { steps: { seed: 'failed' } });
      throw new CliError<CliCode>({
        code: 'backend-error',
        message: err instanceof Error ? err.message : String(err),
        hint: `Fix the seed data or re-run "${CLI_NAME} app seed" to resume from already-landed rows.`,
        exitCode: ExitCode.failure
      });
    }
  }
};

const AppGenerateInput = z.object({
  skip_meta: z.boolean().optional().describe('Use existing packages/app/.constructive/meta.json instead of fetching live _meta'),
  skip_codegen: z.boolean().optional().describe('Skip running pnpm run codegen'),
  skip_resources: z.boolean().optional().describe('Skip running pnpm run gen:resources')
});

type AppGeneratePlan = Planned & { databaseName: string };

const appGenerateCommand: ChangeCommand<typeof AppGenerateInput, Record<string, unknown>, AppGeneratePlan> = {
  name: 'app generate',
  summary: 'Generate typed GraphQL SDK and React resource screens from live schema',
  description:
    'Uses the bound database endpoints to fetch live _meta into packages/app/.constructive/meta.json and runs pnpm codegen + pnpm gen:resources.',
  effect: 'write',
  input: AppGenerateInput,
  examples: changeExamples('app generate', { plan: 'Preview codegen and UI generation' }),
  async plan(_input, ctx) {
    try {
      assertToolchain({ env: ctx.env });
    } catch (err) {
      mapToolchainError(err);
    }
    const db = await readBoundDatabase(ctx);
    return {
      plan: {
        title: `Generate GraphQL SDK and React screens for ${db.name}`,
        message: [
          '~ SDK & screens  pnpm codegen + pnpm gen:resources'
        ].join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      databaseName: db.name
    };
  },
  async apply(input, _planned, ctx) {
    const session = await openSession(ctx);
    const backend = activeBackend(session);
    if (!backend) throw signedOutError(session);
    const db = await readBoundDatabase(ctx);
    const endpoints = appEndpointsOf(db.api);
    const appSignIn = !session.agent && session.context ? loadAppSession(session.store, session.context, db.id) : null;
    const res = await generateApp(ctx.cwd, {
      endpoints,
      bearer: appSignIn?.accessToken,
      skipMetaFetch: Boolean(input.skip_meta),
      skipCodegen: Boolean(input.skip_codegen),
      skipResources: Boolean(input.skip_resources),
      env: ctx.env,
      signal: ctx.signal
    });
    return {
      data: res as unknown as Record<string, unknown>,
      text: `Generated app code for ${db.name} in ${res.appDir} (${res.tablesDiscovered ?? 0} _meta tables).`,
      next: [
        ctx.next(['app', 'verify'], 'Typecheck and verify routes locally'),
        ...(await afterAppSignIn(ctx, [
          ctx.next(['app', 'deploy'], 'Build static bundle and deploy live')
        ]))
      ]
    };
  }
};

const AppVerifyInput = z.object({
  route: z.array(z.string()).optional().describe('Specific route paths to verify (defaults to all static routes discovered for the app framework)'),
  skip_typecheck: z.boolean().optional().describe('Skip running tsc --noEmit'),
  skip_routes: z.boolean().optional().describe('Skip starting the ephemeral dev server and route checks'),
  skip_cdp: z.boolean().optional().describe('Skip headless Chromium CDP render checks'),
  build: z.boolean().optional().describe('Also run pnpm build and verify static index.html output (out/ or dist/)')
});

const appVerifyCommand: ReadCommand<typeof AppVerifyInput, Record<string, unknown>> = {
  name: 'app verify',
  summary: 'Typecheck, render-check, and optionally static-build the fast-app',
  description:
    'Runs tsc --noEmit, starts an ephemeral dev server (Next.js or Vite) on a free port, checks HTTP 200 and error boundaries on every static route, runs pure-Node CDP rendering checks when Chromium is installed, and tears down all child processes cleanly.',
  effect: 'read',
  input: AppVerifyInput,
  examples: [
    { command: `${CLI_NAME} app verify`, description: 'Typecheck and verify all routes' },
    { command: `${CLI_NAME} app verify --build`, description: 'Also verify static production build output' }
  ],
  async run(input, ctx) {
    let renderAccount: { userId: string; token: string; expiresAt: number } | null = null;
    try {
      const session = await openSession(ctx);
      const bound = await boundDatabaseId(ctx.cwd, session);
      const dbId = bound.status === 'valid' ? bound.value : undefined;
      const appSignIn = !session.agent && session.context && dbId ? loadAppSession(session.store, session.context, dbId) : null;
      if (appSignIn) {
        renderAccount = {
          userId: appSignIn.userId,
          token: appSignIn.accessToken,
          expiresAt: appSignIn.accessTokenExpiresAt
            ? Date.parse(appSignIn.accessTokenExpiresAt)
            : Date.now() + 3_600_000
        };
      }
    } catch {
      // Unauthenticated local verify still checks typecheck, HTTP 200, and unauth routes.
    }

    const appDir = appDirOf(ctx.cwd);
    if (!fs.existsSync(path.join(appDir, 'package.json'))) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `No fast-app project found in ${appDir} (missing package.json).`,
        hint: `Run "${CLI_NAME} app init" or "${CLI_NAME} app apply --spec @app-spec.json" first.`,
        exitCode: ExitCode.usage
      });
    }

    let result: Awaited<ReturnType<typeof verifyApp>>;
    try {
      result = await verifyApp(ctx.cwd, {
        routes: input.route,
        renderAccount,
        typecheck: !input.skip_typecheck,
        routesCheck: !input.skip_routes,
        cdpCheck: !input.skip_cdp,
        staticBuild: Boolean(input.build),
        env: ctx.env,
        signal: ctx.signal
      });
    } catch (err) {
      mapToolchainError(err);
    }

    if (!result.ok) {
      throw new CliError<CliCode>({
        code: 'unverified',
        message: `Fast-app verification failed (${result.failures.length} issue(s)):\n- ${result.failures.join('\n- ')}`,
        exitCode: ExitCode.failure,
        details: result as unknown as Record<string, unknown>
      });
    }

    const routeSummary = result.routes.map((r) => `${r.route} (${r.status})`).join(', ');
    const cdpNote = result.render?.skipped
      ? `CDP skipped: ${result.render.skipped}`
      : result.render
        ? `CDP checked ${result.render.pages} page(s), 0 failures`
        : 'CDP disabled';
    const warnings =
      renderAccount === null && result.render && !result.render.skipped
        ? [
          `CDP verified unauthenticated routes only (no app owner sign-in found). Run \`${CLI_NAME} app login --email <email>\` (or \`${CLI_NAME} app login --browser\` for Google/SSO accounts) to verify authenticated screens and enable \`${CLI_NAME} app deploy\`.`
        ]
        : undefined;
    const rawDeploySteps = [
      ctx.next(
        result.staticBuild.ran ? ['app', 'deploy', '--skip-build'] : ['app', 'deploy'],
        'Publish the verified static app live'
      )
    ];
    let deploySteps = rawDeploySteps;
    try {
      deploySteps = await afterAppSignIn(ctx, rawDeploySteps);
    } catch {
      // Preserve successful local verification if the context/session lookup fails.
    }
    return {
      data: result as unknown as Record<string, unknown>,
      text:
        `Verification passed in ${result.appDir}.\n` +
        `Typecheck: ${result.typecheck.ran ? 'ok' : 'skipped'} | Routes: ${routeSummary || 'skipped'} | ${cdpNote}` +
        (result.staticBuild.ran ? ` | Static build: ok (${result.staticBuild.outDir})` : ''),
      ...(warnings ? { warnings } : {}),
      next: [
        ...deploySteps,
        ctx.next(['app', 'doctor'], 'Verify CORS and storage allowed origins')
      ]
    };
  }
};

const AppDoctorInput = z.object({
  preview: z.string().optional().describe('Local dev/preview origin to check and allow (e.g. https://preview.example.com)'),
  site: z.string().optional().describe('Deployed site origin to check and allow (defaults to last deployed siteUrl)'),
  dashboard: z.string().optional().describe('Platform dashboard origin to keep listed on storage buckets'),
  check_only: z.boolean().optional().describe('Probe CORS without writing changes to the backend')
});

type AppDoctorPlan = Planned & { databaseName: string; checkOnly: boolean };

const appDoctorCommand: ChangeCommand<typeof AppDoctorInput, Record<string, unknown>, AppDoctorPlan> = {
  name: 'app doctor',
  summary: 'Check and repair app CORS and storage allowed origins',
  description:
    'Probes browser CORS preflight against the bound database api, auth, and admin endpoints, additively updates cors_settings and storage_module allowed_origins, and refreshes the GraphQL server cache.',
  effect: 'write',
  input: AppDoctorInput,
  examples: changeExamples('app doctor --site https://app.example.com', { plan: 'Check CORS origins to inspect or repair' }),
  async plan(input, ctx) {
    const db = await readBoundDatabase(ctx);
    const checkOnly = Boolean(input.check_only);
    return {
      plan: {
        title: `${checkOnly ? 'Check' : 'Check and repair'} CORS origins for ${db.name}`,
        message: [
          `${checkOnly ? '=' : '~'} cors_settings  ensure app origins for ${db.name}`,
          `${checkOnly ? '=' : '~'} storage_module  ensure bucket allowed_origins`
        ].join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      databaseName: db.name,
      checkOnly
    };
  },
  async apply(input, _planned, ctx) {
    const session = await openSession(ctx);
    const cp = controlPlane(session);
    const backend = activeBackend(session);
    if (!backend) throw signedOutError(session);
    const db = await readBoundDatabase(ctx);
    const endpoints = appEndpointsOf(db.api);
    const build = readBuildRecord(ctx.cwd);
    const appSignIn = !session.agent && session.context ? loadAppSession(session.store, session.context, db.id) : null;

    const originsBackend = createOriginsBackend({
      apiEndpoint: backend.apiEndpoint,
      modulesEndpoint: backend.modulesEndpoint,
      platformBearer: cp.bearer,
      databaseId: db.id,
      dataEndpoint: endpoints.appEndpoint,
      getOwnerToken: async () => appSignIn?.accessToken ?? null
    });

    const result = await runAppDoctor({
      backend: originsBackend,
      endpoints: {
        api: endpoints.appEndpoint,
        auth: endpoints.authEndpoint,
        ...(endpoints.adminEndpoint ? { admin: endpoints.adminEndpoint } : {})
      },
      origins: {
        preview: originOf(input.preview ?? null),
        site: originOf(input.site ?? build?.siteUrl ?? null),
        dashboard: originOf(input.dashboard ?? null)
      },
      fix: !input.check_only
    });

    return {
      data: result as unknown as Record<string, unknown>,
      text: result.text,
      next: [ctx.next(['app', 'verify'], 'Verify app routes and rendering')]
    };
  }
};

const AppDeployInput = z.object({
  out_dir: z.string().optional().describe('Static output directory to publish (auto-detected: packages/app/out for Next.js, packages/app/dist for Vite/TanStack)'),
  skip_build: z.boolean().optional().describe('Skip running pnpm build before uploading'),
  preview: z.string().optional().describe('Also point preview/<name> at this release'),
  no_publish: z.boolean().optional().describe('Upload and commit the release without moving the live activeCommitId'),
  skip_live_check: z.boolean().optional().describe('Skip live site and CORS verification'),
  preview_origin: z.string().optional().describe('Optional local dev origin to keep listed in CORS alongside the deployed site')
});

type AppDeployPlan = Planned & { databaseName: string; outDir: string; willBuild: boolean };

const appDeployCommand: ChangeCommand<typeof AppDeployInput, Record<string, unknown>, AppDeployPlan> = {
  name: 'app deploy',
  summary: 'Build and publish the static fast-app to Constructive site hosting',
  description:
    'Builds the static app bundle (packages/app/out for Next.js, packages/app/dist for Vite/TanStack), ensures the database has a bucket-backed app site of its own (never the locked account site that serves its auth pages), publishes an immutable content-addressed release, updates CORS and storage origins, and verifies the live site and its CORS preflights. ' +
    `Requires a bound database with static site hosting enabled and an app owner sign-in ("${CLI_NAME} app login --email <email>" or "${CLI_NAME} app login --browser").`,
  effect: 'write',
  input: AppDeployInput,
  examples: changeExamples('app deploy', { plan: 'Preview static build and site publish plan' }),
  async plan(input, ctx) {
    personOnly(ctx, 'app deploy', 'deploys the static site using your app owner sign-in, which an agent cannot use');
    const session = await refuseRejectedCredential(ctx);
    const app = await boundApp(session, ctx);
    await assertSiteHostingEnabled(app.backend.modulesEndpoint, session, app.database.id, app.database.name, ctx, 'deploy');
    if (!app.signIn || !appTokenExpiry(app.signIn.accessTokenExpiresAt).usable) {
      throw appSignedOutForDeploy(ctx, app.database.name, activeAccount(session)?.email, Boolean(app.signIn));
    }

    appEndpoint(app.api, 'storage');
    const appDir = appDirOf(ctx.cwd);
    const detectedOut = detectAppOutDir(appDir);
    const outDir = path.resolve(ctx.cwd, input.out_dir ?? path.join('packages', 'app', detectedOut));
    if (!input.skip_build) {
      try {
        assertToolchain({ env: ctx.env });
      } catch (err) {
        mapToolchainError(err);
      }
    }
    const lines = [
      ...(input.skip_build ? [] : [`~ static build  pnpm run build -> packages/app/${detectedOut}`]),
      `~ site release  ensure the app site (not the locked account site) + publish immutable CAS release on ${app.database.name}`,
      '~ CORS origins  add deployed site origin to cors_settings and storage_module'
    ];
    return {
      plan: {
        title: `Deploy static site for database ${app.database.name}`,
        message: lines.join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      databaseName: app.database.name,
      outDir,
      willBuild: !input.skip_build
    };
  },
  async apply(input, planned, ctx) {
    personOnly(ctx, 'app deploy', 'deploys the static site using your app owner sign-in, which an agent cannot use');
    const session = await openSession(ctx);
    const cp = controlPlane(session);
    const app = await boundApp(session, ctx);
    // Check site-hosting capability before app sign-in or spending time on pnpm build.
    await assertSiteHostingEnabled(app.backend.modulesEndpoint, session, app.database.id, app.database.name, ctx, 'deploy');
    if (!app.signIn || !appTokenExpiry(app.signIn.accessTokenExpiresAt).usable) {
      throw appSignedOutForDeploy(ctx, app.database.name, activeAccount(session)?.email, Boolean(app.signIn));
    }

    const storageEndpoint = appEndpoint(app.api, 'storage');
    const existingBuild = readBuildRecord(ctx.cwd);
    const deployRevision = planned.willBuild ? (existingBuild?.revision ?? 0) : undefined;
    if (planned.willBuild) {
      const appDir = appDirOf(ctx.cwd);
      const build = await runSubcommand('pnpm', ['run', 'build'], {
        cwd: appDir,
        env: ctx.env,
        timeoutMs: 180_000,
        signal: ctx.signal
      });
      if (build.code !== 0) {
        throw new CliError<CliCode>({
          code: 'backend-error',
          message: `Static build failed (exit ${build.code}):\n${(build.stderr || build.stdout).trim().slice(-2_000)}`,
          exitCode: ExitCode.failure
        });
      }
    }

    const endpoints = appEndpointsOf(app.api);
    const originsBackend = createOriginsBackend({
      apiEndpoint: app.backend.apiEndpoint,
      modulesEndpoint: app.backend.modulesEndpoint,
      platformBearer: cp.bearer,
      databaseId: app.database.id,
      dataEndpoint: endpoints.appEndpoint,
      getOwnerToken: async () => app.signIn?.accessToken ?? null
    });

    const deployed = await deployStaticApp({
      outDir: planned.outDir,
      databaseId: app.database.id,
      databaseName: app.database.name,
      dataEndpoint: endpoints.appEndpoint,
      authEndpoint: endpoints.authEndpoint,
      storageEndpoint,
      ownerBearer: app.signIn.accessToken,
      projectName: existingBuild?.specName ?? app.database.name,
      boundSite: existingBuild?.siteId ? { siteId: existingBuild.siteId } : null,
      originsBackend,
      origins: { preview: originOf(input.preview_origin ?? null) },
      publish: !input.no_publish,
      preview: input.preview,
      verifyLive: !input.skip_live_check,
      signal: ctx.signal
    });

    const liveFailed = Boolean(deployed.liveCheck && !deployed.liveCheck.ok);
    const corsFailures = deployed.corsChecks?.filter((check) => !check.ok) ?? [];
    const publishSkipped = !input.no_publish && !deployed.deploy.published && !deployed.deploy.unchanged;
    if (!publishSkipped) {
      writeBuildRecord(ctx.cwd, {
        databaseId: app.database.id,
        databaseName: app.database.name,
        siteId: deployed.site.siteId,
        siteName: deployed.site.siteName,
        siteUrl: deployed.site.siteUrl,
        lastCommitId: deployed.deploy.commitId,
        ...(deployRevision !== undefined && !input.no_publish ? { deployRevision } : {}),
        steps: { deploy: liveFailed || corsFailures.length ? 'failed' : 'done' }
      });
    }

    const liveNote = deployed.liveCheck
      ? deployed.liveCheck.ok
        ? `Live check OK (HTTP ${deployed.liveCheck.status})`
        : `Live check failed (${deployed.liveCheck.error ?? `HTTP ${deployed.liveCheck.status}`})`
      : 'Live check skipped';
    const corsNote = deployed.corsChecks?.length ? ` CORS checks passed (${deployed.corsChecks.length} endpoints).` : '';
    const warnings: string[] = [];
    if (publishSkipped) {
      warnings.push('Activation was skipped because a newer release was already committed.');
    } else if (liveFailed) {
      warnings.push(`Site files were uploaded, but live verification failed for ${deployed.site.siteUrl} (${deployed.liveCheck?.error ?? `HTTP ${deployed.liveCheck?.status}`}). Inspect routing or run \`${CLI_NAME} app doctor --site ${deployed.site.siteUrl}\`.`);
    }
    if (deployed.originMismatch) {
      const { reported, final } = deployed.originMismatch;
      const mismatch = deployed.liveCheck?.finalOrigin === final ? `the site redirected to ${final}` : `deploy is using ${final}`;
      const added = deployed.origins?.some((finding) => finding.added.includes(final));
      warnings.push(`The backend reported ${reported}, but ${mismatch}.${added ? ' The final origin was added to the allowed origins.' : ''}`);
    }
    if (corsFailures.length) {
      throw new CliError<CliCode>({
        code: 'backend-error',
        exitCode: ExitCode.failure,
        message: [...warnings, 'Deployed site CORS verification failed:', ...corsFailures.map(describeCorsFailure)].join('\n'),
        details: { corsChecks: deployed.corsChecks }
      });
    }

    return {
      data: {
        site: deployed.site,
        mode: deployed.mode,
        commitId: deployed.deploy.commitId,
        fileCount: deployed.deploy.manifest.file_count,
        totalBytes: deployed.deploy.manifest.total_bytes,
        uploaded: deployed.deploy.uploaded,
        skipped: deployed.deploy.skipped,
        ...(deployed.origins ? { origins: deployed.origins } : {}),
        ...(deployed.liveCheck ? { liveCheck: deployed.liveCheck } : {}),
        ...(deployed.originMismatch ? { originMismatch: deployed.originMismatch } : {}),
        ...(deployed.corsChecks ? { corsChecks: deployed.corsChecks } : {})
      },
      text:
        `Deployed "${deployed.site.siteName}" to ${deployed.site.siteUrl} (${deployed.mode}, ${deployed.deploy.commitId}, ` +
        `${deployed.deploy.manifest.file_count} files, ${deployed.deploy.uploaded} uploaded / ${deployed.deploy.skipped} deduplicated). ${liveNote}.${corsNote}`,
      ...(warnings.length ? { warnings } : {}),
      next: [ctx.next(['app', 'doctor', '--site', deployed.site.siteUrl], 'Verify CORS and storage origins for the deployed site')]
    };
  }
};

const AppSmokeInput = z.object({
  site: z.string().optional().describe('Deployed site URL (defaults to the last deployed site in this project)'),
  skip_signup: z.boolean().optional().describe('Skip submitting a test signup'),
  email: z.email().optional().describe('Disposable email address to use for the test signup')
});

function smokeSummary(res: SmokeDeployedSiteResult): string {
  const signup = res.signupCheck;
  const signupNote = signup?.ran === false ? `signup skipped (${signup.skippedReason})` : signup ? 'signup request completed' : 'signup skipped';
  return `Smoke check passed for ${res.finalOrigin} (HTTP ${res.liveCheck.status}, ${res.corsChecks.length} CORS checks, ${signupNote}).`;
}

const smokeFailure = (res: SmokeDeployedSiteResult) => `Deployed site smoke check failed:\n- ${res.failures.join('\n- ')}`;

function smokeSiteUrl(input: z.output<typeof AppSmokeInput>, cwd: string): string {
  const siteUrl = input.site ?? readBuildRecord(cwd)?.siteUrl;
  if (!siteUrl || !originOf(siteUrl)) {
    throw new CliError<CliCode>({
      code: siteUrl ? 'invalid-input' : 'missing-input',
      message: siteUrl ? 'The site must be an HTTP or HTTPS URL.' : 'No deployed site is recorded in this project. Pass --site.',
      exitCode: ExitCode.usage
    });
  }
  return siteUrl;
}

async function smokeEndpoints(ctx: CommandContext, site: string | undefined) {
  if (site !== undefined && originOf(site) !== originOf(readBuildRecord(ctx.cwd)?.siteUrl)) return undefined;
  const database = await readBoundDatabase(ctx).catch((err): undefined => {
    if (isCliError(err) && err.code === 'not-bound') return undefined;
    throw err;
  });
  const targets = database?.api.endpoints;
  const data = targets?.find(({ name }) => name === 'app')?.url;
  const auth = targets?.find(({ name }) => name === 'auth')?.url;
  const storage = targets?.find(({ name }) => name === 'storage')?.url;
  return data || auth || storage ? { data, auth, storage } : undefined;
}

const appSmokeCommand: ReadCommand<typeof AppSmokeInput, SmokeDeployedSiteResult> = {
  name: 'app smoke',
  summary: 'Check a deployed site and its browser access to the app APIs',
  description: 'Checks the live site, tests CORS from its final origin, and submits a disposable signup when a browser and signup form are available.',
  effect: 'read',
  input: AppSmokeInput,
  examples: [{ command: `${CLI_NAME} app smoke --site https://app.example.com --skip-signup`, description: 'Check delivery and CORS without submitting a signup' }],
  async run(input, ctx) {
    const res = await smokeDeployedSite({
      siteUrl: smokeSiteUrl(input, ctx.cwd),
      endpoints: await smokeEndpoints(ctx, input.site),
      skipSignup: input.skip_signup,
      email: input.email,
      env: ctx.env,
      signal: ctx.signal
    });
    if (!res.ok) {
      throw new CliError<CliCode>({
        code: 'backend-error',
        exitCode: ExitCode.failure,
        message: smokeFailure(res),
        details: res
      });
    }
    return { text: smokeSummary(res), data: res };
  }
};

export const fastAppCommands: CommandDefinition[] = [
  appSpecSchemaCommand,
  appBlueprintsCommand,
  appFrameworksCommand,
  appInitCommand,
  appPlanCommand,
  appApplyCommand,
  appSeedCommand,
  appGenerateCommand,
  appVerifyCommand,
  appDoctorCommand,
  appDeployCommand,
  appSmokeCommand
];

const getAppSpecSchemaTool = defineHarnessTool({
  name: 'get_app_spec_schema',
  label: 'Get AppSpec Schema',
  description: 'Returns the AppSpec JSON Schema contract used by plan_app.',
  effect: 'read',
  parameters: z.object({}),
  async execute(_params, context) {
    const loaded = await loadAppSpecSchemaWithSource(context.cwd);
    return okTool(
      `AppSpec schema (${loaded.source})\n${JSON.stringify(loaded.schema, null, 2)}`,
      { source: loaded.source, schema: loaded.schema }
    );
  }
});

const listCuratedBlueprintsTool = defineHarnessTool({
  name: 'list_curated_blueprints',
  label: 'List Curated Blueprints',
  description: 'Lists curated Constructive fast-app blueprints (agent, agentic_crm, data_room, fundraise) and their tables.',
  effect: 'read',
  parameters: z.object({}),
  async execute() {
    const blueprints = listCuratedBlueprints();
    return okTool(
      blueprints.map((b) => `- ${b.slug} (${b.displayName}): ${b.tables.join(', ')}`).join('\n'),
      { blueprints }
    );
  }
});

const planAppTool = defineHarnessTool({
  name: 'plan_app',
  label: 'Plan AppSpec',
  description: 'Validates an AppSpec and translates it into Constructive blueprint tables and relations without mutating the database.',
  effect: 'read',
  parameters: z.object({
    spec: z.record(z.string(), z.unknown()).describe('AppSpec JSON object conforming to get_app_spec_schema')
  }),
  async execute(params, context) {
    const plan = await planAppSpec(context.cwd, params.spec);
    if ('errors' in plan) {
      return failTool({
        code: 'invalid-input',
        message: `AppSpec validation failed:\n${plan.formattedErrors}`,
        hint: 'Call get_app_spec_schema and fix the reported paths.',
        retryable: false
      });
    }
    return okTool(
      `AppSpec "${plan.summary.name}" is valid (${plan.summary.tables.length} tables, ${plan.summary.relationsCount} relations).`,
      { summary: plan.summary, warnings: plan.warnings, blueprintDefinition: plan.blueprintDefinition }
    );
  }
});

const listAppFrameworksTool = defineHarnessTool({
  name: 'list_app_frameworks',
  label: 'List App Frameworks',
  description: 'Lists supported React frameworks for fast-app building (nextjs, vite, tanstack) and their static build output directories.',
  effect: 'read',
  parameters: z.object({}),
  async execute() {
    const frameworks = listAppFrameworks().map((fw) => ({
      id: fw.id,
      displayName: fw.displayName,
      description: fw.description,
      outDir: fw.defaultOutDir,
      templatePath: fw.templatePath
    }));
    return okTool(
      frameworks.map((fw) => `- ${fw.id} (${fw.displayName}, ${fw.outDir}/): ${fw.description}`).join('\n'),
      { frameworks }
    );
  }
});

const initAppTool = defineHarnessTool({
  name: 'init_app',
  label: 'Initialize Fast-App',
  description: 'Scaffolds a Constructive React fast-app (nextjs, vite, or tanstack) into packages/app/ after checking Node >= 22.19.0 and pnpm. Auto-fetches and caches the template when no local archive or template_dir is provided.',
  effect: 'write',
  parameters: z.object({
    framework: FrameworkSchema,
    archive: z.string().optional().describe('Optional local pre-composed template .tgz archive path'),
    template_dir: z.string().optional().describe('Optional local sandbox-templates checkout path'),
    refresh: z.boolean().optional().describe('Force re-fetching remote template instead of using local cache'),
    no_install: z.boolean().optional().describe('Skip pnpm install'),
    force: z.boolean().optional().describe('Re-unpack even if packages/app/package.json exists')
  }),
  async execute(params, context) {
    try {
      const res = await initAppProject(context.cwd, {
        framework: params.framework,
        archivePath: params.archive,
        templateDir: params.template_dir,
        refreshTemplate: Boolean(params.refresh),
        install: !params.no_install,
        force: Boolean(params.force),
        signal: context.signal
      });
      writeBuildRecord(context.cwd, {
        framework: res.framework,
        outDir: res.outDir,
        steps: { init: 'done' }
      });
      return okTool(`Initialized ${res.framework} fast-app in ${res.appDir} (${res.mode}).`, res);
    } catch (err) {
      return failTool({
        code: err instanceof ToolchainError ? 'unsupported' : 'backend-error',
        message: err instanceof Error ? err.message : String(err),
        hint: err instanceof ToolchainError ? err.fix : undefined,
        retryable: false
      });
    }
  }
});

const verifyAppTool = defineHarnessTool({
  name: 'verify_app',
  label: 'Verify Fast-App',
  description: 'Typechecks packages/app, checks rendered routes on an ephemeral dev server (Next.js or Vite, plus optional CDP render check), and optionally runs static build.',
  effect: 'read',
  parameters: z.object({
    routes: z.array(z.string()).optional().describe('Route paths to check'),
    build: z.boolean().optional().describe('Also run pnpm build and check static index.html output'),
    skip_cdp: z.boolean().optional().describe('Skip headless Chromium CDP render checks')
  }),
  async execute(params, context) {
    try {
      const res = await verifyApp(context.cwd, {
        routes: params.routes,
        staticBuild: Boolean(params.build),
        cdpCheck: !params.skip_cdp,
        signal: context.signal
      });
      if (!res.ok) {
        return failTool({
          code: 'backend-error',
          message: `Verification failed:\n- ${res.failures.join('\n- ')}`,
          retryable: false
        });
      }
      return okTool(`Verification passed in ${res.appDir} (${res.framework}, ${res.routes.length} routes checked).`, res);
    } catch (err) {
      return failTool({
        code: err instanceof ToolchainError ? 'unsupported' : 'backend-error',
        message: err instanceof Error ? err.message : String(err),
        hint: err instanceof ToolchainError ? err.fix : undefined,
        retryable: false
      });
    }
  }
});

function createSmokeAppTool(ctx?: CommandContext) {
  return requireApproval(defineHarnessTool({
    name: 'smoke_app',
    label: 'Smoke Test Deployed App',
    description: 'Checks a deployed site and CORS from its final origin. Submits a disposable signup unless signup is skipped or no browser or signup form is available.',
    effect: 'write',
    parameters: AppSmokeInput,
    async execute(params, context) {
      try {
        const res = await smokeDeployedSite({
          siteUrl: smokeSiteUrl(params, context.cwd),
          endpoints: ctx ? await smokeEndpoints(ctx, params.site) : undefined,
          skipSignup: params.skip_signup,
          email: params.email,
          env: ctx?.env,
          signal: context.signal
        });
        return res.ok
          ? okTool(smokeSummary(res), res)
          : failTool({ code: 'backend-error', message: smokeFailure(res), retryable: false });
      } catch (err) {
        return failTool({
          code: isCliError(err) && (err.code === 'invalid-input' || err.code === 'missing-input') ? 'invalid-input' : 'backend-error',
          message: err instanceof Error ? err.message : String(err),
          retryable: false
        });
      }
    }
  }));
}

export const smokeAppTool = createSmokeAppTool();

export function resolveSmokeAppPrompt(input: unknown, cwd: string): GateDecision {
  try {
    const params = AppSmokeInput.parse(input ?? {});
    const site = smokeSiteUrl(params, cwd);
    return {
      kind: 'ask',
      prompt: {
        title: 'Check a deployed app',
        target: { kind: 'workspace', cwd },
        message: [
          `= Check the live page and API access for ${site}`,
          ...(params.skip_signup ? [] : ['+ Submit a disposable signup if the site has a signup form'])
        ].join('\n')
      },
      input: { ...params, site }
    };
  } catch (err) {
    return { kind: 'blocked', failure: { code: 'invalid-input', message: err instanceof Error ? err.message : String(err) } };
  }
}

export const fastAppMcpTools: AnyHarnessTool[] = [
  getAppSpecSchemaTool,
  listCuratedBlueprintsTool,
  listAppFrameworksTool,
  planAppTool,
  initAppTool,
  verifyAppTool,
  smokeAppTool
];

export const fastAppMcpToolsFor = (ctx: CommandContext): AnyHarnessTool[] =>
  fastAppMcpTools.map((tool) => tool === smokeAppTool ? createSmokeAppTool(ctx) : tool);
