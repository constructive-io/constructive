/**
 * Main generate function - orchestrates the entire codegen pipeline
 *
 * This is the primary entry point for programmatic usage.
 * The CLI is a thin wrapper around this function.
 */
import * as fs from 'node:fs';
import path from 'node:path';

import { PgpmPackage } from '@pgpmjs/core';
import { buildClientSchema, printSchema } from 'graphql';
import { pgCache } from 'pg-cache';
import { createEphemeralDb, type EphemeralDbResult } from 'pgsql-client';
import { deployPgpm } from 'pgsql-seed';

import type { CliConfig, DbConfig, GraphQLSDKConfigTarget, PgpmConfig, SchemaConfig } from '../types/config';
import { getConfigOptions } from '../types/config';
import type { Operation, Table, TypeRegistry } from '../types/schema';
import { generate as generateReactQueryFiles } from './codegen';
import { generateMultiTargetBarrel,generateRootBarrel } from './codegen/barrel';
import type { MultiTargetCliTarget } from './codegen/cli';
import { generateCli as generateCliFiles, generateMultiTargetCli, resolveBuiltinNames } from './codegen/cli';
import type { MultiTargetDocsInput } from './codegen/cli/docs-generator';
import {
  generateAgentsDocs as generateCliAgentsDocs,
  generateMultiTargetAgentsDocs,
  generateMultiTargetReadme,
  generateMultiTargetSkills,
  generateReadme as generateCliReadme,
  generateSkills as generateCliSkills,
} from './codegen/cli/docs-generator';
import { resolveDocsConfig } from './codegen/docs-utils';
import { generateEndpointFiles } from './codegen/endpoints';
import {
  generateHooksAgentsDocs,
  generateHooksReadme,
  generateHooksSkills,
} from './codegen/hooks-docs-generator';
import { generateOrm as generateOrmFiles } from './codegen/orm';
import {
  generateOrmAgentsDocs,
  generateOrmReadme,
  generateOrmSkills,
} from './codegen/orm/docs-generator';
import { generateSharedTypes } from './codegen/shared';
import type { RootRootReadmeTarget } from './codegen/target-docs-generator';
import {
  generateRootRootReadme,
  generateTargetReadme,
} from './codegen/target-docs-generator';
import { createSchemaSource, validateSourceOptions } from './introspect';
import { removeStaleGeneratedSkills, writeGeneratedFiles, writeGeneratedSkills } from './output';
import { runCodegenPipeline, validateTablesFound } from './pipeline';
import { findWorkspaceRoot } from './workspace';

export interface GenerateOptions extends GraphQLSDKConfigTarget {
  authorization?: string;
  verbose?: boolean;
  dryRun?: boolean;
  skipCustomOperations?: boolean;
}

export interface GenerateResult {
  success: boolean;
  message: string;
  output?: string;
  tables?: string[];
  filesWritten?: string[];
  /** Generated skill directories written by this run (absent when none were) */
  skills?: { dir: string; names: string[] };
  errors?: string[];
  pipelineData?: {
    tables: Table[];
    customOperations: {
      queries: Operation[];
      mutations: Operation[];
      typeRegistry?: TypeRegistry;
    };
  };
}

/**
 * Main generate function - takes a single config and generates code
 *
 * This is the primary entry point for programmatic usage.
 * For multiple configs, call this function in a loop.
 */
export interface GenerateInternalOptions {
  skipCli?: boolean;
  /**
   * Internal-only name for the target when generating skills.
   * Used by generateMulti() so skill names are stable and composable.
   */
  targetName?: string;
}

function resolveSkillsOutputDir(
  config: GraphQLSDKConfigTarget,
  outputRoot: string,
): string {
  const workspaceRoot =
    findWorkspaceRoot(path.resolve(outputRoot)) ??
    findWorkspaceRoot(process.cwd()) ??
    process.cwd();

  if (config.skillsPath) {
    return path.isAbsolute(config.skillsPath)
      ? config.skillsPath
      : path.resolve(workspaceRoot, config.skillsPath);
  }

  return path.resolve(workspaceRoot, '.agents/skills');
}

