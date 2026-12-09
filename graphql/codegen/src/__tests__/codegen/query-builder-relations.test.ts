/**
 * Nested relation selections, run against the real query-builder template.
 * The template only compiles beside its generated sibling ./client, so it is
 * transpiled here and loaded with that module stubbed.
 */
import fs from 'fs';
import { print } from 'graphql';
import path from 'path';
import ts from 'typescript';

type QueryBuilder = typeof import('../../core/codegen/templates/query-builder');

function loadQueryBuilder(): QueryBuilder {
  const file = path.join(__dirname, '../../core/codegen/templates/query-builder.ts');
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} as QueryBuilder };
  const stubs: Record<string, unknown> = {
    './client': { GraphQLRequestError: class extends Error {}, OrmClient: class {} },
  };
  new Function('module', 'exports', 'require', outputText)(
    module,
    module.exports,
    (id: string) => stubs[id] ?? require(id),
  );
  return module.exports;
}

const { buildFindManyDocument } = loadQueryBuilder();

const relations = {
  Plan: { planPricings: 'PlanPricing' },
  PlanSubscription: { plan: { one: 'Plan' } },
};

function findMany(operation: string, field: string, select: Record<string, unknown>) {
  const { document } = buildFindManyDocument(
    operation,
    field,
    select,
    {},
    `${operation}Filter`,
    `${operation}OrderBy`,
    relations,
  );
  return typeof document === 'string' ? document : print(document);
}

describe('nested relation selections', () => {
  it('filters a nested connection with the where argument', () => {
    const document = findMany('Plan', 'plans', {
      id: true,
      planPricings: { select: { id: true }, where: { isActive: { equalTo: true } } },
    });
    expect(document).toContain('planPricings(where: {isActive: {equalTo: true}})');
    expect(document).not.toContain('filter:');
  });

  it('wraps a connection reached through a single-row relation in nodes', () => {
    const document = findMany('PlanSubscription', 'planSubscriptions', {
      plan: { select: { name: true, planPricings: { select: { id: true } } } },
    });
    expect(document.replace(/\s+/g, ' ')).toContain(
      'plan { name planPricings { nodes { id }',
    );
    expect(document).not.toMatch(/plan \{\s+nodes/);
  });
});
