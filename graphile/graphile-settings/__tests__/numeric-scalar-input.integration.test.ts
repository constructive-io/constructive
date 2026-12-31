import type { GraphQLQueryFnObj, GraphQLResponse } from 'graphile-test';
import { getConnectionsObject, seed } from 'graphile-test';

import { isInt8Text, isNumericText } from '../src/plugins/numeric-scalar-input';
import { ConstructivePreset } from '../src/presets/constructive-preset';

jest.setTimeout(120000);

// BigInt (bigint) and BigFloat (numeric) took any text and passed it to
// Postgres, so a malformed number failed inside the mutation and came back as
// an internal error. It is now refused with the request, before anything runs.
const numericSchema = `
  CREATE SCHEMA numeric_input;
  CREATE DOMAIN numeric_input.price AS numeric CHECK (VALUE >= 0);
  CREATE TABLE numeric_input.measurements (
    id serial PRIMARY KEY,
    amount numeric,
    total bigint,
    price numeric_input.price
  );
  INSERT INTO numeric_input.measurements (amount, total, price) VALUES (1.5, 123, 2);
`;

const BIGINT_REFUSAL =
  'Invalid BigInt, expected a whole number between -9223372036854775808 and 9223372036854775807';
const BIGFLOAT_REFUSAL = 'Invalid BigFloat, expected a number such as 42, -0.5 or 1.5e10';
const PRICE_REFUSAL = 'Invalid Price, expected a number such as 42, -0.5 or 1.5e10';

type Response = GraphQLResponse<Record<string, unknown>>;

const CREATE = `
  mutation ($input: CreateMeasurementInput!) {
    createMeasurement(input: $input) { measurement { id amount total price } }
  }
`;

let teardown: () => Promise<void>;
let query: GraphQLQueryFnObj;
let pg: Awaited<ReturnType<typeof getConnectionsObject>>['pg'];

beforeAll(async () => {
  const connections = await getConnectionsObject(
    {
      schemas: ['numeric_input'],
      preset: { extends: [ConstructivePreset] },
      useRoot: true
    },
    [
      seed.fn(async ({ pg }) => {
        await pg.query(numericSchema);
      })
    ]
  );
  teardown = connections.teardown;
  query = connections.query;
  pg = connections.pg;
});

afterAll(async () => {
  await teardown?.();
});

// ============================================================================
// THE TEXT POSTGRES READS
// ============================================================================

const INT8_MAX = 2n ** 63n - 1n;
const INT8_MIN = -(2n ** 63n);

/** Each way of writing a whole number Postgres knows, with its sign. */
const written = (value: bigint): string[] => {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;
  return [
    `${sign}${magnitude}`,
    `${sign}0x${magnitude.toString(16)}`,
    `${sign}0O${magnitude.toString(8)}`,
    `${sign}0b${magnitude.toString(2)}`,
    `${sign}${magnitude.toString().replace(/\B(?=(\d{3})+$)/g, '_')}`
  ];
};