export async function generate(
  options: GenerateOptions = {},
  internalOptions?: GenerateInternalOptions,
): Promise<GenerateResult> {
  // Apply defaults to get resolved config
  const config = getConfigOptions(options);
  const outputRoot = config.output;

  // Determine which generators to run
  // ORM is always required when React Query is enabled (hooks delegate to ORM)
  // This handles minimist setting orm=false when --orm flag is absent
  const runReactQuery = config.reactQuery ?? false;
  const runCli = internalOptions?.skipCli ? false : !!config.cli;
  const runOrm =
    runReactQuery || !!config.cli || (options.orm !== undefined ? !!options.orm : false);

  const schemaEnabled = !!options.schema?.enabled;

  if (!schemaEnabled && !runReactQuery && !runOrm && !runCli) {
    return {
      success: false,
      message:
        'No generators enabled. Use reactQuery: true, orm: true, or cli: true in your config.',
      output: outputRoot,
    };
  }

  // Validate source
  const sourceValidation = validateSourceOptions({
    endpoint: config.endpoint || undefined,
    schemaFile: config.schemaFile || undefined,
    db: config.db,
  });
  if (!sourceValidation.valid) {
    return {
      success: false,
      message: sourceValidation.error!,
      output: outputRoot,
    };
  }

  const source = createSchemaSource({
    endpoint: config.endpoint || undefined,
    schemaFile: config.schemaFile || undefined,
    db: config.db,
    authorization: options.authorization || config.headers?.Authorization,
    headers: config.headers,
  });

  if (schemaEnabled && !runReactQuery && !runOrm && !runCli) {
    try {
      console.log(`Fetching schema from ${source.describe()}...`);
      const { introspection } = await source.fetch();
      const schema = buildClientSchema(introspection as any);
      const sdl = printSchema(schema);

      if (!sdl.trim()) {
        return {
          success: false,
          message: 'Schema introspection returned empty SDL.',
          output: outputRoot,
        };
      }

      const outDir = path.resolve(options.schema?.output || outputRoot || '.');
      const filename = options.schema?.filename || 'schema.graphql';
      const filePath = path.join(outDir, filename);

      if (options.dryRun) {
        return {
          success: true,
          message: `Dry run complete. Would export schema to ${filePath}`,
          output: outDir,
          filesWritten: [],
        };
      }

      await fs.promises.mkdir(outDir, { recursive: true });
      await fs.promises.writeFile(filePath, sdl, 'utf-8');

      return {
        success: true,
        message: `Schema exported to ${filePath}`,
        output: outDir,
        filesWritten: [filePath],
      };
    } catch (err) {
      return {
        success: false,
        message: `Failed to export schema: ${err instanceof Error ? err.message : 'Unknown error'}`,
        output: outputRoot,
      };
    }
  }

  // Run pipeline
  let pipelineResult: Awaited<ReturnType<typeof runCodegenPipeline>>;
  try {
    console.log(`Fetching schema from ${source.describe()}...`);
    pipelineResult = await runCodegenPipeline({
      source,
      config,
      verbose: options.verbose,
      skipCustomOperations: options.skipCustomOperations,
    });
  } catch (err) {
    return {
      success: false,
      message: `Failed to fetch schema: ${err instanceof Error ? err.message : 'Unknown error'}`,
      output: outputRoot,
    };
  }

  const { tables, customOperations } = pipelineResult;

  // Validate tables
  const tablesValidation = validateTablesFound(tables);
  if (!tablesValidation.valid) {
    return {
      success: false,
      message: tablesValidation.error!,
      output: outputRoot,
    };
  }

  const allFilesWritten: string[] = [];
  const bothEnabled = runReactQuery && runOrm;
  const filesToWrite: Array<{ path: string; content: string }> = [];

  // Generate shared types when both are enabled
  if (bothEnabled) {
    console.log('Generating shared types...');
    const sharedResult = generateSharedTypes({
      tables,
      customOperations: {
        queries: customOperations.queries,
        mutations: customOperations.mutations,
        typeRegistry: customOperations.typeRegistry,
      },
      config,
    });
    filesToWrite.push(...sharedResult.files);
  }

  // Generate React Query hooks
  if (runReactQuery) {
    console.log('Generating React Query hooks...');
    const { files } = generateReactQueryFiles({
      tables,
      customOperations: {
        queries: customOperations.queries,
        mutations: customOperations.mutations,
        typeRegistry: customOperations.typeRegistry,
      },
      config,
      sharedTypesPath: bothEnabled ? '..' : undefined,
    });
    filesToWrite.push(
      ...files.map((file) => ({
        ...file,
        path: path.posix.join('hooks', file.path),
      })),
    );
  }

  // Generate ORM client
  if (runOrm) {
    console.log('Generating ORM client...');
    const { files } = generateOrmFiles({
      tables,
      customOperations: {
        queries: customOperations.queries,
        mutations: customOperations.mutations,
        typeRegistry: customOperations.typeRegistry,
      },
      config,
      sharedTypesPath: bothEnabled ? '..' : undefined,
    });
    filesToWrite.push(
      ...files.map((file) => ({
        ...file,
        path: path.posix.join('orm', file.path),
      })),
    );
  }

  // Generate CLI commands
  if (runCli) {
    console.log('Generating CLI commands...');
    const { files } = generateCliFiles({
      tables,
      customOperations: {
        queries: customOperations.queries,
        mutations: customOperations.mutations,
      },
      config,
      typeRegistry: customOperations.typeRegistry,
    });
    filesToWrite.push(
      ...files.map((file) => ({
        path: path.posix.join('cli', file.fileName),
        content: file.content,
      })),
    );
  }

  // Generate barrel file at output root
  const barrelContent = generateRootBarrel({
    hasTypes: bothEnabled,
    hasHooks: runReactQuery,
    hasOrm: runOrm,
    hasCli: runCli,
  });
  filesToWrite.push({ path: 'index.ts', content: barrelContent });

  // Generate docs for each enabled generator
  const docsConfig = resolveDocsConfig(config.docs);
  const allCustomOps: Operation[] = [
    ...(customOperations.queries ?? []),
    ...(customOperations.mutations ?? []),
  ];
  const targetName = internalOptions?.targetName ?? 'default';
  const skillsToWrite: Array<{ path: string; content: string }> = [];
  let skillsWritten: GenerateResult['skills'];

  if (runOrm) {
    if (docsConfig.readme) {
      const readme = generateOrmReadme(tables, allCustomOps, customOperations.typeRegistry);
      filesToWrite.push({ path: path.posix.join('orm', readme.fileName), content: readme.content });
    }
    if (docsConfig.agents) {
      const agents = generateOrmAgentsDocs(tables, allCustomOps);
      filesToWrite.push({ path: path.posix.join('orm', agents.fileName), content: agents.content });
    }
    if (docsConfig.skills) {
      for (const skill of generateOrmSkills(tables, allCustomOps, targetName, customOperations.typeRegistry)) {
        skillsToWrite.push({ path: skill.fileName, content: skill.content });
      }
    }
  }

  if (runReactQuery) {
    if (docsConfig.readme) {
      const readme = generateHooksReadme(tables, allCustomOps, customOperations.typeRegistry);
      filesToWrite.push({ path: path.posix.join('hooks', readme.fileName), content: readme.content });
    }
    if (docsConfig.agents) {
      const agents = generateHooksAgentsDocs(tables, allCustomOps);
      filesToWrite.push({ path: path.posix.join('hooks', agents.fileName), content: agents.content });
    }
    if (docsConfig.skills) {
      for (const skill of generateHooksSkills(tables, allCustomOps, targetName, customOperations.typeRegistry)) {
        skillsToWrite.push({ path: skill.fileName, content: skill.content });
      }
    }
  }

  if (runCli) {
    const toolName =
      typeof config.cli === 'object' && config.cli?.toolName
        ? config.cli.toolName
        : 'app';
    if (docsConfig.readme) {
      const readme = generateCliReadme(tables, allCustomOps, toolName, customOperations.typeRegistry);
      filesToWrite.push({ path: path.posix.join('cli', readme.fileName), content: readme.content });
    }
    if (docsConfig.agents) {
      const agents = generateCliAgentsDocs(tables, allCustomOps, toolName, customOperations.typeRegistry);
      filesToWrite.push({ path: path.posix.join('cli', agents.fileName), content: agents.content });
    }
    if (docsConfig.skills) {
      for (const skill of generateCliSkills(tables, allCustomOps, toolName, targetName, customOperations.typeRegistry)) {
        skillsToWrite.push({ path: skill.fileName, content: skill.content });
      }
    }
  }

  // Generate per-target README at output root
  if (docsConfig.readme) {
    const targetReadme = generateTargetReadme({
      hasOrm: runOrm,
      hasHooks: runReactQuery,
      hasCli: runCli,
      tableCount: tables.length,
      customQueryCount: customOperations.queries.length,
      customMutationCount: customOperations.mutations.length,
      config,
    });
    filesToWrite.push({ path: targetReadme.fileName, content: targetReadme.content });
  }

  if (!options.dryRun) {
    const writeResult = await writeGeneratedFiles(filesToWrite, outputRoot, [], {
      pruneStaleFiles: true,
    });
    if (!writeResult.success) {
      return {
        success: false,
        message: `Failed to write generated files: ${writeResult.errors?.join(', ')}`,
        output: outputRoot,
        errors: writeResult.errors,
      };
    }
    allFilesWritten.push(...(writeResult.filesWritten ?? []));

    if (skillsToWrite.length > 0) {
      const skillsOutputDir = resolveSkillsOutputDir(config, outputRoot);
      const skillsWriteResult = await writeGeneratedSkills(skillsToWrite, skillsOutputDir);
      if (!skillsWriteResult.success) {
        return {
          success: false,
          message: `Failed to write generated skill files: ${skillsWriteResult.errors?.join(', ')}`,
          output: skillsOutputDir,
          errors: skillsWriteResult.errors,
        };
      }
      allFilesWritten.push(...(skillsWriteResult.filesWritten ?? []));
      skillsWritten = { dir: skillsOutputDir, names: skillsWriteResult.skillNames };
    }

  }

  const generators = [
    runReactQuery && 'React Query',
    runOrm && 'ORM',
    runCli && 'CLI',
  ]
    .filter(Boolean)
    .join(' and ');

  return {
    success: true,
    message: options.dryRun
      ? `Dry run complete. Would generate ${generators} for ${tables.length} tables.`
      : `Generated ${generators} for ${tables.length} tables. Files written to ${outputRoot}`,
    output: outputRoot,
    tables: tables.map((t) => t.name),
    filesWritten: allFilesWritten,
    skills: skillsWritten,
    pipelineData: {
      tables,
      customOperations: {
        queries: customOperations.queries,
        mutations: customOperations.mutations,
        typeRegistry: customOperations.typeRegistry,
      },
    },
  };
}

