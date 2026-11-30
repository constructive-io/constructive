import type { GraphileOptions } from '@constructive-io/graphql-types';
import { type GraphileConfig, resolvePreset } from 'graphile-config';
import { makePgService } from 'graphile-settings';
import type { Pool } from 'pg';

import { IdleReleasingPgSubscriber } from './pg-subscriber';

export interface IntrospectionWiring {
  pgService: GraphileConfig.PgServiceConfiguration;
  /** Value for `preset.gather.pgMultipassIntrospection`; the server always uses multipass. */
  pgMultipassIntrospection: true;
}

type ResolvedCallerPreset = GraphileConfig.ResolvedPreset | undefined;

/**
 * An API exposes only user schemas: reject empty names, NUL bytes and
 * PostgreSQL's system schemas (`information_schema` and the reserved `pg_`
 * prefix) before any introspection runs.
 */
const assertExposableSchemas = (schemas: string[]): void => {
  for (const schema of schemas) {
    if (typeof schema !== 'string' || schema.length === 0) {
      throw new Error('API schemas must be non-empty strings');
    }
    if (schema.includes('\0')) {
      throw new Error('API schemas must not contain NUL bytes');
    }
    if (schema === 'information_schema' || schema.startsWith('pg_')) {
      throw new Error(`Cannot expose system schema '${schema}'`);
    }
  }
};

/**
 * Resolve caller-provided Graphile configuration with the same `extends`
 * precedence used by the eventual schema build.
 */
export const resolveCallerPreset = (
  graphileOptions: GraphileOptions | undefined
): ResolvedCallerPreset => {
  const preset = graphileOptions?.preset;
  const presets: GraphileConfig.Preset[] = [
    ...(graphileOptions?.extends ?? []),
    ...(preset ? [preset as GraphileConfig.Preset] : [])
  ];
  return presets.length > 0 ? resolvePreset({ extends: presets }) : undefined;
};

/**
 * Every server handler uses PostGraphile's multipass introspection, which
 * fetches only the catalog entries reachable from the API's schemas. Upstream
 * leaves it off by default, and single-pass introspection reads the whole
 * database into each cached handler, so the server always turns it on and
 * rejects `gather.pgMultipassIntrospection: false`. Comparisons with
 * whole-database introspection belong outside the server (graphile-schema,
 * the perf harness).
 */
export const makeIntrospectionWiring = (
  pool: Pool,
  schemas: string[],
  graphileOptions: GraphileOptions | undefined,
  introspectionRole?: string
): IntrospectionWiring => {
  const configured = resolveCallerPreset(graphileOptions)?.gather?.pgMultipassIntrospection;

  if (configured !== undefined && typeof configured !== 'boolean') {
    throw new Error('gather.pgMultipassIntrospection must be a boolean');
  }
  if (configured === false) {
    throw new Error(
      'Multipass introspection cannot be disabled for the server: whole-database introspection retains the entire catalog in every cached handler'
    );
  }
  assertExposableSchemas(schemas);

  const pgSettingsForIntrospection = introspectionRole ? { role: introspectionRole } : undefined;
  const pgSubscriber = new IdleReleasingPgSubscriber(pool);
  const pgService = makePgService({ pool, schemas, pgSettingsForIntrospection, pgSubscriber });
  const release = pgService.release;
  pgService.release = async () => {
    pgSubscriber.release();
    await release?.();
  };

  return {
    pgService,
    pgMultipassIntrospection: true
  };
};