// Hand-written cases: each rule, from both sides.
const EDGE_CASES = [
  // Space: the six ASCII space characters count, nothing else does.
  '1', ' 1 ', '\t1\n', '\v1\f', '\r1\r', '  ', '',
  '\u00a01', '1\u00a0', '\u20031', '\u00851', '\u30001', '\ufeff1', '\u200b1', '1 2', '1\t2',
  // Sign.
  '+1', '-1', '+-1', '--1', '- 1', '+', '-', '1-', '1+',
  // Digits: ASCII only.
  '\u0661', '\uff11', '1\uff11', '\u00b2', '\u{1d7d9}', 'a', 'abc', '1a', '1,5', '1 000',
  // Underscores: between digits only.
  '1_000', '1_000_000', '1__000', '_1', '1_', '_', '1_000.5', '1.5_5', '.5_5', '5._5', '5_.5',
  '._5', '0_1', '1e5_0', '1e_5', '1e5_', '1_e5', '1e+_5', '0x_1', '0x1_', '0x1__2', '0x_', '0o_7',
  '0b_1', '0b1_0', '0_x1', '-_1', '+_1',
  // Decimal point.
  '.', '1.', '.5', '-.5', '+.5', '1.2.3', '..5', '1..', '0.', '-0.0', '1.e5', '.e3', '1.e',
  // Exponent.
  'e5', 'E5', '1e', '1E', '1e+', '1e-', '1e5', '1E5', '1e+5', '1e-5', '1e05', '1e-0', '1e5.5',
  '5.e3', '1ee5', '1e5e5', '1e 5', '1 e5', '0e5', '0E-5', '1e131071', '1e-16383', '0e999999999',
  // NaN and Infinity, in any case; NaN takes no sign.
  'NaN', 'nan', 'NAN', 'nAn', ' NaN ', '+NaN', '-NaN', 'NaNx', 'Na', 'NaN1',
  'Infinity', 'infinity', 'INFINITY', '-Infinity', '+Infinity', 'inf', 'INF', '-inf', '+inf',
  'Inf ', ' -inf', 'infinit', 'infinityx', 'infx', 'in', '+-inf', '-NaN ', 'Infinity1',
  '\u0131nf', '\u0130nf', '\uff49\uff4e\uff46', 'N\u0430N',
  // Non-decimal integers: prefix in either case, at least one digit of the base.
  '0x1F', '0X1f', '-0x1F', '+0x1F', '0x', '0X', '0xG', '0x1.5', '0x1e5', '0x-1', '0x 1', '0 x1',
  '00x1', '.0x1', '0x1p3', '0b101', '0B1', '0b102', '0b', '0b2', '-0b1', '0o17', '0O7', '0o8',
  '0o', '0q1', '0d1', '0x1F ', ' 0x1F', '0xFFFFFFFFFFFFFFFFFFFFFFFF',
  // Leading zeros.
  '0', '-0', '+0', '00', '007', '-007', '0000000000000000000000000000001',
  // bigint range, written each way, on both sides of each end.
  ...written(INT8_MAX),
  ...written(INT8_MAX + 1n),
  ...written(INT8_MIN),
  ...written(INT8_MIN - 1n),
  ...written(2n ** 64n),
  `000000000000000000000${INT8_MAX}`,
  `+${INT8_MAX}`,
  '-0x8000000000000000',
  '0x8000000000000000',
  // What JavaScript numbers sent as variables turn into.
  ...[8000, -0, 0.1, 1.5, 1e21, -1e21, 1e-7, 2 ** 53 + 2, Number.MAX_VALUE, NaN, Infinity, -Infinity].map(
    (n) => '' + n
  )
];

// Well formed, but too large or too small for numeric to store. Postgres
// refuses these with numeric_value_out_of_range (22003); the API leaves them
// to Postgres.
const NUMERIC_SIZE_CASES = [
  '1e1000000',
  '-1e1000000',
  '1e-1000000',
  '1e131072',
  '1e-16384',
  '1e1073741823',
  '1e1073741824',
  '0e1073741824',
  `1${'0'.repeat(131072)}`
];

