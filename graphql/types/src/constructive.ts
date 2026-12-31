import {
  DeploymentOptions,
  MigrationOptions,
  pgpmDefaults,
  PgpmOptions,
  PgTestConnectionOptions,
  StorageCredentialOptions} from '@pgpmjs/types';
import deepmerge from 'deepmerge';
import { PgConfig, PgPoolConfig } from 'pg-env';

import { CaptchaOptions } from './captcha';
import {
  apiDefaults,
  ApiOptions,
  graphileDefaults,
  graphileFeatureDefaults,
  GraphileFeatureOptions,
  GraphileOptions} from './graphile';
import { LlmOptions } from './llm';
import { ConstructiveServerOptions } from './server';
import { SmsOptions } from './sms';

/**
 * GraphQL-specific options for Constructive
 */
export interface ConstructiveGraphQLOptions {
  /** PostGraphile/Graphile configuration */
  graphile?: GraphileOptions;
  /** Feature flags and toggles for GraphQL */
  features?: GraphileFeatureOptions;
  /** API configuration options */
  api?: ApiOptions;
}

export interface ResolvedPlacement {
  database_id: string;
  host: string;
  port: number;
  dbname: string;
  tls: boolean;
  credential_secret_ref: string;
  generation: string;
  status: string;
}

/**
 * Full Constructive configuration options
 * Extends PgpmOptions with GraphQL/Graphile configuration
 */
export interface ConstructiveOptions extends PgpmOptions, ConstructiveGraphQLOptions {
  /** Test database configuration options */
  db?: Partial<PgTestConnectionOptions>;
  /** PostgreSQL connection configuration, plus pool settings for pg-cache */
  pg?: Partial<PgConfig> & { pool?: PgPoolConfig };
  /** Optional routing database overrides; inherits the served pg configuration. */
  routerPg?: Partial<PgConfig> & {
    pool?: PgPoolConfig;
    /** Compare uncached host lookups without serving routes from the router database. Defaults to false. */
    shadowRead?: boolean;
    /** Resolve and verify tenant database placements for incoming requests. Defaults to false. */
    placementRouting?: boolean;
    resolvePlacementCredentials?: (
      secretRef: string,
      placement: Readonly<ResolvedPlacement>
    ) => { user: string; password?: string } | Promise<{ user: string; password?: string }>;
  };
  /** PostGraphile/Graphile configuration */
  graphile?: GraphileOptions;
  /** HTTP server configuration, including how the GraphQL server shuts down */
  server?: ConstructiveServerOptions;
  /** Feature flags and toggles for GraphQL */
  features?: GraphileFeatureOptions;
  /** API configuration options */
  api?: ApiOptions;
  /** Object-store credentials (coordinates live in storage_module) */
  storage?: StorageCredentialOptions;
  /** Module deployment configuration */
  deployment?: DeploymentOptions;
  /** Migration and code generation options */
  migrations?: MigrationOptions;
  /** LLM provider configuration (embeddings, chat, RAG) */
  llm?: LlmOptions;
  /** SMS provider configuration */
  sms?: SmsOptions;
  /** Verification of a captcha token with Cloudflare Turnstile */
  captcha?: CaptchaOptions;
}

/**
 * Default GraphQL-specific configuration values
 */
export const constructiveGraphqlDefaults: ConstructiveGraphQLOptions = {
  graphile: graphileDefaults,
  features: graphileFeatureDefaults,
  api: apiDefaults
};

/**
 * Full default configuration values for Constructive framework
 * Combines PGPM core defaults with GraphQL/Graphile defaults
 */
export const constructiveDefaults: ConstructiveOptions = deepmerge.all([
  pgpmDefaults,
  constructiveGraphqlDefaults
]) as ConstructiveOptions;
