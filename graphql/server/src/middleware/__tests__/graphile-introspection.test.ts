import type { GraphileConfig } from 'graphile-config';
import type { Pool } from 'pg';

jest.mock('graphile-settings', () => {
  const { makePgService } = jest.requireActual('postgraphile/adaptors/pg');
  return { makePgService: jest.fn(makePgService) };
});

import { makePgService } from 'graphile-settings';

import { makeIntrospectedSchemasPlugin, makeIntrospectionWiring } from '../graphile-introspection';

const pool = {} as Pool;

describe('Graphile introspection wiring', () => {
  beforeEach(() => {
    jest.mocked(makePgService).mockClear();
  });

  it('turns on multipass introspection by default', () => {
    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], undefined);

    expect(wiring.pgMultipassIntrospection).toBe(true);
    expect(wiring.pgService).toMatchObject({
      name: 'main',
      schemas: ['tenant_a']
    });
    expect(wiring.pgService.pgSettingsForIntrospection).toBeUndefined();
  });

  it('accepts an explicit true', () => {
    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], {
      preset: { gather: { pgMultipassIntrospection: true } }
    });

    expect(wiring.pgMultipassIntrospection).toBe(true);
  });

  it('rejects disabling multipass introspection before creating a service', () => {
    expect(() =>
      makeIntrospectionWiring(pool, ['tenant_a'], {
        preset: { gather: { pgMultipassIntrospection: false } }
      })
    ).toThrow('Multipass introspection cannot be disabled for the server');
    expect(makePgService).not.toHaveBeenCalled();
  });

  it('validates the value that wins nested preset precedence', () => {
    const disabledLast: GraphileConfig.Preset = {
      extends: [{ gather: { pgMultipassIntrospection: true } }],
      gather: { pgMultipassIntrospection: false }
    };
    expect(() =>
      makeIntrospectionWiring(pool, ['tenant_a'], { extends: [disabledLast] })
    ).toThrow('Multipass introspection cannot be disabled for the server');

    const enabledLast: GraphileConfig.Preset = {
      extends: [{ gather: { pgMultipassIntrospection: false } }],
      gather: { pgMultipassIntrospection: true }
    };
    expect(
      makeIntrospectionWiring(pool, ['tenant_a'], { extends: [enabledLast] })
        .pgMultipassIntrospection
    ).toBe(true);
  });

  it.each([
    ['pg_catalog', "Cannot expose system schema 'pg_catalog'"],
    ['pg_toast', "Cannot expose system schema 'pg_toast'"],
    ['information_schema', "Cannot expose system schema 'information_schema'"],
    ['', 'API schemas must be non-empty strings'],
    ['tenant\0a', 'API schemas must not contain NUL bytes']
  ])('rejects exposing %p before creating a service', (schema, message) => {
    expect(() => makeIntrospectionWiring(pool, ['tenant_a', schema], undefined)).toThrow(message);
    expect(makePgService).not.toHaveBeenCalled();
  });

  it('rejects an API with no schemas before creating a service', () => {
    expect(() => makeIntrospectionWiring(pool, [], undefined)).toThrow(
      'An API must expose at least one schema'
    );
    expect(makePgService).not.toHaveBeenCalled();
  });

  it('accepts user schemas whose names only start like system schemas', () => {
    expect(() =>
      makeIntrospectionWiring(pool, ['pgpm_migrate', 'information_schema_copy'], undefined)
    ).not.toThrow();
  });

  it.each([['yes'], [1], [{ main: true }]])('rejects a non-boolean value %p', (value: unknown) => {
    expect(() =>
      makeIntrospectionWiring(pool, ['tenant_a'], {
        preset: {
          gather: {
            pgMultipassIntrospection: value as never
          }
        }
      })
    ).toThrow('gather.pgMultipassIntrospection must be a boolean');
  });

  it('includes a plugin that checks the introspected schemas', () => {
    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], undefined);
    expect(wiring.plugins.map((plugin) => plugin.name)).toEqual(['IntrospectedSchemasPlugin']);
  });

  it('preserves the configured introspection role', () => {
    const wiring = makeIntrospectionWiring(
      pool,
      ['tenant_a'],
      undefined,
      'tenant_introspector'
    );
    expect(wiring.pgService.pgSettingsForIntrospection).toEqual({
      role: 'tenant_introspector'
    });
  });
});

describe('IntrospectedSchemasPlugin', () => {
  type IntrospectionEvent = {
    serviceName: string;
    introspection: { namespaces: { nspname: string }[] };
  };
  const runHook = (schemas: string[], event: IntrospectionEvent): void => {
    const hook = makeIntrospectedSchemasPlugin('main', schemas).gather?.hooks
      ?.pgIntrospection_introspection as unknown as (info: unknown, event: IntrospectionEvent) => void;
    hook({}, event);
  };
  const namespaces = (...names: string[]) => names.map((nspname) => ({ nspname }));

  it('accepts a result that contains every API schema', () => {
    expect(() =>
      runHook(['tenant_a', 'tenant_b'], {
        serviceName: 'main',
        introspection: { namespaces: namespaces('tenant_a', 'tenant_b', 'pg_catalog') }
      })
    ).not.toThrow();
  });

  it('fails the build when an API schema is missing from the result', () => {
    expect(() =>
      runHook(['tenant_a', 'tenant_b', 'tenant_c'], {
        serviceName: 'main',
        introspection: { namespaces: namespaces('tenant_a') }
      })
    ).toThrow('Introspection did not return API schema(s): tenant_b, tenant_c');
  });

  it('ignores other services', () => {
    expect(() =>
      runHook(['tenant_a'], {
        serviceName: 'secondary',
        introspection: { namespaces: [] }
      })
    ).not.toThrow();
  });
});
