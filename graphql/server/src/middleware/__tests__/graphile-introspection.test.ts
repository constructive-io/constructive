import type { GraphileConfig } from 'graphile-config';
import type { Pool } from 'pg';

jest.mock('graphile-settings', () => {
  const { makePgService } = jest.requireActual('postgraphile/adaptors/pg');
  return { makePgService };
});

import { makeIntrospectionWiring } from '../graphile-introspection';

const pool = {} as Pool;

describe('Graphile introspection wiring', () => {
  it('turns on multipass introspection by default', () => {
    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], undefined);

    expect(wiring.pgMultipassIntrospection).toBe(true);
    expect(wiring.pgService).toMatchObject({
      name: 'main',
      schemas: ['tenant_a']
    });
    expect(wiring.pgService.pgSettingsForIntrospection).toBeUndefined();
  });

  it('keeps an explicit opt-out', () => {
    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], {
      preset: {
        gather: {
          pgMultipassIntrospection: false
        }
      }
    });

    expect(wiring.pgMultipassIntrospection).toBe(false);
  });

  it('uses nested preset precedence for the configured value', () => {
    const nestedPreset: GraphileConfig.Preset = {
      extends: [{ gather: { pgMultipassIntrospection: true } }],
      gather: { pgMultipassIntrospection: false }
    };

    const wiring = makeIntrospectionWiring(pool, ['tenant_a'], {
      extends: [nestedPreset]
    });

    expect(wiring.pgMultipassIntrospection).toBe(false);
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
