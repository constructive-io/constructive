import 'graphile-build';
import 'graphile-build-pg';

import type { PgCodecAnyScalar } from '@dataplan/pg';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLScalarLiteralParser, GraphQLScalarValueParser } from 'graphql';

/**
 * The text forms Postgres 18 reads as bigint (int8in) and numeric (numeric_in).
 *
 * graphile-build's BigInt and BigFloat take any text and hand it to Postgres as
 * is. Text that Postgres cannot read failed inside the operation, and the error
 * came back as an internal one. These rules match Postgres' own, so a value
 * refused here would have been refused there too.
 *
 * - Space around the number is skipped: space, tab, newline, vertical tab,
 *   form feed and carriage return. Other characters are not space.
 * - A sign may lead the number. Digits are 0-9 only.
 * - One underscore may stand between two digits (1_000), also after the
 *   prefix of 0x / 0o / 0b (0x_FF), but not at the end, nor next to the
 *   decimal point or the e of an exponent.
 * - bigint takes whole numbers, written in decimal or with a 0x, 0o or 0b
 *   prefix (either case), from -9223372036854775808 to 9223372036854775807.
 * - numeric also takes a decimal point (1., .5), an exponent (1e5, 1E-5),
 *   NaN (no sign) and Infinity or inf (with or without a sign), in any case.
 *
 * Postgres also refuses numeric text that is well formed but too large to
 * store, such as 1e1000000. That is left to Postgres.
 */

const SPACE = '[ \\t\\n\\v\\f\\r]*';
const DIGITS = '[0-9]+(?:_[0-9]+)*';
const NON_DECIMAL = '0(?:[xX](?:_?[0-9a-fA-F])+|[oO](?:_?[0-7])+|[bB](?:_?[01])+)';

const INT8_TEXT = new RegExp(`^${SPACE}([+-]?)(${DIGITS}|${NON_DECIMAL})${SPACE}$`);
const NUMERIC_TEXT = new RegExp(
  `^${SPACE}[+-]?(?:(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?|${NON_DECIMAL})${SPACE}$`
);
const NUMERIC_SPECIAL = new RegExp(`^${SPACE}(?:nan|[+-]?inf(?:inity)?)${SPACE}$`, 'i');

const INT8_MIN = -(2n ** 63n);
const INT8_MAX = 2n ** 63n - 1n;

/** Whether Postgres reads `text` as a bigint. */
export function isInt8Text(text: string): boolean {
  const match = INT8_TEXT.exec(text);
  if (!match) return false;
  const [, sign, number] = match;
  // BigInt() reads 0x / 0o / 0b and leading zeros, but not underscores or a sign.
  const magnitude = BigInt(number.replace(/_/g, ''));
  const value = sign === '-' ? -magnitude : magnitude;
  return value >= INT8_MIN && value <= INT8_MAX;
}

/** Whether Postgres reads `text` as a numeric, leaving out size limits. */
export function isNumericText(text: string): boolean {
  return NUMERIC_TEXT.test(text) || NUMERIC_SPECIAL.test(text);
}

type PgNumberType = 'int8' | 'numeric';

const isPgNumberText: Record<PgNumberType, (text: string) => boolean> = {
  int8: isInt8Text,
  numeric: isNumericText
};

const expected: Record<PgNumberType, string> = {
  int8: 'a whole number between -9223372036854775808 and 9223372036854775807',
  numeric: 'a number such as 42, -0.5 or 1.5e10'
};

/**
 * The Postgres type that reads a scalar's text: bigint for BigInt, numeric for
 * BigFloat. A domain over bigint or numeric gets its own scalar, which
 * graphile-build-pg copies from BigInt or BigFloat before this hook runs;
 * Postgres reads a domain's text as its base type does.
 */
function pgNumberType(
  build: Pick<GraphileBuild.Build, 'inflection' | 'allPgCodecs' | 'getGraphQLTypeNameByPgCodec'>,
  typeName: string
): PgNumberType | null {
  if (typeName === build.inflection.builtin('BigInt')) return 'int8';
  if (typeName === build.inflection.builtin('BigFloat')) return 'numeric';
  for (const codec of build.allPgCodecs ?? []) {
    const base = codec.domainOfCodec;
    if (!base || base.arrayOfCodec || base.rangeOfCodec) continue;
    if (build.inflection.scalarCodecTypeName(codec as PgCodecAnyScalar) !== typeName) continue;
    if (build.getGraphQLTypeNameByPgCodec(codec, 'input') !== typeName) continue;
    const baseTypeName = build.getGraphQLTypeNameByPgCodec(base, 'input');
    return baseTypeName && baseTypeName !== typeName ? pgNumberType(build, baseTypeName) : null;
  }
  return null;
}

/**
 * NumericScalarInputPlugin - Refuses BigInt and BigFloat input that Postgres
 * cannot read, with the request, before anything runs.
 *
 * The scalars keep their parsing: a value Postgres can read gives the same text
 * as before. Only text Postgres would refuse, and values that are neither a
 * string nor a number (true, an object, a list), are refused here. The
 * refusal names the type and never holds the value sent.
 *
 * Date and time scalars are left alone: what Postgres reads as a date or a time
 * depends on session settings (DateStyle) and the server's time zone names.
 */
export const NumericScalarInputPlugin: GraphileConfig.Plugin = {
  name: 'NumericScalarInputPlugin',
  version: '1.0.0',
  description: 'Refuses BigInt and BigFloat input that PostgreSQL cannot read before the operation runs',

  schema: {
    hooks: {
      GraphQLScalarType(config, build) {
        const pgType = pgNumberType(build, config.name);
        const { parseValue, parseLiteral } = config;
        if (!pgType || !parseValue || !parseLiteral) {
          return config;
        }

        const { GraphQLError } = build.graphql;
        const isValid = isPgNumberText[pgType];
        const message = `Invalid ${config.name}, expected ${expected[pgType]}`;

        // A GraphQLError, so the server reads the refusal as a fault in the
        // request and passes it on; any other error would be masked.
        const checkedParseValue: GraphQLScalarValueParser<unknown> = (value) => {
          // true or an object would become the text "true" or "[object Object]".
          if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
            throw new GraphQLError(message);
          }
          const text = parseValue(value);
          if (typeof text !== 'string' || !isValid(text)) {
            throw new GraphQLError(message);
          }
          return text;
        };

        // A literal of another kind (5, true) keeps the refusal it had.
        const checkedParseLiteral: GraphQLScalarLiteralParser<unknown> = (ast, variables) => {
          const text = parseLiteral(ast, variables);
          if (typeof text !== 'string' || !isValid(text)) {
            // The node gives the refusal its place in the query; BAD_USER_INPUT
            // stays on the error because grafserv sends validation errors
            // directly without calling formatError.
            throw new GraphQLError(message, {
              nodes: ast,
              extensions: { code: 'BAD_USER_INPUT' }
            });
          }
          return text;
        };

        return { ...config, parseValue: checkedParseValue, parseLiteral: checkedParseLiteral };
      }
    }
  }
};

/**
 * Preset that includes the NumericScalarInputPlugin.
 */
export const NumericScalarInputPreset: GraphileConfig.Preset = {
  plugins: [NumericScalarInputPlugin]
};
