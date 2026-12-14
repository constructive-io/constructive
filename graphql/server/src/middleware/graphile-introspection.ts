import type { GraphileOptions } from '@constructive-io/graphql-types';
import { type GraphileConfig, resolvePreset } from 'graphile-config';
import { makePgService } from 'graphile-settings';
import type { Pool } from 'pg';

import { IdleReleasingPgSubscriber } from './pg-subscriber';

export interface IntrospectionWiring {
  pgService: GraphileConfig.PgServiceConfiguration;
  /** Value for `preset.gather.pgMultipassIntrospection`; the server always uses multipass. */
  pgMultipassIntrospection: true;
  /** Plugins the handler preset must include. */
  plugins: GraphileConfig.Plugin[];
}

type ResolvedCallerPreset = GraphileConfig.ResolvedPreset | undefined;

/**
 * An API exposes at least one user schema: reject an empty list (multipass
 * would build an empty API from it), empty names, NUL bytes and
 * PostgreSQL's system schemas (`information_schema` and the reserved `pg_`
 * prefix) before any introspection runs.
 */
const assertExposableSchemas = (schemas: string[]): void => {
  if (!Array.isArray(schemas) || schemas.length === 0) {
    throw new Error('An API must expose at least one schema');
  }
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
 * Fails the build when introspection did not return every API schema, instead
 * of caching a schema that silently lacks it. Multipass returns the namespace
 * of every exposed schema, including empty ones, so a missing namespace means
 * the schema does not exist or the introspection result is incomplete.
 */
export const makeIntrospectedSchemasPlugin = (
  serviceName: string,
  schemas: readonly string[]
): GraphileConfig.Plugin => ({
  name: 'IntrospectedSchemasPlugin',
  version: '1.0.0',
  description: 'Fails the build when introspection did not return every API schema',
  gather: {
    hooks: {
      pgIntrospection_introspection(_info, event) {
        if (event.serviceName !== serviceName) return;
        const returned = new Set(
          event.introspection.namespaces.map((namespace) => namespace.nspname)
        );
        const missing = schemas.filter((schema) => !returned.has(schema));
        if (missing.length > 0) {
          throw new Error(
            `Introspection did not return API schema(s): ${missing.join(', ')}`
          );
        }
      }
    }
  }
});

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
    pgMultipassIntrospection: true,
    plugins: [makeIntrospectedSchemasPlugin(pgService.name ?? 'main', schemas)]
  };
};
