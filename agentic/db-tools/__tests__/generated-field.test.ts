import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { AnyHarnessTool } from '@agentic-kit/harness';

import { constructiveDbTools, constructiveGateDeps, failureFromErrors, generationFormula } from '../src';
import type { ProjectContext } from '../src/context';
import { readGeneration } from '../src/generated-field';
import { configureHost, type ToolsHost } from '../src/host';
import { readSchemaModel } from '../src/schema-model';
import { DATABASE_ID, emptyAnswer, type FakeBackend, type GraphQLAnswer, projectAnswer, type SeenRequest, startFakeBackend, testEndpointHost, writeBinding } from './fake-backend';
import { expectTextNamesNoTool } from './follow-up';

// The Postgres syntax tree the backend keeps for an expression, built as ast_validate.field_generation_to_ast builds
// it from the FieldGeneration form (constructive-db packages/ast-validate, with packages/ast's node builders): a
// builder leaves out each part it is not given.
const str = (sval: string) => ({ String: { sval } });
const col = (name: string) => ({ ColumnRef: { fields: [str(name)] } });
const int = (ival: number) => ({ A_Const: { ival } });
const num = (fval: number) => ({ A_Const: { fval } });
const text = (sval: string) => ({ A_Const: { sval } });
const bool = (boolval: boolean) => ({ A_Const: { boolval } });
const NULL = { A_Const: { isnull: true } };
const op = (name: string, lexpr: unknown, rexpr: unknown) => ({ A_Expr: { kind: 'AEXPR_OP', name: [str(name)], ...(lexpr ? { lexpr } : {}), rexpr } });
const fn = (name: string, args: unknown[]) => ({ FuncCall: { funcname: [str(name)], args } });
const cast = (arg: unknown, name: string, typmods?: unknown[], dims = 0) => ({
  TypeCast: {
    arg,
    typeName: {
      TypeName: {
        names: [str(name)],
        ...(typmods ? { typmods } : {}),
        ...(dims ? { arrayBounds: Array.from({ length: dims }, () => ({ Integer: { ival: -1 } })) } : {}),
      },
    },
  },
});
const exprOf = (kind: string, name: string, lexpr: unknown, rexpr: unknown) => ({ A_Expr: { kind, name: [str(name)], lexpr, rexpr } });
const boolOf = (boolop: string, ...args: unknown[]) => ({ BoolExpr: { boolop, args } });
const element = (arg: unknown, uidx: unknown) => ({ A_Indirection: { arg, indirection: [{ A_Indices: { uidx } }] } });
const caseOf = (whens: Array<[unknown, unknown]>, defresult?: unknown) => ({
  CaseExpr: { args: whens.map(([expr, result]) => ({ CaseWhen: { expr, result } })), ...(defresult ? { defresult } : {}) },
});

const OVER_50K = { operator: '>', left: { column: 'amount' }, right: 50000 };

