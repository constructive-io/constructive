import { blueprintProblems } from '../src/blueprint/blueprint-schema';
import { fixedMomentWord, sqlExpressionKind, toFieldDefault } from '../src/blueprint/field-type';
import { createFieldTool, updateFieldTool } from '../src/tools/mutations';

const UUID = '11111111-1111-4111-8111-111111111111';

// A conditional default as a model writes one for an orders table: SQL the field cannot hold as its default.
const CASE_DEFAULT = "CASE WHEN amount > 50000 THEN 'pending' ELSE 'not_required' END";

describe('a default written as SQL text with a cast', () => {
  it('is its value and the type the cast names, not a value with "::" in it', () => {
    expect(toFieldDefault(`'${UUID}'::uuid`)).toEqual({ value: UUID, cast: { name: 'uuid' } });
    expect(toFieldDefault("'15 minutes'::interval")).toEqual({ value: '15 minutes', cast: { name: 'interval' } });
    expect(toFieldDefault("'it''s' :: TEXT")).toEqual({ value: "it's", cast: { name: 'text' } });
    expect(toFieldDefault('0::numeric(10, 2)')).toEqual({ value: 0, cast: { name: 'numeric', args: [10, 2] } });
    expect(toFieldDefault("'a'::character varying(3)")).toEqual({ value: 'a', cast: { name: 'character varying', args: [3] } });
    expect(toFieldDefault("'x'::app_public.status")).toEqual({ value: 'x', cast: { name: 'status', schema: 'app_public' } });
    expect(toFieldDefault("'{a,b}'::text[]")).toEqual({ value: '{a,b}', cast: { name: 'text', array_dimensions: 1 } });
  });

  it('casts a function call or a keyword the same way', () => {
    expect(toFieldDefault('now()::date')).toEqual({ function: 'now', cast: { name: 'date' } });
    expect(toFieldDefault('CURRENT_TIMESTAMP::date')).toEqual({ sql_keyword: 'CURRENT_TIMESTAMP', cast: { name: 'date' } });
  });

  it('holds JSON as the value itself when the cast is to json or jsonb', () => {
    // The registry's own form of a JSON default: { value: {}, cast: { name: "jsonb" } }.
    expect(toFieldDefault("'{}'::jsonb")).toEqual({ value: {}, cast: { name: 'jsonb' } });
    expect(toFieldDefault('\'{"tier": "basic"}\'::jsonb')).toEqual({ value: { tier: 'basic' }, cast: { name: 'jsonb' } });
    expect(toFieldDefault("'[1, 2]'::json")).toEqual({ value: [1, 2], cast: { name: 'json' } });
  });

  it('leaves text that is not a quoted value, a number, a call or a keyword before the cast as it was', () => {
    // A uuid written without its quotes is no SQL value: the backend refuses it and names the cast.
    expect(toFieldDefault(`${UUID}::uuid`)).toEqual({ value: `${UUID}::uuid` });
    expect(toFieldDefault('std::string')).toEqual({ value: 'std::string' });
    expect(toFieldDefault('draft::text')).toEqual({ value: 'draft::text' });
  });
});

describe('a default written as plain text', () => {
  it('is read as before', () => {
    expect(toFieldDefault('draft')).toEqual({ value: 'draft' });
    expect(toFieldDefault("'draft'")).toEqual({ value: 'draft' });
    expect(toFieldDefault("it's")).toEqual({ value: "it's" });
    expect(toFieldDefault('42')).toEqual({ value: 42 });
    expect(toFieldDefault('now()')).toEqual({ function: 'now' });
    expect(toFieldDefault('CURRENT_TIMESTAMP')).toEqual({ sql_keyword: 'CURRENT_TIMESTAMP' });
    expect(toFieldDefault(null)).toBeUndefined();
  });

  it('reads a doubled quote inside quotes as one quote', () => {
    expect(toFieldDefault("'it''s'")).toEqual({ value: "it's" });
    expect(toFieldDefault("lpad('', 3, '0')")).toEqual({ function: 'lpad', args: ['', 3, '0'] });
  });
});