/** A small seeded generator, so every run checks the same strings. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const generated = (): string[] => {
  const next = random(20261219);
  function pick<T>(items: readonly T[]): T {
    return items[Math.floor(next() * items.length)];
  }
  const strings: string[] = [];

  // Every string of up to three characters from a small alphabet.
  const small = [' ', '+', '-', '_', '.', 'e', '0', '1', '9', 'x', 'b', 'o', 'f', 'i', 'n', 'a'];
  let level = [''];
  for (let length = 1; length <= 3; length++) {
    level = level.flatMap((prefix) => small.map((c) => prefix + c));
    strings.push(...level);
  }

  // Random strings over the characters numbers are written with.
  const alphabet = ' \t+-_.eE0123456789xXoObBaAfFiInNtTyY';
  for (let i = 0; i < 3000; i++) {
    const length = 1 + Math.floor(next() * 12);
    let text = '';
    for (let j = 0; j < length; j++) text += pick([...alphabet]);
    strings.push(text);
  }

  // Strings shaped like numbers, some broken in one place.
  const digits = (chars: string, max: number) => {
    let text = '';
    const length = Math.floor(next() * max);
    for (let i = 0; i < length; i++) {
      if (i > 0 && next() < 0.15) text += next() < 0.8 ? '_' : '__';
      text += pick([...chars]);
    }
    if (next() < 0.05) text = next() < 0.5 ? `_${text}` : `${text}_`;
    return text;
  };
  for (let i = 0; i < 3000; i++) {
    const space = () => pick(['', '', '', ' ', '\t', '\n ', '\r', '\v', '\f']);
    const sign = pick(['', '', '', '+', '-', '+-']);
    let body: string;
    const shape = next();
    if (shape < 0.5) {
      body = digits('0123456789', 22);
      if (next() < 0.4) body += `.${digits('0123456789', 5)}`;
      if (next() < 0.3) body += `${pick(['e', 'E'])}${pick(['', '+', '-'])}${digits('0123456789', 4)}`;
    } else if (shape < 0.8) {
      const [prefix, chars] = pick([
        ['0x', '0123456789abcdefABCDEF'],
        ['0X', '0123456789abcdefg'],
        ['0o', '012345678'],
        ['0O', '01234567'],
        ['0b', '012'],
        ['0B', '01']
      ]);
      body = `${prefix}${digits(chars, 66)}`;
    } else if (shape < 0.9) {
      const value = INT8_MAX - 3n + BigInt(Math.floor(next() * 7));
      body = pick(written(next() < 0.5 ? value : -value - 1n));
    } else {
      const word = pick(['nan', 'inf', 'infinity']);
      body = [...word.slice(0, 1 + Math.floor(next() * word.length))]
        .map((c) => (next() < 0.5 ? c.toUpperCase() : c))
        .join('');
    }
    let text = `${space()}${sign}${body}${space()}`;
    if (next() < 0.1) {
      const at = Math.floor(next() * (text.length + 1));
      text = text.slice(0, at) + pick([...alphabet]) + text.slice(at);
    }
    strings.push(text);
  }
  return strings;
};

describe('the text Postgres reads as numeric and bigint', () => {
  let rows: { s: string; numeric: boolean; int8: boolean; numeric_error: string | null }[];

  beforeAll(async () => {
    const corpus = [...new Set([...EDGE_CASES, ...NUMERIC_SIZE_CASES, ...generated()])];
    const result = await pg.query(
      `SELECT s,
              pg_input_is_valid(s, 'numeric') AS numeric,
              pg_input_is_valid(s, 'int8') AS int8,
              (pg_input_error_info(s, 'numeric')).sql_error_code AS numeric_error
         FROM unnest($1::text[]) AS s`,
      [corpus]
    );
    rows = result.rows;
    expect(rows).toHaveLength(corpus.length);
  });

  const show = (s: string) => (s.length > 40 ? `${JSON.stringify(s.slice(0, 40))}...` : JSON.stringify(s));

  it('reads bigint text exactly as Postgres does', () => {
    const wrong = rows.filter((row) => isInt8Text(row.s) !== row.int8);
    expect(wrong.map((row) => `${show(row.s)}: postgres ${row.int8}`)).toEqual([]);
  });

  it('accepts all numeric text Postgres accepts', () => {
    const refused = rows.filter((row) => row.numeric && !isNumericText(row.s));
    expect(refused.map((row) => show(row.s))).toEqual([]);
  });

  it('refuses all numeric text Postgres refuses, apart from the size limits', () => {
    const accepted = rows.filter((row) => !row.numeric && isNumericText(row.s));
    const notSize = accepted.filter((row) => row.numeric_error !== '22003');
    expect(notSize.map((row) => `${show(row.s)}: ${row.numeric_error}`)).toEqual([]);
    // The listed size cases are the documented difference.
    for (const s of NUMERIC_SIZE_CASES) {
      expect(accepted.map((row) => row.s)).toContain(s);
    }
  });

  it('checks a corpus with both sides of each rule', () => {
    expect(rows.filter((row) => row.int8).length).toBeGreaterThan(500);
    expect(rows.filter((row) => row.numeric && !row.int8).length).toBeGreaterThan(500);
    expect(rows.filter((row) => !row.numeric).length).toBeGreaterThan(2000);
  });
});

// ============================================================================
// THROUGH THE API
// ============================================================================

describe('BigInt and BigFloat input', () => {
  /** A refusal of the request itself: nothing ran, so there is no data and no path. */
  const expectRequestRefusal = (response: Response, refusal: string) => {
    expect(response.data).toBeUndefined();
    expect(response.errors).toHaveLength(1);
    const [error] = response.errors!;
    expect(error.path).toBeUndefined();
    expect(error.message.endsWith(refusal)).toBe(true);
    return error;
  };

  it.each([
    ['amount', 'abc', BIGFLOAT_REFUSAL],
    ['amount', '1,5', BIGFLOAT_REFUSAL],
    ['amount', '+NaN', BIGFLOAT_REFUSAL],
    ['amount', true, BIGFLOAT_REFUSAL],
    ['amount', { value: 1 }, BIGFLOAT_REFUSAL],
    ['total', 'abc', BIGINT_REFUSAL],
    ['total', '1.5', BIGINT_REFUSAL],
    ['total', '9223372036854775808', BIGINT_REFUSAL],
    ['total', 1e21, BIGINT_REFUSAL],
    ['price', 'abc', PRICE_REFUSAL]
  ])('refuses %s %p in a variable as a request error', async (field, value, refusal) => {
    const response: Response = await query({
      query: CREATE,
      variables: { input: { measurement: { [field]: value } } }
    });
    const error = expectRequestRefusal(response, refusal);
    // graphql-js puts the variable's value before the refusal; the server's
    // formatError takes it out. The refusal itself never holds it.
    expect(error.message).toMatch(
      new RegExp(`^Variable "\\$input" got invalid value .* at "input\\.measurement\\.${field}"; `)
    );
  });

  it.each([
    ['amount', BIGFLOAT_REFUSAL],
    ['total', BIGINT_REFUSAL],
    ['price', PRICE_REFUSAL]
  ])('refuses %s "abc" written in the query', async (field, refusal) => {
    const response: Response = await query({
      query: `mutation { createMeasurement(input: { measurement: { ${field}: "abc" } }) { measurement { id } } }`
    });
    const error = expectRequestRefusal(response, refusal);
    expect(error.message).toBe(refusal);
    expect(error.locations).toEqual([{ line: 1, column: expect.any(Number) }]);
    expect(error.extensions).toEqual({ code: 'BAD_USER_INPUT' });
  });

  it('refuses a malformed number in a filter', async () => {
    const literal: Response = await query({
      query: '{ measurements(where: { amount: { equalTo: "abc" } }) { nodes { id } } }'
    });
    expect(expectRequestRefusal(literal, BIGFLOAT_REFUSAL).message).toBe(BIGFLOAT_REFUSAL);

    const variable: Response = await query({
      query: 'query ($ids: [BigInt!]) { measurements(where: { total: { in: $ids } }) { nodes { id } } }',
      variables: { ids: ['1', 'abc'] }
    });
    expectRequestRefusal(variable, BIGINT_REFUSAL);
  });

  it.each([
    [{ amount: '1_000.5', total: '0x1F', price: ' 42 ' }, ['1000.5', '31', '42']],
    [{ amount: 8000, total: 8000, price: 0.25 }, ['8000', '8000', '0.25']],
    [{ amount: ' 42 ', total: ' 42 ', price: '1e3' }, ['42', '42', '1000']],
    [
      { amount: '-.5e-3', total: '-9223372036854775808', price: 'Infinity' },
      ['-0.0005', '-9223372036854775808', 'Infinity']
    ],
    [{ amount: 'NaN', total: '0b1_0', price: '0o17' }, ['NaN', '2', '15']],
    [
      { amount: 1e21, total: '9_223_372_036_854_775_807', price: '.5' },
      ['1000000000000000000000', '9223372036854775807', '0.5']
    ]
  ])('stores %p as Postgres reads the same text', async (measurement, expected) => {
    const response: Response = await query({ query: CREATE, variables: { input: { measurement } } });
    expect(response.errors).toBeUndefined();
    const id = (response.data!.createMeasurement as { measurement: { id: number } }).measurement.id;
    const stored = await pg.query(
      'SELECT amount::text, total::text, price::text FROM numeric_input.measurements WHERE id = $1',
      [id]
    );
    expect(Object.values(stored.rows[0])).toEqual(expected);
    // What Postgres makes of the text the API sends, read directly.
    const direct = await pg.query(
      'SELECT $1::numeric::text AS amount, $2::bigint::text AS total, $3::numeric::text AS price',
      ['' + measurement.amount, '' + measurement.total, '' + measurement.price]
    );
    expect(Object.values(direct.rows[0])).toEqual(expected);
  });

  it('filters with a valid number as before', async () => {
    const response: Response = await query({
      query: '{ measurements(where: { total: { equalTo: "0x7B" } }) { nodes { amount total } } }'
    });
    expect(response.errors).toBeUndefined();
    expect(response.data).toEqual({ measurements: { nodes: [{ amount: '1.5', total: '123' }] } });
  });
});