export function expandApiNamesToMultiTarget(
  config: GraphQLSDKConfigTarget,
): Record<string, GraphQLSDKConfigTarget> | null {
  const apiNames = config.db?.apiNames;
  if (!apiNames || apiNames.length <= 1) return null;

  const targets: Record<string, GraphQLSDKConfigTarget> = {};
  for (const apiName of apiNames) {
    targets[apiName] = {
      ...config,
      db: {
        ...config.db,
        apiNames: [apiName],
      },
      output: config.output
        ? `${config.output}/${apiName}`
        : `./generated/graphql/${apiName}`,
    };
  }
  return targets;
}

export function expandSchemaDirToMultiTarget(
  config: GraphQLSDKConfigTarget,
): Record<string, GraphQLSDKConfigTarget> | null {
  const schemaDir = config.schemaDir;
  if (!schemaDir) return null;

  const resolvedDir = path.resolve(schemaDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    return null;
  }

  const graphqlFiles = fs.readdirSync(resolvedDir)
    .filter((f) => f.endsWith('.graphql'))
    .sort();

  if (graphqlFiles.length === 0) return null;

  const targets: Record<string, GraphQLSDKConfigTarget> = {};
  for (const file of graphqlFiles) {
    const name = path.basename(file, '.graphql');
    targets[name] = {
      ...config,
      schemaDir: undefined,
      schemaFile: path.join(resolvedDir, file),
      output: config.output
        ? `${config.output}/${name}`
        : `./generated/graphql/${name}`,
    };
  }
  return targets;
}