describe('a function call with calls, casts or keywords in its arguments', () => {
  it('keeps each nested part as the default it is, not as text', () => {
    // As text, 'gen_random_bytes(16)' would be read as bytes, and every row would get the same "random" value.
    expect(toFieldDefault("encode(gen_random_bytes(16), 'hex')")).toEqual({
      function: 'encode',
      args: [{ function: 'gen_random_bytes', args: [16] }, 'hex'],
    });
    expect(toFieldDefault("concat('ORD-', nextval('orders_seq'))")).toEqual({
      function: 'concat',
      args: ['ORD-', { function: 'nextval', args: ['orders_seq'] }],
    });
    expect(toFieldDefault("date_trunc('day', '2026-12-31'::timestamptz)")).toEqual({
      function: 'date_trunc',
      args: ['day', { value: '2026-12-31', cast: { name: 'timestamptz' } }],
    });
    expect(toFieldDefault('coalesce(NULL, CURRENT_TIMESTAMP)')).toEqual({ function: 'coalesce', args: [{ value: null }, { sql_keyword: 'CURRENT_TIMESTAMP' }] });
    expect(toFieldDefault("encode(gen_random_bytes(16), 'hex')::text")).toEqual({
      function: 'encode',
      args: [{ function: 'gen_random_bytes', args: [16] }, 'hex'],
      cast: { name: 'text' },
    });
  });

  it('splits arguments only at the commas outside quotes and parentheses', () => {
    expect(toFieldDefault("concat('a,b', 'c')")).toEqual({ function: 'concat', args: ['a,b', 'c'] });
    expect(toFieldDefault("lpad('', 3, '0')")).toEqual({ function: 'lpad', args: ['', 3, '0'] });
    expect(toFieldDefault('now()')).toEqual({ function: 'now' });
  });
});

describe('a time word as the default of a date or time field', () => {
  it('is found where the field or the cast is a date or time type, and nowhere else', () => {
    expect(fixedMomentWord('now', 'timestamptz')).toBe('now');
    expect(fixedMomentWord(' Today ', 'date')).toBe('today');
    expect(fixedMomentWord('tomorrow', { name: 'timestamp' })).toBe('tomorrow');
    expect(fixedMomentWord("'now'::timestamptz", 'text')).toBe('now');
    for (const [def, type] of [['now', 'text'], ['infinity', 'timestamptz'], ['now()', 'timestamptz'], ['now', 'timestamptz[]'], ['2026-12-31', 'date']] as const) {
      expect(fixedMomentWord(def, type)).toBeUndefined();
    }
  });

  it('is refused by create_field and in a blueprint, before anything is sent', () => {
    const create = createFieldTool.parameters.safeParse({ table_name: 'shipments', field_name: 'picked_up_at', type: 'timestamptz', default_value: 'now' });
    expect(create.success).toBe(false);
    expect(create.error?.issues).toEqual([
      expect.objectContaining({
        path: ['default_value'],
        message: '"now" is read once, when the field is created, so every row would get that moment: give now() for the time of each insert, or CURRENT_DATE for its date',
      }),
    ]);
    expect(createFieldTool.parameters.safeParse({ table_name: 'shipments', field_name: 'note', type: 'text', default_value: 'now' }).success).toBe(true);

    const definition = { tables: [{ table_name: 'shipments', fields: [{ name: 'opened_on', type: 'date', default: 'today' }] }] };
    expect(blueprintProblems(definition)).toContain(
      'definition.tables.0.fields.0.default: "today" is read once, when the field is created, so every row would get that moment: give now() for the time of each insert, or CURRENT_DATE for its date.',
    );
  });
});