describe('generationFormula', () => {
  // Each expression as create_field sends it, as the backend keeps it, and as both print.
  it.each<[string, unknown, unknown, string]>([
    ['a comparison', OVER_50K, op('>', col('amount'), int(50000)), 'amount > 50000'],
    [
      'arithmetic inside a comparison',
      { operator: '>', left: { operator: '*', left: { column: 'qty' }, right: { column: 'unit_price' } }, right: { value: 1000.5 } },
      op('>', op('*', col('qty'), col('unit_price')), num(1000.5)),
      '(qty * unit_price) > 1000.5',
    ],
    [
      'a function with a cast to a type with arguments',
      { function: 'round', args: [{ operator: '*', left: { column: 'qty' }, right: { column: 'price' } }, 2], cast: { name: 'numeric', args: [12, 2] } },
      cast(fn('round', [op('*', col('qty'), col('price')), int(2)]), 'numeric', [int(12), int(2)]),
      'round(qty * price, 2)::numeric(12, 2)',
    ],
    [
      'a case with an else',
      { case: [{ when: OVER_50K, then: 'large' }], else: { value: 'small' } },
      caseOf([[op('>', col('amount'), int(50000)), text('large')]], text('small')),
      "CASE WHEN amount > 50000 THEN 'large' ELSE 'small' END",
    ],
    [
      'joined text with a quote in it',
      { operator: '||', left: { column: 'first_name' }, right: { operator: '||', left: " o'", right: { column: 'last_name' } } },
      op('||', col('first_name'), op('||', text(" o'"), col('last_name'))),
      "first_name || (' o''' || last_name)",
    ],
    ['a function of a field and a boolean', { function: 'coalesce', args: [{ column: 'is_paid' }, false] }, fn('coalesce', [col('is_paid'), bool(false)]), 'coalesce(is_paid, false)'],
    ['null', { value: null }, NULL, 'NULL'],
    [
      'a list cast to an array type',
      { value: ['a', 'b'], cast: { name: 'text', array_dimensions: 1 } },
      cast({ A_ArrayExpr: { elements: [text('a'), text('b')] } }, 'text', undefined, 1),
      "ARRAY['a', 'b']::text[]",
    ],
    ['an operator before its operand', { operator: '-', right: { column: 'discount' } }, op('-', undefined, col('discount')), '- discount'],
    // The backend keeps the value's JSON text as Postgres prints jsonb: shorter keys first.
    ['JSON cast to jsonb', { value: { bb: [1, 2], a: 'x' }, cast: { name: 'jsonb' } }, cast(text('{"a": "x", "bb": [1, 2]}'), 'jsonb'), '\'{"a": "x", "bb": [1, 2]}\'::jsonb'],
    [
      'an OR inside an IS NULL, which keeps its parentheses',
      { operator: 'IS', left: { operator: 'OR', left: { column: 'a' }, right: { column: 'b' } }, right: { value: null } },
      op('IS', boolOf('OR_EXPR', col('a'), col('b')), NULL),
      '(a OR b) IS NULL',
    ],
    [
      'three conditions joined by AND, which the backend keeps as one node, beside an OR',
      {
        operator: 'AND',
        left: { operator: 'AND', left: OVER_50K, right: { column: 'is_paid' } },
        right: { operator: 'OR', left: { column: 'a' }, right: { operator: 'NOT', right: { column: 'b' } } },
      },
      boolOf('AND_EXPR', op('>', col('amount'), int(50000)), col('is_paid'), boolOf('OR_EXPR', col('a'), boolOf('NOT_EXPR', col('b')))),
      '(amount > 50000) AND is_paid AND (a OR (NOT b))',
    ],
    [
      'an AND with a cast inside an AND, which stays a part of its own',
      { operator: 'AND', left: { operator: 'AND', left: { column: 'a' }, right: { column: 'b' }, cast: { name: 'bool' } }, right: { column: 'c' } },
      boolOf('AND_EXPR', cast(boolOf('AND_EXPR', col('a'), col('b')), 'bool'), col('c')),
      '(a AND b)::bool AND c',
    ],
    [
      'IN',
      { operator: 'IN', left: { column: 'status' }, right: ['new', { function: 'lower', args: [{ column: 'code' }] }] },
      exprOf('AEXPR_IN', '=', col('status'), [text('new'), fn('lower', [col('code')])]),
      "status IN ('new', lower(code))",
    ],
    ['NOT IN', { operator: 'NOT IN', left: { column: 'qty' }, right: [1, 2] }, exprOf('AEXPR_IN', '<>', col('qty'), [int(1), int(2)]), 'qty NOT IN (1, 2)'],
    [
      'BETWEEN',
      { operator: 'BETWEEN', left: { column: 'qty' }, right: [1, { operator: '*', left: { column: 'cap' }, right: 2 }] },
      exprOf('AEXPR_BETWEEN', 'BETWEEN', col('qty'), [int(1), op('*', col('cap'), int(2))]),
      'qty BETWEEN 1 AND (cap * 2)',
    ],
    ['NOT BETWEEN', { operator: 'NOT BETWEEN', left: { column: 'qty' }, right: [1, 9] }, exprOf('AEXPR_NOT_BETWEEN', 'NOT BETWEEN', col('qty'), [int(1), int(9)]), 'qty NOT BETWEEN 1 AND 9'],
    ['LIKE', { operator: 'LIKE', left: { column: 'sku' }, right: 'A%' }, exprOf('AEXPR_LIKE', '~~', col('sku'), text('A%')), "sku LIKE 'A%'"],
    ['NOT LIKE', { operator: 'NOT LIKE', left: { column: 'sku' }, right: 'A%' }, exprOf('AEXPR_LIKE', '!~~', col('sku'), text('A%')), "sku NOT LIKE 'A%'"],
    ['ILIKE', { operator: 'ILIKE', left: { column: 'sku' }, right: 'a%' }, exprOf('AEXPR_ILIKE', '~~*', col('sku'), text('a%')), "sku ILIKE 'a%'"],
    ['NOT ILIKE', { operator: 'NOT ILIKE', left: { column: 'sku' }, right: 'a%' }, exprOf('AEXPR_ILIKE', '!~~*', col('sku'), text('a%')), "sku NOT ILIKE 'a%'"],
    [
      'a list of expressions',
      { function: 'array_length', args: [{ array: [{ column: 'a' }, { operator: '+', left: { column: 'b' }, right: 1 }] }, 1] },
      fn('array_length', [{ A_ArrayExpr: { elements: [col('a'), op('+', col('b'), int(1))] } }, int(1)]),
      'array_length(ARRAY[a, b + 1], 1)',
    ],
    ['an element of a field', { subscript: 1, of: { column: 'tags' } }, element(col('tags'), int(1)), 'tags[1]'],
    [
      'an element of a call, with a cast',
      { subscript: 2, of: { function: 'string_to_array', args: [{ column: 'code' }, '-'] }, cast: { name: 'int4' } },
      cast(element(fn('string_to_array', [col('code'), text('-')]), int(2)), 'int4'),
      "(string_to_array(code, '-'))[2]::int4",
    ],
    [
      'a cast of a cast',
      { of: { column: 'amount', cast: { name: 'text' } }, cast: { name: 'varchar', args: [10] } },
      cast(cast(col('amount'), 'text'), 'varchar', [int(10)]),
      'amount::text::varchar(10)',
    ],
    [
      'a cast that names pg_catalog, which the backend leaves out',
      { column: 'amount', cast: { name: 'numeric', schema: 'pg_catalog', args: [12, 2] } },
      cast(col('amount'), 'numeric', [int(12), int(2)]),
      'amount::numeric(12, 2)',
    ],
    // The backend adds pg_catalog to a function whose plain name is SQL syntax.
    [
      'a function the backend qualifies',
      { function: 'extract', args: ['year', { column: 'due_on' }] },
      { FuncCall: { funcname: [str('pg_catalog'), str('extract')], args: [text('year'), col('due_on')] } },
      "extract('year', due_on)",
    ],
  ])('prints %s the same from both forms', (_case, form, stored, formula) => {
    expect(generationFormula(form)).toBe(formula);
    expect(generationFormula(stored)).toBe(formula);
  });

  it("reads the parser's shapes for the same SQL: wrapped constants, zero, pg_catalog types and boolean nodes", () => {
    const parsed = {
      BoolExpr: {
        boolop: 'AND_EXPR',
        args: [
          { A_Expr: { kind: 'AEXPR_OP', name: [str('>=')], lexpr: col('qty'), rexpr: { A_Const: { ival: {} } } } },
          { NullTest: { arg: col('note'), nulltesttype: 'IS_NOT_NULL' } },
          {
            TypeCast: {
              arg: { A_Const: { sval: { sval: 'true' } } },
              typeName: { names: [str('pg_catalog'), str('bool')], typmods: [{ A_Const: { ival: { ival: 1 } } }] },
            },
          },
        ],
      },
    };

    expect(generationFormula({ expression: parsed })).toBe("(qty >= 0) AND (note IS NOT NULL) AND 'true'::bool(1)");
  });

  it.each<[string, unknown, string]>([
    ['a truth test', { BooleanTest: { arg: op('>', col('qty'), int(0)), booltesttype: 'IS_NOT_TRUE' } }, '(qty > 0) IS NOT true'],
    ['NULLIF', exprOf('AEXPR_NULLIF', '=', col('qty'), int(0)), 'nullif(qty, 0)'],
    ['a slice', { A_Indirection: { arg: col('tags'), indirection: [{ A_Indices: { is_slice: true, lidx: int(2) } }] } }, 'tags[2:]'],
  ])("reads the parser's node for %s", (_case, parsed, formula) => {
    expect(generationFormula({ expression: parsed })).toBe(formula);
  });

  it('gives nothing for a part neither form has', () => {
    expect(generationFormula({ SubLink: { subLinkType: 'EXISTS_SUBLINK' } })).toBeUndefined();
    expect(generationFormula(op('>', col('amount'), { SubLink: {} }))).toBeUndefined();
    expect(generationFormula({ sql_keyword: 'CURRENT_DATE' })).toBeUndefined();
    expect(generationFormula({ A_Indirection: { arg: col('address'), indirection: [str('city')] } })).toBeUndefined();
    expect(generationFormula({ of: { column: 'amount' } })).toBeUndefined();
    expect(generationFormula({ operator: 'IN', left: { column: 'qty' }, right: 1 })).toBeUndefined();
  });
});