export interface GenerateMultiOptions {
  configs: Record<string, GraphQLSDKConfigTarget>;
  cliOverrides?: Partial<GraphQLSDKConfigTarget>;
  verbose?: boolean;
  dryRun?: boolean;
  schema?: SchemaConfig;
  unifiedCli?: CliConfig | boolean;
  /**
   * Remove subdirectories in the output root that don't match any current target name,
   * and generated skill directories of targets that no longer exist.
   */
  cleanStaleTargets?: boolean;
}

export interface GenerateMultiResult {
  results: Array<{ name: string; result: GenerateResult }>;
  hasError: boolean;
  /** Failures outside a target's own files, such as the endpoint registry written at the output root. */
  errors?: string[];
}

interface SharedPgpmSource {
  key: string;
  ephemeralDb: EphemeralDbResult;
  deployed: boolean;
}

function getPgpmSourceKey(pgpm: PgpmConfig): string | null {
  if (pgpm.modulePath) return `module:${path.resolve(pgpm.modulePath)}`;
  if (pgpm.workspacePath && pgpm.moduleName)
    return `workspace:${path.resolve(pgpm.workspacePath)}:${pgpm.moduleName}`;
  return null;
}

function getModulePathFromPgpm(
  pgpm: PgpmConfig,
): string {
  if (pgpm.modulePath) return pgpm.modulePath;
  if (pgpm.workspacePath && pgpm.moduleName) {
    const workspace = new PgpmPackage(pgpm.workspacePath);
    const moduleProject = workspace.getModuleProject(pgpm.moduleName);
    const modulePath = moduleProject.getModulePath();
    if (!modulePath) {
      throw new Error(`Module "${pgpm.moduleName}" not found in workspace`);
    }
    return modulePath;
  }
  throw new Error('Invalid PGPM config: requires modulePath or workspacePath+moduleName');
}

