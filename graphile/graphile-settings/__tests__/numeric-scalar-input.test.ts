import { constant } from 'grafast';
import { defaultPreset, makeSchema } from 'graphile-build';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLScalarType, GraphQLSchema, ValueNode } from 'graphql';
import { GraphQLError, Kind, parseValue as parseValueNode } from 'graphql';

import { NumericScalarInputPlugin } from '../src/plugins/numeric-scalar-input';

/** Gives Query a field whose arguments use the common scalars, so the schema holds them. */
const ScalarArgumentsPlugin: GraphileConfig.Plugin = {
  name: 'ScalarArgumentsPlugin',
  version: '0.0.0',
  schema: {
    hooks: {
      GraphQLObjectType_fields(fields, build, context) {
        if (!context.scope.isRootQuery) return fields;
        const { inflection, graphql } = build;
        const argument = (name: string) => ({ type: build.getInputTypeByName(inflection.builtin(name)) });
        return build.extend(
          fields,
          {
            scalars: {
              type: graphql.GraphQLString,
              args: {
                int8: argument('BigInt'),
                numeric: argument('BigFloat'),
                datetime: argument('Datetime'),
                uuid: argument('UUID')
              },
              plan: () => constant('ok')
            }
          },
          'ScalarArgumentsPlugin'
        );
      }
    }
  }
};

const schemaWith = async (plugins: GraphileConfig.Plugin[]): Promise<GraphQLSchema> =>
  (await makeSchema({ extends: [defaultPreset], plugins: [ScalarArgumentsPlugin, ...plugins] })).schema;

const BIGINT_REFUSAL =
  'Invalid BigInt, expected a whole number between -9223372036854775808 and 9223372036854775807';
const BIGFLOAT_REFUSAL = 'Invalid BigFloat, expected a number such as 42, -0.5 or 1.5e10';

let checked: GraphQLSchema;
let original: GraphQLSchema;

beforeAll(async () => {
  checked = await schemaWith([NumericScalarInputPlugin]);
  original = await schemaWith([]);
});

const scalar = (schema: GraphQLSchema, name: string) => schema.getType(name) as GraphQLScalarType;

/** The error a call throws, or undefined. */
const thrown = (call: () => unknown): unknown => {
  try {
    call();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('NumericScalarInputPlugin', () => {
  // Text and numbers Postgres reads: the scalars give what they gave before.
  const BIGINT_VALID: unknown[] = [
    '42', ' 42 ', '\t-7\n', '+0', '007', '1_000', '0x1F', '0X_ff', '-0o17', '0b1_0',
    '9223372036854775807', '-9223372036854775808', '-0x8000000000000000', 8000, -0, 2 ** 53, 10n
  ];
  const BIGFLOAT_VALID: unknown[] = [
    ...BIGINT_VALID, '1.', '.5', '-.5e-3', '1_000.5', '1e5_0', '1E+5', 'NaN', ' nan ', 'Infinity',
    '-inf', '+INF', '9223372036854775808', '1e1000000', 0.1, 1e21, 1e-7, NaN, Infinity, -Infinity
  ];

  it.each([
    ['BigInt', BIGINT_VALID],
    ['BigFloat', BIGFLOAT_VALID]
  ])('gives the same text as before for every value %s took', (name, values) => {
    for (const value of values) {
      const before = scalar(original, name).parseValue(value);
      expect([value, scalar(checked, name).parseValue(value)]).toEqual([value, before]);
      expect(typeof before).toBe('string');
      if (typeof value === 'string') {
        const literal = { kind: Kind.STRING, value } as const;
        expect(scalar(checked, name).parseLiteral(literal, undefined)).toBe(
          scalar(original, name).parseLiteral(literal, undefined)
        );
      }
    }
  });

  it.each([
    ['BigInt', BIGINT_REFUSAL, ['abc', '', ' ', '1.5', '1e3', 'NaN', '9223372036854775808', '1_', '0x', 1.5, 1e21, NaN]],
    ['BigFloat', BIGFLOAT_REFUSAL, ['abc', '', '1,5', '1__0', '+NaN', 'infinit', '0x1.5', '1e', '\u00a01', '1\u0000']],
    ['BigFloat', BIGFLOAT_REFUSAL, [true, false, {}, { value: 1 }, [5], ['1'], new String('1')]]
  ])('refuses what Postgres cannot read as %s, without the value', (name, refusal, values) => {
    for (const value of values) {
      const error = thrown(() => scalar(checked, name).parseValue(value));
      expect([value, error]).toEqual([value, expect.any(GraphQLError)]);
      expect((error as GraphQLError).message).toBe(refusal);
    }
  });

  it('refuses text written in the query at its place in the query', () => {
    const node = parseValueNode('"12abc"');
    const error = thrown(() => scalar(checked, 'BigFloat').parseLiteral(node, undefined)) as GraphQLError;
    expect(error).toBeInstanceOf(GraphQLError);
    expect(error.message).toBe(BIGFLOAT_REFUSAL);
    expect(error.locations).toEqual([{ line: 1, column: 1 }]);
    expect(error.extensions).toEqual({ code: 'BAD_USER_INPUT' });
  });

  it('keeps the refusal of a literal that is not a string', () => {
    for (const source of ['5', '1.5', 'true', '[1]', '{ a: 1 }']) {
      const node: ValueNode = parseValueNode(source);
      for (const name of ['BigInt', 'BigFloat']) {
        const before = thrown(() => scalar(original, name).parseLiteral(node, undefined)) as GraphQLError;
        const after = thrown(() => scalar(checked, name).parseLiteral(node, undefined)) as GraphQLError;
        expect(before).toBeInstanceOf(GraphQLError);
        expect(after.message).toBe(before.message);
      }
    }
  });

  it('leaves the other scalars alone', () => {
    expect(scalar(checked, 'Datetime').parseValue('01/02/2026')).toBe('01/02/2026');
    expect(scalar(checked, 'Datetime').parseValue('tomorrow')).toBe('tomorrow');
    expect(thrown(() => scalar(checked, 'UUID').parseValue('abc'))).toEqual(
      thrown(() => scalar(original, 'UUID').parseValue('abc'))
    );
  });
});