describe('readGeneration', () => {
  it('lists the fields an expression reads, each once, and what its top operator gives', () => {
    const read = readGeneration({ case: [{ when: OVER_50K, then: { column: 'amount' } }], else: { function: 'abs', args: [{ column: 'refund' }] } });

    expect(read).toEqual({ kind: 'ok', columns: ['amount', 'refund'] });
    expect(readGeneration(OVER_50K)).toEqual({ kind: 'ok', columns: ['amount'], gives: { result: 'boolean', operator: '>' } });
    expect(readGeneration({ operator: '*', left: { column: 'qty' }, right: { column: 'price' } })).toMatchObject({ gives: { result: 'arithmetic', operator: '*' } });
  });

  it.each(['IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM'])('recognizes %s as a boolean operator', (operator) => {
    expect(readGeneration({ operator, left: OVER_50K, right: { column: 'is_paid' } })).toEqual({
      kind: 'ok',
      columns: ['amount', 'is_paid'],
      gives: { result: 'boolean', operator },
    });
  });

  it.each<[string, unknown]>([
    ['AND', { operator: 'AND', left: OVER_50K, right: { column: 'is_paid' } }],
    ['NOT', { operator: 'NOT', right: { operator: 'OR', left: OVER_50K, right: { column: 'is_paid' } } }],
    ['IN', { operator: 'IN', left: { column: 'amount' }, right: [{ column: 'is_paid' }, 2] }],
    ['NOT BETWEEN', { operator: 'NOT BETWEEN', left: { column: 'amount' }, right: [1, { column: 'is_paid' }] }],
    ['NOT ILIKE', { operator: 'NOT ILIKE', left: { column: 'amount' }, right: { column: 'is_paid' } }],
  ])('reads both sides of %s, which gives true or false', (operator, expression) => {
    expect(readGeneration(expression)).toEqual({ kind: 'ok', columns: ['amount', 'is_paid'], gives: { result: 'boolean', operator } });
  });

  it('reads the fields of a list, a subscript and a cast of a cast', () => {
    const read = readGeneration({ array: [{ subscript: { column: 'n' }, of: { column: 'tags' } }, { of: { column: 'amount', cast: { name: 'text' } }, cast: { name: 'varchar' } }] });

    expect(read).toEqual({ kind: 'ok', columns: ['tags', 'n', 'amount'] });
  });

  it.each<[string, unknown, string, string]>([
    ['a word operator in lower case', { operator: 'and', left: true, right: true }, 'operator', '"and" is not an operator: write it in capitals, "AND"'],
    ['NOT with a left side', { operator: 'NOT', left: true, right: true }, '', 'NOT comes first, so it takes "right" and no "left"'],
    ['AND with one side', { operator: 'AND', right: true }, '', 'AND needs both "left" and "right"'],
    ['IN without a list', { operator: 'IN', left: { column: 'qty' }, right: 1 }, 'right', 'IN takes a list here: the values to look for'],
    ['IN with an empty list', { operator: 'IN', left: { column: 'qty' }, right: [] }, 'right', 'IN takes a list here: the values to look for'],
    ['BETWEEN with one bound', { operator: 'BETWEEN', left: { column: 'qty' }, right: [1] }, 'right', 'BETWEEN takes a list here: the lower and the upper bound'],
    ['a problem inside a list', { operator: 'IN', left: { column: 'qty' }, right: [1, { colum: 'cap' }] }, 'right.1', '"colum" is not a key of an expression: use "column"'],
    ['a list where one expression goes', { operator: 'LIKE', left: { column: 'sku' }, right: ['A%'] }, 'right', 'a list is not an expression'],
    ['a subscript of nothing', { subscript: 1 }, '', 'a subscript needs "of", the array or JSON value it reads'],
    ['"of" alone', { of: { column: 'amount' } }, '', '"of" goes with "cast"'],
    ['"array" that is not a list', { array: { column: 'amount' } }, 'array', 'lists the expressions the array holds'],
    ['a changing function inside a list', { array: [{ function: 'now' }] }, 'array.0.function', 'now() can give another value for the same row'],
  ])('refuses %s', (_case, expression, at, problem) => {
    expect(readGeneration(expression)).toEqual({ kind: 'failed', at, problem: expect.stringContaining(problem) });
  });

  it('names where the first problem is', () => {
    expect(readGeneration({ operator: '>', left: { colum: 'amount' }, right: 1 })).toEqual({
      kind: 'failed',
      at: 'left',
      problem: '"colum" is not a key of an expression: use "column"',
    });
  });
});