async function prepareSharedPgpmSources(
  configs: Record<string, GraphQLSDKConfigTarget>,
  cliOverrides?: Partial<GraphQLSDKConfigTarget>,
): Promise<Map<string, SharedPgpmSource>> {
  const sharedSources = new Map<string, SharedPgpmSource>();
  const pgpmTargetCount = new Map<string, number>();

  for (const name of Object.keys(configs)) {
    const merged = { ...configs[name], ...(cliOverrides ?? {}) };
    const pgpm = merged.db?.pgpm;
    if (!pgpm) continue;
    const key = getPgpmSourceKey(pgpm);
    if (!key) continue;
    pgpmTargetCount.set(key, (pgpmTargetCount.get(key) ?? 0) + 1);
  }

  for (const [key, count] of pgpmTargetCount) {
    if (count < 2) continue;

    let pgpmConfig: PgpmConfig | undefined;
    for (const name of Object.keys(configs)) {
      const merged = { ...configs[name], ...(cliOverrides ?? {}) };
      const pgpm = merged.db?.pgpm;
      if (pgpm && getPgpmSourceKey(pgpm) === key) {
        pgpmConfig = pgpm;
        break;
      }
    }
    if (!pgpmConfig) continue;

    const ephemeralDb = createEphemeralDb({
      prefix: 'codegen_pgpm_shared_',
      verbose: false,
    });

    const modulePath = getModulePathFromPgpm(pgpmConfig);
    await deployPgpm(ephemeralDb.config, modulePath, false);

    sharedSources.set(key, {
      key,
      ephemeralDb,
      deployed: true,
    });

    console.log(
      `[multi-target] Shared PGPM source deployed once for ${count} targets: ${key}`,
    );
  }

  return sharedSources;
}

