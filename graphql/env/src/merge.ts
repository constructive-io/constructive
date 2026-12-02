import { constructiveGraphqlDefaults,ConstructiveOptions } from '@constructive-io/graphql-types';
import { getEnvOptions as getPgpmEnvOptions, loadConfigSync, replaceArrays } from '@pgpmjs/env';
import deepmerge from 'deepmerge';

import { normalizeGraphileBuildLimits } from './build-limits';
import { getGraphQLEnvVars } from './env';
import { normalizeGrafastCacheLimits } from './grafast-cache-limits';
import { normalizeServerHttp } from './server-http';
import { normalizeServerShutdown } from './server-shutdown';
import { normalizeServerWebSockets } from './server-websockets';

/**
 * Get Constructive environment options by merging:
 * 1. Core PGPM defaults (from @pgpmjs/env)
 * 2. GraphQL defaults (from @constructive-io/graphql-types)
 * 3. Config file options (including GraphQL options)
 * 4. Environment variables (both core and GraphQL)
 * 5. Runtime overrides
 * 
 * This is the main entry point for Constructive packages that need
 * both core PGPM options and GraphQL/Graphile options.
 * 
 * @param overrides - Runtime overrides to apply last
 * @param cwd - Working directory for config file resolution
 * @param env - Environment object to read from (defaults to process.env for backwards compatibility)
 */
export const getEnvOptions = (
  overrides: Partial<ConstructiveOptions> = {}, 
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env
): ConstructiveOptions => {
  // Get core PGPM options (includes pgpmDefaults + config + core env vars)
  const coreOptions = getPgpmEnvOptions({}, cwd, env);
  
  // Get GraphQL-specific env vars
  const graphqlEnvOptions = getGraphQLEnvVars(env);
  
  // Load config again to get any GraphQL-specific config
  // Config files can contain Constructive options (graphile, features, api, sms)
  // even though loadConfigSync returns PgpmOptions type
  const configOptions = loadConfigSync(cwd) as Partial<ConstructiveOptions>;
  
  // Merge in order: core -> graphql defaults -> config (for graphql keys) -> graphql env -> overrides
  const options = deepmerge.all([
    coreOptions,
    constructiveGraphqlDefaults,
    // Only merge graphql-related keys from config (if present)
    {
      ...(configOptions.perfRunId !== undefined && { perfRunId: configOptions.perfRunId }),
      ...(configOptions.graphile && { graphile: configOptions.graphile }),
      ...(configOptions.features && { features: configOptions.features }),
      ...(configOptions.api && { api: configOptions.api }),
      ...(configOptions.sms && { sms: configOptions.sms }),
    },
    graphqlEnvOptions,
    overrides
  ], {
    arrayMerge: replaceArrays
  }) as ConstructiveOptions;

  const grafastCache = normalizeGrafastCacheLimits(
    options.graphile?.grafastCache
  );
  if (grafastCache !== undefined && options.graphile) {
    options.graphile = { ...options.graphile, grafastCache };
  }
  const buildLimits = normalizeGraphileBuildLimits(options.graphile?.buildLimits);
  if (buildLimits !== undefined && options.graphile) {
    options.graphile = { ...options.graphile, buildLimits };
  }
  const http = normalizeServerHttp(options.server?.http);
  if (http !== undefined && options.server) {
    options.server = { ...options.server, http };
  }
  const shutdown = normalizeServerShutdown(options.server?.shutdown);
  if (shutdown !== undefined && options.server) {
    options.server = { ...options.server, shutdown };
  }
  const websockets = normalizeServerWebSockets(options.server?.websockets);
  if (websockets !== undefined && options.server) {
    options.server = { ...options.server, websockets };
  }
  if (options.perfRunId !== undefined &&
      (typeof options.perfRunId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(options.perfRunId))) {
    throw new Error('perfRunId must contain 1–64 letters, digits, underscores or hyphens');
  }
  return options;
};

/**
 * Alias - same as getEnvOptions
 */
export const getConstructiveEnvOptions = getEnvOptions;