// One table, "orders": plain fields, a field of a platform domain type and a computed one.
const FIELDS: Array<Record<string, unknown>> = [
  { id: 'f-id', name: 'id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: { function: 'uuidv7' } },
  { id: 'f-amount', name: 'amount', tableId: 't1', type: { name: 'numeric' }, isRequired: false, defaultValue: null },
  { id: 'f-qty', name: 'qty', tableId: 't1', type: { name: 'int4' }, isRequired: false, defaultValue: null },
  { id: 'f-price', name: 'price', tableId: 't1', type: { name: 'numeric' }, isRequired: false, defaultValue: null },
  { id: 'f-email', name: 'contact_email', tableId: 't1', type: { name: 'email' }, isRequired: false, defaultValue: null },
  {
    id: 'f-total',
    name: 'total',
    tableId: 't1',
    type: { name: 'numeric' },
    isRequired: false,
    defaultValue: null,
    generationType: 'stored',
    generationExpression: op('*', col('qty'), col('price')),
  },
  {
    id: 'f-band',
    name: 'band',
    tableId: 't1',
    type: { name: 'text' },
    isRequired: false,
    defaultValue: null,
    generationType: 'virtual',
    generationExpression: { SubLink: {} },
  },
];

describe('create_field with generation_expression', () => {
  let cwd: string;
  let backend: FakeBackend;
  let computedFormulas: ToolsHost['computedFormulas'];
  let createAnswer: (request: SeenRequest) => GraphQLAnswer;

  function answer(request: SeenRequest): GraphQLAnswer {
    const { query } = request;
    if (/createField/.test(query)) return createAnswer(request);
    if (/uniqueConstraints/.test(query)) return { data: { uniqueConstraints: { nodes: [] } } };
    if (/\bfields\b/.test(query)) return { data: { fields: { nodes: FIELDS } } };
    if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ id: 't1', name: 'orders', category: 'APP', schemaId: 'schema-1' }] } } };
    return emptyAnswer(query);
  }

  beforeEach(async () => {
    cwd = mkdtempSync(path.join(os.tmpdir(), 'db-generated-field-'));
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });
    computedFormulas = undefined;
    createAnswer = ({ variables }) => {
      const field = (variables.input as { field: { name: string; type: unknown } }).field;
      return { data: { createField: { field: { id: 'f-new', name: field.name, type: field.type } } } };
    };
    backend = await startFakeBackend((request) => projectAnswer(request.query, 'ME') ?? answer(request));
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
      get computedFormulas() {
        return computedFormulas;
      },
    });
  });
  afterEach(async () => {
    rmSync(cwd, { recursive: true, force: true });
    await backend.close();
  });

  const tool = (name: string): AnyHarnessTool => constructiveDbTools.find((candidate) => candidate.name === name);
  const run = (params: Record<string, unknown>) => tool('create_field').execute(tool('create_field').parameters.parse(params), { cwd });
  const created = () => backend.requests.filter((request) => /createField/.test(request.query));
  const FLAG = { table_name: 'orders', field_name: 'requires_approval', type: 'boolean', generation_expression: OVER_50K };

  it('sends the expression and how it is kept, and says what the database computes', async () => {
    const result = await run({ ...FLAG, generation_type: 'virtual' });

    expect(result.failure).toBeUndefined();
    expect(created()).toHaveLength(1);
    expect(created()[0].variables.input).toMatchObject({
      field: { name: 'requires_approval', tableId: 't1', isRequired: false, generationExpression: OVER_50K, generationType: 'virtual' },
    });
    expect((created()[0].variables.input as { field: Record<string, unknown> }).field).not.toHaveProperty('defaultValue');
    expect(result.details.message).toBe('Added computed field orders.requires_approval (virtual, read-only) = amount > 50000.');
  });

  it('leaves generationType to the backend, which keeps the column stored, when the call gives none', async () => {
    const result = await run({ ...FLAG, generation_type: null });

    expect(result.details.message).toBe('Added computed field orders.requires_approval (stored, read-only) = amount > 50000.');
    expect((created()[0].variables.input as { field: Record<string, unknown> }).field).not.toHaveProperty('generationType');
  });

  it('adds a plain field as before', async () => {
    const result = await run({ table_name: 'orders', field_name: 'note', type: 'text' });

    expect(result.details.message).toBe('Added field orders.note.');
    expect((created()[0].variables.input as { field: Record<string, unknown> }).field).not.toHaveProperty('generationExpression');
  });

  // What is refused before anything changes, with the words that say why.
  it.each<[string, Record<string, unknown>, string, string]>([
    ['generation_type alone', { table_name: 'orders', field_name: 'x', type: 'boolean', generation_type: 'stored' }, 'invalid-input', 'without generation_expression the field is not computed'],
    ['a default as well', { ...FLAG, default_value: false }, 'invalid-input', 'A computed column takes no default'],
    ['a key the form does not have', { ...FLAG, generation_expression: { operator: '>', left: { colum: 'amount' }, right: 1 } }, 'invalid-input', 'generation_expression.left: "colum" is not a key of an expression: use "column".'],
    ['two kinds in one object', { ...FLAG, generation_expression: { column: 'amount', value: 1 } }, 'invalid-input', 'not "column" and "value" together'],
    ['a raw syntax tree', { ...FLAG, generation_expression: { expression: op('>', col('amount'), int(1)) } }, 'invalid-input', '"expression" is not taken here'],
    ['a SQL keyword', { ...FLAG, type: 'date', generation_expression: { sql_keyword: 'CURRENT_DATE' } }, 'invalid-input', '"sql_keyword" is not taken here'],
    [
      'a function whose result changes',
      { ...FLAG, type: 'text', generation_expression: { function: 'concat', args: [{ column: 'amount' }, ' CNY'] } },
      'invalid-input',
      'generation_expression.function: concat() can give another value for the same row',
    ],
    ['an aggregate', { ...FLAG, type: 'numeric', generation_expression: { function: 'sum', args: [{ column: 'amount' }] } }, 'invalid-input', 'sum() works over many rows'],
    [
      'a type argument that is neither a number nor a word',
      { ...FLAG, type: 'numeric', generation_expression: { column: 'amount', cast: { name: 'numeric', args: ['12, 2'] } } },
      'invalid-input',
      'generation_expression.cast.args: lists the arguments of the type',
    ],
    ['a null operand', { ...FLAG, generation_expression: { operator: '>', left: { column: 'amount' }, right: null } }, 'invalid-input', 'generation_expression.right: null is not an expression'],
    ['a word that is not an operator', { ...FLAG, generation_expression: { operator: 'XOR', left: OVER_50K, right: OVER_50K } }, 'invalid-input', '"XOR" is not an operator'],
    ['IS with one operand', { ...FLAG, generation_expression: { operator: 'IS', right: OVER_50K } }, 'invalid-input', 'IS needs both "left" and "right"'],
    ['a comparison into a number', { ...FLAG, type: 'integer' }, 'invalid-input', 'gives true or false, so the field takes type boolean, not "integer"'],
    ['arithmetic into a boolean', { ...FLAG, generation_expression: { operator: '*', left: { column: 'qty' }, right: { column: 'price' } } }, 'invalid-input', 'so the field cannot be boolean'],
    ['a virtual unique column', { ...FLAG, generation_type: 'virtual', is_unique: true }, 'invalid-input', 'cannot be unique'],
    ['a virtual column of a platform type', { ...FLAG, type: 'email', generation_type: 'virtual', generation_expression: { column: 'contact_email' } }, 'invalid-input', 'takes a type built into Postgres, and "email" is not one'],
    ['a field the table does not have', { ...FLAG, generation_expression: { operator: '>', left: { column: 'amount_cents' }, right: 1 } }, 'not-found', 'which table "orders" does not have. Its fields are "id", "amount", "qty"'],
    ['the field being added', { ...FLAG, generation_expression: { operator: '=', left: { column: 'requires_approval' }, right: true } }, 'invalid-input', 'A computed column cannot read itself'],
    ['a computed field', { ...FLAG, generation_expression: { operator: '>', left: { column: 'total' }, right: 100 } }, 'invalid-input', '"total", which is computed itself'],
    [
      'a platform-typed field from a virtual column',
      { ...FLAG, type: 'text', generation_type: 'virtual', generation_expression: { function: 'lower', args: [{ column: 'contact_email' }] } },
      'invalid-input',
      '"contact_email" is of type email',
    ],
  ])('refuses %s before anything changes', async (_case, params, code, words) => {
    const result = await run(params);
    const blocked = await constructiveGateDeps().precondition('create_field', params, cwd);

    expect(result.failure).toMatchObject({ code, message: expect.stringContaining(words) });
    expect(blocked).toEqual({ kind: 'blocked', failure: result.failure });
    expect(created()).toHaveLength(0);
    expectTextNamesNoTool(result.failure);
  });

  it.each(['and', 'is distinct from', '--', '/*', '*+'])(
    'refuses operator %s before sending a createField mutation',
    async (operator) => {
      const result = await run({ ...FLAG, generation_expression: { operator, left: { column: 'amount' }, right: 50000 } });

      expect(result.failure).toMatchObject({
        code: 'invalid-input',
        message: expect.stringContaining(`generation_expression.operator: "${operator}" is not an operator`),
      });
      expect(created()).toHaveLength(0);
    },
  );

  // An older backend does not know these parts, so without the host option they never leave the tool.
  const NEWER: Array<[string, Record<string, unknown>, string]> = [
    ['AND', { operator: 'AND', left: OVER_50K, right: OVER_50K }, 'write the condition with case'],
    ['OR', { operator: 'OR', left: OVER_50K, right: OVER_50K }, 'write the condition with case'],
    ['NOT', { operator: 'NOT', right: OVER_50K }, 'write the condition with case'],
    ['IN', { operator: 'IN', left: { column: 'qty' }, right: [1, 2] }, 'write the condition with case'],
    ['BETWEEN', { operator: 'BETWEEN', left: { column: 'qty' }, right: [1, 2] }, 'write the condition with case'],
    ['LIKE', { operator: 'LIKE', left: { column: 'contact_email' }, right: '%@x.com' }, 'use the operator ~~, which is LIKE'],
    ['NOT ILIKE', { operator: 'NOT ILIKE', left: { column: 'contact_email' }, right: '%@x.com' }, 'use the operator !~~*, which is NOT ILIKE'],
    ['array', { array: [{ column: 'qty' }] }, 'give a list of constants as {"value": [...]}'],
    ['subscript', { subscript: 1, of: { column: 'qty' } }, 'read a JSON value with the operator -> or ->>'],
    ['of', { of: { column: 'qty', cast: { name: 'text' } }, cast: { name: 'boolean' } }, 'give the cast on the expression itself'],
  ];

  it.each(NEWER)('refuses %s before sending a createField mutation while the host has not said its backend takes it', async (part, expression, instead) => {
    for (const generation_expression of [expression, { case: [{ when: expression, then: true }], else: false }]) {
      const result = await run({ ...FLAG, generation_expression });

      expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining(`"${part}" is not taken yet by the backend this app is on: ${instead}`) });
      expectTextNamesNoTool(result.failure);
    }
    expect(created()).toHaveLength(0);
  });

  it.each(NEWER)('sends %s as it is once the host says its backend takes full formulas', async (_part, expression) => {
    computedFormulas = 'full';

    const result = await run({ ...FLAG, generation_expression: expression });

    expect(result.failure).toBeUndefined();
    expect(created()[0].variables.input).toMatchObject({ field: { generationExpression: expression } });
    expect(result.details.message).toBe(`Added computed field orders.requires_approval (stored, read-only) = ${generationFormula(expression)}.`);
  });

  it('refuses a condition into a number, and still refuses a raw syntax tree, with full formulas', async () => {
    computedFormulas = 'full';

    const number = await run({ ...FLAG, type: 'integer', generation_expression: { operator: 'NOT', right: OVER_50K } });
    const tree = await run({ ...FLAG, generation_expression: { operator: 'NOT', right: { expression: { SubLink: {} } } } });

    expect(number.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('uses "NOT", which gives true or false') });
    expect(tree.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('"expression" is not taken here') });
    expect(created()).toHaveLength(0);
  });

  it("names the stored name of a field the expression gives as it was written, as the backend's inflection keeps it", async () => {
    const result = await run({ ...FLAG, generation_expression: { operator: '>', left: { column: 'Amount' }, right: 1 } });

    expect(result.failure).toMatchObject({ code: 'not-found', hint: 'Try again with the name "amount".' });
  });

  it('puts what the database computes, from which fields, on the plan', async () => {
    const ready = await constructiveGateDeps().precondition('create_field', FLAG, cwd);

    expect(ready).toMatchObject({
      kind: 'ready',
      notes: ['A computed column (stored), read-only: the database sets requires_approval to amount > 50000 from "amount" each time a row is written.'],
    });
  });

  it("explains the backend's refusal of the expression with the part it names", async () => {
    createAnswer = () => ({
      data: null,
      errors: [
        {
          message: 'BAD_FIELD_INPUT_INVALID_GENERATION_EXPRESSION',
          extensions: { code: 'BAD_FIELD_INPUT_INVALID_GENERATION_EXPRESSION', class: 'public', context: { detail: 'Function "power" is not in the allowed functions list' } },
        },
      ],
    });

    const result = await run({ ...FLAG, type: 'numeric', generation_expression: { function: 'power', args: [{ column: 'amount' }, 2] } });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: 'Failed to add field "requires_approval" to "orders": the backend refused the expression of the computed column. Backend detail: Function "power" is not in the allowed functions list.',
    });
  });

  it('says what most often makes Postgres refuse a computed column when the backend hides why', async () => {
    createAnswer = () => ({
      data: null,
      errors: [{ message: 'An unexpected error occurred.', extensions: { code: 'INTERNAL_SERVER_ERROR', class: 'internal', errorId: 'e-123' } }],
    });

    const result = await run({ ...FLAG, type: 'numeric', generation_expression: { operator: '/', left: { column: 'amount' }, right: { column: 'qty' } } });

    expect(result.failure).toMatchObject({ code: 'failed', errorId: 'e-123', hint: expect.stringContaining('fails on a row the table already has') });
  });

  it('says a required computed column needs a value for every row the table has', async () => {
    createAnswer = () => ({ data: null, errors: [{ message: 'A required value is missing.', extensions: { code: 'NOT_NULL_VIOLATION', class: 'public' } }] });

    const result = await run({ ...FLAG, is_required: true });

    expect(result.failure).toMatchObject({ code: 'conflict', message: expect.stringContaining('so the computed column cannot be required'), hint: expect.stringContaining('coalesce()') });
  });

  it.each<[string, Record<string, unknown>, string, string]>([
    [
      'a field another computed column reads',
      { field: 'amount', problem: 'field_is_read', detail: 'cannot delete "amount", because these computed fields read it: total' },
      'conflict',
      'a computed column reads this field. Backend detail: cannot delete "amount", because these computed fields read it: total.',
    ],
    ['a computed column whose expression would change', {}, 'invalid-input', 'the expression of a computed column cannot change.'],
  ])('explains the refusal to change %s', (_case, context, code, words) => {
    const failure = failureFromErrors([
      { message: 'BAD_FIELD_INPUT_GENERATION_EXPRESSION_IMMUTABLE', extensions: { code: 'BAD_FIELD_INPUT_GENERATION_EXPRESSION_IMMUTABLE', class: 'public', context } },
    ], 'Failed to change the field');

    expect(failure).toMatchObject({ code, message: `Failed to change the field: ${words}` });
    expectTextNamesNoTool(failure);
  });

  it('describes a computed field by its expression and how it is kept, and one it cannot print as such', async () => {
    const result = await tool('describe_schema').execute({ table_name: 'orders' }, { cwd });
    const fields = result.details.tables[0].fields;

    expect(fields.find((field: { name: string }) => field.name === 'total')).toMatchObject({ generation: { storage: 'stored', formula: 'qty * price' } });
    expect(fields.find((field: { name: string }) => field.name === 'band')).toEqual(expect.objectContaining({ generation: { storage: 'virtual' } }));
    expect(fields.find((field: { name: string }) => field.name === 'amount')).not.toHaveProperty('generation');
    const lines = (result.content[0] as { text: string }).text.split('\n');
    expect(lines.find((line) => line.includes('total'))).toMatch(/total\s+numeric\s+computed: qty \* price \(stored\)$/);
    expect(lines.find((line) => line.includes('band'))).toMatch(/computed \(virtual; its expression cannot be shown here\)$/);
  });
});