describe('a SQL expression no field default can hold', () => {
  it('is named by its kind', () => {
    expect(sqlExpressionKind(CASE_DEFAULT)).toBe('a CASE expression');
    expect(sqlExpressionKind('(SELECT max(id) FROM orders)')).toBe('a subquery');
    expect(sqlExpressionKind("now() + interval '1 day'")).toBe('an expression with an operator');
    expect(sqlExpressionKind("'ORD-' || nextval('orders_seq')")).toBe('an expression with an operator');
    expect(sqlExpressionKind("encode(gen_random_bytes(16), 'hex') || '-x'")).toBe('an expression with an operator');
  });

  it.each([
    [`(${CASE_DEFAULT})`, 'a CASE expression'],
    [`( (${CASE_DEFAULT}) )`, 'a CASE expression'],
    ['((SELECT max(id) FROM orders))', 'a subquery'],
    ["(SELECT concat(')', 'pending'))", 'a subquery'],
    ["WITH approval AS (SELECT 'pending') SELECT * FROM approval", 'a subquery'],
    ["(WITH approval AS (SELECT 'pending') SELECT * FROM approval)", 'a subquery'],
    ['((WITH RECURSIVE items(id) AS (SELECT 1), next_item AS NOT MATERIALIZED (SELECT id FROM items) SELECT * FROM next_item))', 'a subquery'],
  ])('rejects %s as %s', (value, kind) => {
    expect(sqlExpressionKind(value)).toBe(kind);
    const input = { table_name: 'orders', field_name: 'approval_status', default_value: value };
    expect(createFieldTool.parameters.safeParse({ ...input, type: 'text' }).success).toBe(false);
    expect(updateFieldTool.parameters.safeParse(input).success).toBe(false);
  });

  it.each(['with care', 'With care (or caution)', 'With care as (always)', '(Select carefully) today', "'(SELECT current_date)'"])(
    'keeps %s as text',
    (value) => expect(sqlExpressionKind(value)).toBeUndefined(),
  );

  it('is not found in plain text, a value with a cast, a call or a constant', () => {
    for (const plain of ['draft', "it's", 'Sale (50%) - limited', 'case closed', 'N/A', `'${UUID}'::uuid`, 'now()', '-5', 42, true, null, undefined]) {
      expect(sqlExpressionKind(plain)).toBeUndefined();
    }
  });

  it('is refused by create_field and update_field before anything is sent', () => {
    const create = createFieldTool.parameters.safeParse({ table_name: 'orders', field_name: 'approval_status', type: 'text', default_value: CASE_DEFAULT });
    expect(create.success).toBe(false);
    expect(create.error?.issues).toEqual([
      expect.objectContaining({
        path: ['default_value'],
        message: "a CASE expression is not a default the field can hold: give a plain value (draft, 42, true), a function call (now()), a keyword (CURRENT_TIMESTAMP), or a value with its type ('…'::uuid)",
      }),
    ]);

    const update = updateFieldTool.parameters.safeParse({ table_name: 'orders', field_name: 'approval_status', default_value: CASE_DEFAULT });
    expect(update.success).toBe(false);
    expect(update.error?.issues.map((issue) => issue.path)).toEqual([['default_value']]);
  });

  it('is refused in a blueprint, at the field that gives it', () => {
    const definition = { tables: [{ table_name: 'orders', fields: [{ name: 'amount', type: 'numeric' }, { name: 'approval_status', type: 'text', default: CASE_DEFAULT }] }] };
    expect(blueprintProblems(definition)).toContain(
      "definition.tables.0.fields.1.default is a CASE expression, which is not a default a field can hold: give a plain value (draft, 42, true), a function call (now()), a keyword (CURRENT_TIMESTAMP), or a value with its type ('…'::uuid), or a default object.",
    );
  });

  it('lets the defaults a field can hold through', () => {
    for (const default_value of ['draft', `'${UUID}'::uuid`, 'now()', 42, null]) {
      expect(updateFieldTool.parameters.safeParse({ table_name: 'orders', field_name: 'status', default_value }).success).toBe(true);
    }
  });
});