function applySharedPgpmDb(
  config: GraphQLSDKConfigTarget,
  sharedSources: Map<string, SharedPgpmSource>,
): GraphQLSDKConfigTarget {
  const pgpm = config.db?.pgpm;
  if (!pgpm) return config;

  const key = getPgpmSourceKey(pgpm);
  if (!key) return config;

  const shared = sharedSources.get(key);
  if (!shared) return config;

  const sharedDbConfig: DbConfig = {
    ...config.db,
    pgpm: undefined,
    config: shared.ephemeralDb.config,
    keepDb: true,
  };

  return {
    ...config,
    db: sharedDbConfig,
  };
}

/** Manifest file listing generated target names, written to the output root. */
export const TARGETS_MANIFEST = '.targets';

/**
 * Remove stale generated target directories from `outputRoot`.
 * Reads the `.targets` manifest (written by `generateMulti`) to know which
 * directories were previously generated. Only those are eligible for removal;
 * hand-written directories (e.g. `config/`, `utils/`) are never touched.
 * Returns the list of directory names that were removed.
 */
export function removeStaleTargetDirs(
  outputRoot: string,
  currentTargetNames: string[],
  verbose?: boolean,
): string[] {
  const removed: string[] = [];
  if (!fs.existsSync(outputRoot)) return removed;

  const manifestPath = path.join(outputRoot, TARGETS_MANIFEST);
  if (!fs.existsSync(manifestPath)) return removed;

  let previousTargets: string[];
  try {
    previousTargets = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  } catch {
    return removed;
  }

  const currentTargets = new Set(currentTargetNames);
  const staleTargets = previousTargets.filter((t) => !currentTargets.has(t));

  for (const target of staleTargets) {
    const dirPath = path.join(outputRoot, target);
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
      removed.push(target);
      if (verbose) {
        console.log(`Removed stale target directory: ${target}`);
      }
    }
  }
  return removed;
}