describe('readSchemaModel', () => {
  it('gives a computed column its storage, its formula and the expression as the backend keeps it, and an identity column none', async () => {
    const rows: Record<string, unknown> = {
      database: { databases: { nodes: [{ id: 'db-1', hash: 'h1' }] } },
      table: { tables: { nodes: [{ id: 't1', name: 'orders', category: 'APP' }] } },
      field: {
        fields: {
          nodes: [
            { id: 'f-no', tableId: 't1', name: 'no', category: 'APP', fieldOrder: 1, type: { name: 'int4' }, identityGeneration: 'always' },
            { id: 'f-amount', tableId: 't1', name: 'amount', category: 'APP', fieldOrder: 2, type: { name: 'numeric' } },
            {
              id: 'f-flag', tableId: 't1', name: 'requires_approval', category: 'APP', fieldOrder: 3, type: { name: 'bool' },
              generationType: 'stored', generationExpression: op('>', col('amount'), int(50000)),
            },
          ],
        },
      },
    };
    const model = (name: string) => ({
      findMany: () => ({ execute: async () => ({ ok: true, data: rows[name] ?? { [`${name}s`]: { nodes: [] } }, errors: undefined as unknown }) }),
    });
    const api = Object.fromEntries(
      ['database', 'table', 'field', 'primaryKeyConstraint', 'uniqueConstraint', 'checkConstraint', 'foreignKeyConstraint', 'policy'].map((name) => [name, model(name)]),
    );

    const [orders] = (await readSchemaModel({ api, databaseId: 'db-1' } as unknown as ProjectContext)).tables;
    const column = (name: string) => orders.columns.find((candidate) => candidate.name === name);

    expect(column('requires_approval')).toMatchObject({
      generated: true,
      type: 'boolean',
      generation: { storage: 'stored', formula: 'amount > 50000', expression: op('>', col('amount'), int(50000)) },
    });
    expect(column('no')).toMatchObject({ generated: true });
    expect(column('no')).not.toHaveProperty('generation');
    expect(column('amount')).toMatchObject({ generated: false });
  });
});