export async function generateMulti(
  options: GenerateMultiOptions,
): Promise<GenerateMultiResult> {
  const { configs, cliOverrides, verbose, dryRun, schema, unifiedCli, cleanStaleTargets } = options;
  const names = Object.keys(configs);
  const results: Array<{ name: string; result: GenerateResult }> = [];
  let hasError = false;
  const errors: string[] = [];

  const effectiveDryRun = dryRun ?? cliOverrides?.dryRun;
  const isDryRun =
    effectiveDryRun !== undefined
      ? effectiveDryRun
      : names.length > 0 && names.every((name) => Boolean(configs[name]?.dryRun));

  const schemaEnabled = !!schema?.enabled;
  const targetInfos: RootRootReadmeTarget[] = [];
  const writtenTargetNames: string[] = [];
  const useUnifiedCli = !schemaEnabled && !!unifiedCli && names.length > 1;

  const cliTargets: MultiTargetCliTarget[] = [];

  const skillNamesByDir = new Map<string, Set<string>>();
  const recordSkills = (dir: string, skillNames: string[]) => {
    const recorded = skillNamesByDir.get(dir) ?? new Set<string>();
    for (const skillName of skillNames) recorded.add(skillName);
    skillNamesByDir.set(dir, recorded);
  };

  // Remove stale target directories before generating
  if (cleanStaleTargets && names.length > 0 && !isDryRun) {
    const firstOutput = getConfigOptions(configs[names[0]]).output;
    const outputRoot = path.dirname(firstOutput);
    removeStaleTargetDirs(outputRoot, names, verbose);
  }

  const sharedSources = await prepareSharedPgpmSources(configs, cliOverrides);

  try {
    for (const name of names) {
      const baseConfig: GraphQLSDKConfigTarget = {
        ...configs[name],
        ...(cliOverrides ?? {}),
      };
      const targetConfig = applySharedPgpmDb(baseConfig, sharedSources);
      const targetDryRun = effectiveDryRun ?? targetConfig.dryRun;
      const result = await generate(
        {
          ...targetConfig,
          verbose: verbose ?? targetConfig.verbose,
          dryRun: targetDryRun,
          schema: schemaEnabled
            ? { ...schema, filename: schema?.filename ?? `${name}.graphql` }
            : targetConfig.schema,
        },
        useUnifiedCli ? { skipCli: true, targetName: name } : { targetName: name },
      );
      results.push({ name, result });
      if (result.skills) recordSkills(result.skills.dir, result.skills.names);
      if (!result.success) {
        hasError = true;
      } else if (!targetDryRun) {
        writtenTargetNames.push(name);
        const resolvedConfig = getConfigOptions(targetConfig);
        const gens: string[] = [];
        if (resolvedConfig.reactQuery) gens.push('React Query');
        if (resolvedConfig.orm || resolvedConfig.reactQuery || !!resolvedConfig.cli) gens.push('ORM');
        if (resolvedConfig.cli) gens.push('CLI');
        targetInfos.push({
          name,
          output: resolvedConfig.output,
          endpoint: resolvedConfig.endpoint || undefined,
          generators: gens,
        });

        if (useUnifiedCli && result.pipelineData) {
          const isAuthTarget = name === 'auth';
          cliTargets.push({
            name,
            endpoint: resolvedConfig.endpoint || '',
            ormImportPath: `../${resolvedConfig.output.replace(/^\.\//, '')}/orm`,
            tables: result.pipelineData.tables,
            customOperations: result.pipelineData.customOperations,
            isAuthTarget,
            typeRegistry: result.pipelineData.customOperations.typeRegistry,
          });
        }
      }
    }

    if (useUnifiedCli && cliTargets.length > 0 && !isDryRun) {
      const cliConfig = typeof unifiedCli === 'object' ? unifiedCli : {};
      const toolName = cliConfig.toolName ?? 'app';
      const firstTargetConfig = configs[names[0]];
      const { files } = generateMultiTargetCli({
        toolName,
        stashName: cliConfig.stashName,
        builtinNames: cliConfig.builtinNames,
        targets: cliTargets,
        entryPoint: cliConfig.entryPoint,
      });

      const cliFilesToWrite = files.map((file) => ({
        path: path.posix.join('cli', file.fileName),
        content: file.content,
      }));

      const firstTargetDocsConfig = names.length > 0 && configs[names[0]]?.docs;
      const docsConfig = resolveDocsConfig(firstTargetDocsConfig);
      const builtinNames = resolveBuiltinNames(
        cliTargets.map((t) => t.name),
        cliConfig.builtinNames,
      );

      // Merge all target type registries into a combined registry for docs generation
      const combinedRegistry = new Map<string, import('../types/schema').ResolvedType>();
      for (const t of cliTargets) {
        if (t.typeRegistry) {
          for (const [key, value] of t.typeRegistry) {
            combinedRegistry.set(key, value);
          }
        }
      }

      const docsInput: MultiTargetDocsInput = {
        toolName,
        builtinNames,
        registry: combinedRegistry.size > 0 ? combinedRegistry : undefined,
        targets: cliTargets.map((t) => ({
          name: t.name,
          endpoint: t.endpoint,
          tables: t.tables,
          customOperations: [
            ...(t.customOperations?.queries ?? []),
            ...(t.customOperations?.mutations ?? []),
          ],
          isAuthTarget: t.isAuthTarget,
        })),
      };

      if (docsConfig.readme) {
        const readme = generateMultiTargetReadme(docsInput);
        cliFilesToWrite.push({ path: path.posix.join('cli', readme.fileName), content: readme.content });
      }
      if (docsConfig.agents) {
        const agents = generateMultiTargetAgentsDocs(docsInput);
        cliFilesToWrite.push({ path: path.posix.join('cli', agents.fileName), content: agents.content });
      }
      await writeGeneratedFiles(cliFilesToWrite, '.', [], { pruneStaleFiles: false });

      if (docsConfig.skills) {
        const cliSkillsToWrite = generateMultiTargetSkills(docsInput).map((skill) => ({
          path: skill.fileName,
          content: skill.content,
        }));

        const firstTargetResolved = getConfigOptions({
          ...(firstTargetConfig ?? {}),
          ...(cliOverrides ?? {}),
        });
        const skillsOutputDir = resolveSkillsOutputDir(
          firstTargetResolved,
          firstTargetResolved.output,
        );
        const cliSkillsResult = await writeGeneratedSkills(cliSkillsToWrite, skillsOutputDir);
        recordSkills(skillsOutputDir, cliSkillsResult.skillNames);

      }
    }

    // Generate root-root README and barrel if multi-target
    if (names.length > 1 && targetInfos.length > 0 && !isDryRun) {
      const rootReadme = generateRootRootReadme(targetInfos);
      await writeGeneratedFiles(
        [{ path: rootReadme.fileName, content: rootReadme.content }],
        '.',
        [],
        { pruneStaleFiles: false },
      );

      // Write a root barrel (index.ts) that re-exports each written target as a
      // namespace so the package has a single entry-point.  Derive the
      // common output root from the first written target's output path.
      if (writtenTargetNames.length > 0) {
        const firstOutput = getConfigOptions(configs[writtenTargetNames[0]]).output;
        const outputRoot = path.dirname(firstOutput);
        const barrelContent = generateMultiTargetBarrel(writtenTargetNames);
        await writeGeneratedFiles(
          [{ path: 'index.ts', content: barrelContent }],
          outputRoot,
          [],
          { pruneStaleFiles: false },
        );

        if (writtenTargetNames.some((name) => cliOverrides?.endpoints ?? configs[name]?.endpoints)) {
          const registryWrite = await writeGeneratedFiles(
            generateEndpointFiles(writtenTargetNames).map((file) => ({ path: file.fileName, content: file.content })),
            outputRoot,
            [],
            { pruneStaleFiles: false },
          );
          // The SDK files and any registry file already written stay, so the failure can be read and the run retried.
          if (!registryWrite.success) {
            hasError = true;
            errors.push(`Failed to write the endpoint registry: ${(registryWrite.errors ?? []).join(', ')}`);
          }
        }

        // Write manifest so removeStaleTargetDirs knows which dirs are generated
        fs.writeFileSync(
          path.join(outputRoot, TARGETS_MANIFEST),
          JSON.stringify([...writtenTargetNames].sort()) + '\n',
        );
      }
    }

    // Remove generated skills of targets that no longer exist. A configured
    // target that did not rewrite its skills (it failed, e.g. a schema without
    // tables, or has skills disabled) keeps them: only a target that is no
    // longer configured is stale.
    if (cleanStaleTargets && !isDryRun) {
      for (const [skillsDir, skillNames] of skillNamesByDir) {
        const removedSkills = removeStaleGeneratedSkills(
          skillsDir,
          Array.from(skillNames),
          names,
        );
        if (verbose) {
          for (const skillName of removedSkills) {
            console.log(`Removed stale generated skill: ${skillName}`);
          }
        }
      }
    }
  } finally {
    for (const shared of sharedSources.values()) {
      const keepDb = Object.values(configs).some((c) => c.db?.keepDb);
      // Release pg-cache pool for this ephemeral database before dropping
      // deployPgpm() caches connections that must be closed first
      pgCache.delete(shared.ephemeralDb.config.database);
      await pgCache.waitForDisposals();
      shared.ephemeralDb.teardown({ keepDb });
    }
  }

  return { results, hasError, ...(errors.length ? { errors } : {}) };
}
