/**
 * Plan-time text-to-vector embedding.
 *
 * Under Grafast a field's `resolve()` runs after its plan has executed, so the
 * SQL has already been built by the time a resolver wrapper could embed text.
 * Instead, input fields that carry text to embed are tagged with an
 * `EmbedRule` where they are declared, and `planTimeEmbedding` (run from a
 * `finalize` hook) wraps the plan of every object field whose arguments can
 * reach a tagged input field. The wrapper shadows `fieldArgs.getRaw` so every
 * consumer of those arguments (connection-filter's `where` applyPlan, the
 * create/update `args.apply`) reads a step that embeds the text first.
 */

import type { ExecutableStep, FieldArgs } from 'grafast';
import { access, ConstantStep, context, lambda, object } from 'grafast';
import { GraphQLError, type GraphQLInputType, type GraphQLSchema } from 'graphql';

import type { LlmRequestScope } from './embedder';
import { llmConfigStore, resolveRequestScope } from './embedder';
import type { EmbeddingIntent } from './types';

export type QuotaPolicy = 'degrade' | 'throw';

/** Stored on a GraphQL input field's `extensions[EMBED_EXT]`. */
export type EmbedRule =
  /** `VectorNearbyInput.text`: embedded into the sibling `into` field. */
  | { kind: 'nearby'; into: string; onQuotaExceeded: QuotaPolicy }
  /** `unifiedSearch: String`: becomes `{ __text, __vector }` for graphile-search. */
  | { kind: 'unified'; onQuotaExceeded: QuotaPolicy }
  /** `{col}Text` on a create input or patch. `required` means the column is NOT NULL. */
  | {
    kind: 'companion';
    into: string;
    required: boolean;
    /** The model the column's vectors are declared to come from. */
    model?: string;
    /** The input field of the column that records each vector's model. */
    modelField?: string;
  };

export const EMBED_EXT = 'graphileLlmEmbed';

/**
 * Set by graphile-search on a filter field that searches vector columns: which
 * columns, and the model each one's own definition names (`@embeddingModel`).
 * Vectors of two models are not comparable, so a search text is embedded once
 * per model its columns use, never once for all of them.
 */
export const VECTOR_COLUMNS_EXT = 'graphileSearchVectorColumns';
export interface VectorColumnRef {
  attributeName: string;
  model?: string;
}

/** A query vector and the model that produced it. */
export interface Embedded {
  vector: number[];
  model?: string;
}

export interface VectorEmbedder {
  (text: string, intent?: EmbeddingIntent): Promise<number[] | null>;
  /** Embed with `model` when given, else the request's; reports the model used. */
  withModel?: (text: string, model?: string, intent?: EmbeddingIntent) => Promise<Embedded | null>;
}

const embedWith = async (embed: VectorEmbedder, text: string, model?: string, intent?: EmbeddingIntent): Promise<Embedded | null> => {
  if (embed.withModel) return embed.withModel(text, model, intent);
  const vector = await embed(text, intent);
  return vector ? { vector } : null;
};

export function embedField<T extends object>(rule: EmbedRule, spec: T): T {
  return { ...spec, extensions: { ...(spec as { extensions?: object }).extensions, [EMBED_EXT]: rule } };
}

/** `build.llmEmbedder` resolves to `{ embedding }`; an empty or missing vector is a failed embed. */
export function toVectorEmbedder(raw: unknown): VectorEmbedder | null {
  if (typeof raw !== 'function') return null;
  const withModel = async (text: string, model?: string, intent?: EmbeddingIntent): Promise<Embedded | null> => {
    const result = await raw(text, model, intent);
    const vector = result?.embedding;
    return isNonEmptyVector(vector) ? { vector, model: result.model ?? model } : null;
  };
  return Object.assign(async (text: string, intent?: EmbeddingIntent) => (await withModel(text, undefined, intent))?.vector ?? null, { withModel });
}

function isNonEmptyVector(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/** What one embed gave: a vector, no vector, or the error the call threw. */
interface EmbedAttempt {
  embedded: Embedded | null;
  error?: unknown;
}

/** Hands a thrown embed back to the rule, which alone knows whether it has a fallback. */
async function attemptEmbed(
  embed: VectorEmbedder,
  text: string,
  model?: string,
  intent?: EmbeddingIntent
): Promise<EmbedAttempt> {
  try {
    return { embedded: await embedWith(embed, text, model, intent) };
  } catch (error) {
    return { embedded: null, error };
  }
}

/** `fetch` gives only "fetch failed"; the network reason is on `cause`. */
function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause as { message?: string; code?: string } | undefined;
  const detail = cause?.message || cause?.code;
  return detail ? `${error.message} (${detail})` : error.message;
}

/** One bounded line: a gateway's error body can be long and span lines. */
function warnEmbedFailed(model: string | undefined, reason: string): void {
  console.warn(`[graphile-llm] embed failed: model=${model ?? 'default'}: ${reason.replace(/\s+/g, ' ').slice(0, 300)}`);
}

/**
 * Binds the embedder to one request: the identity its claims carry and the
 * per-database model overrides, resolved on first use.
 */
function forRequest(embedder: VectorEmbedder | null, graphqlContext: unknown): VectorEmbedder | null {
  if (!embedder) return null;
  let scope: Promise<LlmRequestScope> | undefined;
  // One search may name the same text for several columns of one model.
  const memo = new Map<string, Promise<Embedded | null>>();
  const withModel = (text: string, model?: string, intent?: EmbeddingIntent): Promise<Embedded | null> => {
    const memoKey = JSON.stringify([model ?? null, text, intent ?? null]);
    let pending = memo.get(memoKey);
    if (!pending) {
      pending = (async () => {
        scope ??= resolveRequestScope(graphqlContext);
        const resolved = await scope;
        const startTime = Date.now();
        // Logged here, once per provider call (rules may share one through the
        // memo), because the server's error log drops an error's `cause`.
        const embedded = await llmConfigStore
          .run(resolved, () => embedWith(embedder, text, model, intent))
          .catch((error: unknown) => {
            warnEmbedFailed(model, describeFailure(error));
            throw error;
          });
        if (embedded) {
          console.log(
            `[graphile-llm] embed: model=${embedded.model ?? 'default'}, dims=${embedded.vector.length}, latency=${Date.now() - startTime}ms`
          );
        }
        return embedded;
      })();
      memo.set(memoKey, pending);
    }
    return pending;
  };
  return Object.assign(async (text: string, intent?: EmbeddingIntent) => (await withModel(text, undefined, intent))?.vector ?? null, { withModel });
}

export function createEmbedIndex(graphql: any) {
  const { getNamedType, isInputObjectType, isListType, isNonNullType } = graphql;
  const reachesMemo = new WeakMap<object, boolean>();

  const inputObjectFields = (type: any): any[] => Object.values<any>(type.getFields());
  const namedInputObject = (field: any): any => {
    const named = getNamedType(field.type);
    return isInputObjectType(named) ? named : null;
  };

  // Filter types are cyclic (AND/OR/NOT, forward and backward relations), so
  // reachability is a fixed point over everything reachable from `type`; a
  // depth-first walk that memoizes a provisional answer mid-cycle gets it wrong.
  function reaches(type: GraphQLInputType): boolean {
    const start = getNamedType(type);
    if (!isInputObjectType(start)) return false;
    const known = reachesMemo.get(start);
    if (known !== undefined) return known;

    const pending: any[] = [];
    const stack: any[] = [start];
    const seen = new Set<any>();
    while (stack.length > 0) {
      const node = stack.pop();
      if (seen.has(node) || reachesMemo.has(node)) continue;
      seen.add(node);
      pending.push(node);
      for (const field of inputObjectFields(node)) {
        const child = namedInputObject(field);
        if (child) stack.push(child);
      }
    }

    const hit = new Set<any>(
      pending.filter((node) => inputObjectFields(node).some((f) => f.extensions?.[EMBED_EXT]))
    );
    const isHit = (node: any) => hit.has(node) || reachesMemo.get(node) === true;
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of pending) {
        if (hit.has(node)) continue;
        if (inputObjectFields(node).some((f) => {
          const child = namedInputObject(f);
          return child !== null && isHit(child);
        })) {
          hit.add(node);
          changed = true;
        }
      }
    }

    for (const node of pending) reachesMemo.set(node, hit.has(node));
    return reachesMemo.get(start);
  }

  async function applyRule(
    rule: EmbedRule,
    fieldName: string,
    typeName: string,
    value: Record<string, any>,
    next: Record<string, any>,
    embed: VectorEmbedder | null,
    columns: VectorColumnRef[] | undefined
  ): Promise<void> {
    const text = value[fieldName];

    switch (rule.kind) {
    case 'nearby': {
      delete next[fieldName];
      const hasVector = isNonEmptyVector(value[rule.into]);
      const sentText = typeof text === 'string';
      const hasText = sentText && text.trim().length > 0;
      if (hasVector && sentText) {
        throw new GraphQLError(
          `${typeName}: provide exactly one of \`${rule.into}\` or \`${fieldName}\`, not both.`,
          { extensions: { code: 'BAD_USER_INPUT' } }
        );
      }
      if (!hasVector && !hasText) {
        throw new GraphQLError(
          `${typeName}: provide exactly one of \`${rule.into}\` or \`${fieldName}\`; neither was given.`,
          { extensions: { code: 'BAD_USER_INPUT' } }
        );
      }
      if (hasVector) return;
      if (!embed) {
        throw new Error(
          `${typeName}: \`${fieldName}\` needs an embedding provider and none is configured; ` +
          `send \`${rule.into}\` instead.`
        );
      }
      // The filter field this input sits under searches one column.
      const { embedded, error } = await attemptEmbed(embed, text, columns?.[0]?.model, 'query');
      if (error !== undefined) {
        // Nothing stands in for this filter, so dropping it would return rows it
        // does not match: a provider error fails the search under either policy.
        throw new Error(
          `${typeName}: could not embed \`${fieldName}\`, because the call to the embedding provider failed. ` +
          `Send \`${rule.into}\` instead, or retry once the embedding provider answers; the server log has the reason it failed.`,
          { cause: error }
        );
      }
      if (embedded) {
        next[rule.into] = embedded.vector;
        // The label is the model that made this vector, whatever the client sent.
        if (embedded.model) next.model = embedded.model;
        else delete next.model;
      } else if (rule.onQuotaExceeded === 'throw') {
        throw new Error(
          `${typeName}: embedding failed (provider unavailable). ` +
          'Set onQuotaExceeded to \'degrade\' to fall back to the other filters.'
        );
      }
      return;
    }

    case 'unified': {
      // An empty list is graphile-search saying the table has no vector column.
      if (typeof text !== 'string' || text.trim().length === 0 || !embed || columns?.length === 0) return;
      // One vector per model the table's vector columns use; `__vector` stays
      // the request model's, for a column nothing is known about.
      const models = [...new Set<string | undefined>(columns?.length ? columns.map((c) => c.model) : [undefined])];
      const byModel = new Map<string | undefined, EmbedAttempt>(
        await Promise.all(models.map(async (m) => [m, await attemptEmbed(embed, text, m, 'query')] as const))
      );
      const failed = models.filter((m) => !byModel.get(m).embedded);
      if (rule.onQuotaExceeded === 'throw' && failed.length > 0) {
        const error = failed.map((m) => byModel.get(m).error).find((e) => e !== undefined);
        throw new Error(
          `${fieldName}: embedding failed (provider unavailable). ` +
          'onQuotaExceeded is set to \'throw\'; set it to \'degrade\' for text-only fallback.',
          error === undefined ? undefined : { cause: error }
        );
      }
      // The text adapters still search, so a failed embed only leaves out its
      // vector. A thrown one is already logged where the call was made.
      for (const m of failed) {
        if (byModel.get(m).error === undefined) warnEmbedFailed(m, 'the provider returned no vector');
      }
      const base = byModel.get(undefined)?.embedded;
      const perColumn: Record<string, Embedded> = {};
      for (const column of columns ?? []) {
        const embedded = byModel.get(column.model)?.embedded;
        if (embedded) perColumn[column.attributeName] = embedded;
      }
      if (base || Object.keys(perColumn).length > 0) {
        next[fieldName] = {
          __text: text,
          __vector: base?.vector ?? null,
          __model: base?.model,
          __vectors: perColumn
        };
      } else if (rule.onQuotaExceeded === 'throw') {
        throw new Error(
          `${fieldName}: embedding failed (provider unavailable). ` +
          'onQuotaExceeded is set to \'throw\'; set it to \'degrade\' for text-only fallback.'
        );
      }
      return;
    }

    case 'companion': {
      delete next[fieldName];
      const hasVector = isNonEmptyVector(value[rule.into]);
      const hasText = typeof text === 'string';
      if (hasVector && hasText) {
        throw new GraphQLError(
          `${typeName}: provide exactly one of \`${rule.into}\` or \`${fieldName}\`, not both.`,
          { extensions: { code: 'BAD_USER_INPUT' } }
        );
      }
      if (hasVector) return;
      if (!hasText) {
        if (rule.required) {
          throw new GraphQLError(
            `${typeName}: provide exactly one of \`${rule.into}\` or \`${fieldName}\`; neither was given.`,
            { extensions: { code: 'BAD_USER_INPUT' } }
          );
        }
        return;
      }
      if (!embed) {
        throw new Error(
          `EMBED_NOT_CONFIGURED: Cannot embed ${fieldName} — no embedding provider configured. ` +
          'Set defaultEmbedder in GraphileLlmPreset options or EMBEDDER_PROVIDER env var.'
        );
      }
      const { embedded, error } = await attemptEmbed(embed, text, rule.model, 'document');
      if (error !== undefined) {
        throw new Error(
          `EMBED_FAILED: Cannot embed ${fieldName}, because the call to the embedding provider failed, so nothing was written. ` +
          `Send \`${rule.into}\` instead, or retry once the embedding provider answers; the server log has the reason it failed.`,
          { cause: error }
        );
      }
      if (!embedded) {
        throw new Error(
          `EMBED_FAILED: Cannot embed ${fieldName} — the embedding provider returned no vector.`
        );
      }
      next[rule.into] = embedded.vector;
      // The vector and the model that made it are written together: a search
      // compares only rows whose stamp is the model of its query vector.
      if (rule.modelField && embedded.model) next[rule.modelField] = embedded.model;
      return;
    }
    }
  }

  /** Returns `value` itself when its type cannot reach a tagged field. */
  async function embedValue(
    type: any,
    value: any,
    embed: VectorEmbedder | null,
    columns?: VectorColumnRef[]
  ): Promise<any> {
    if (value == null) return value;
    const inner = isNonNullType(type) ? type.ofType : type;
    if (isListType(inner)) {
      if (!Array.isArray(value) || !reaches(inner.ofType)) return value;
      return Promise.all(value.map((item: any) => embedValue(inner.ofType, item, embed, columns)));
    }
    if (!isInputObjectType(inner) || !reaches(inner)) return value;

    const next: Record<string, any> = { ...value };
    const jobs: Promise<void>[] = [];
    for (const [name, field] of Object.entries<any>(inner.getFields())) {
      const rule = field.extensions?.[EMBED_EXT] as EmbedRule | undefined;
      const own = field.extensions?.[VECTOR_COLUMNS_EXT] as VectorColumnRef[] | undefined;
      if (rule) {
        jobs.push(applyRule(rule, name, inner.name, value, next, embed, own ?? columns));
      } else if (value[name] != null && reaches(field.type)) {
        jobs.push(embedValue(field.type, value[name], embed, own).then((embedded) => { next[name] = embedded; }));
      }
    }
    await Promise.all(jobs);
    return next;
  }

  return { reaches, embedValue };
}

type EmbedIndex = ReturnType<typeof createEmbedIndex>;
type FieldPlan = (parent: ExecutableStep, fieldArgs: FieldArgs, info: unknown) => unknown;

function withEmbeddedArgs(
  originalPlan: FieldPlan,
  argNames: string[],
  embeddable: Set<string>,
  index: EmbedIndex,
  embedder: VectorEmbedder | null
): FieldPlan {
  return function planWithEmbeddedArgs(parent, fieldArgs, info) {
    const originalGetRaw = fieldArgs.getRaw as (path?: string | ReadonlyArray<string | number>) => ExecutableStep;
    const roots = new Map<string, ExecutableStep>();

    const rootStep = (argName: string): ExecutableStep => {
      let $root = roots.get(argName);
      if ($root) return $root;
      const $raw = originalGetRaw.call(fieldArgs, argName);
      const absent = $raw instanceof ConstantStep && $raw.data === undefined;
      if (absent || !embeddable.has(argName)) {
        $root = $raw;
      } else {
        const type = fieldArgs.typeAt(argName);
        $root = $raw.withLayerPlan(() =>
          lambda({ raw: $raw, ctx: context() } as any, ({ raw, ctx }: any) =>
            index.embedValue(type, raw, forRequest(embedder, ctx))
          )
        );
      }
      roots.set(argName, $root);
      return $root;
    };

    // grafast reads `fieldArgs.getRaw` through the object (apply, processAfter,
    // `$arg` getters, getBaked), so shadowing it here reaches every consumer.
    fieldArgs.getRaw = function getRawEmbedded(path?: string | ReadonlyArray<string | number>) {
      if (path === undefined) {
        const steps = Object.fromEntries(argNames.map((n) => [n, rootStep(n)]));
        return steps[argNames[0]].withLayerPlan(() => object(steps)) as any;
      }
      const [argName, ...rest] = typeof path === 'string' ? [path] : path;
      if (!embeddable.has(argName as string)) return originalGetRaw.call(fieldArgs, path);
      const $root = rootStep(argName as string);
      return (rest.length === 0 ? $root : $root.withLayerPlan(() => access($root, rest))) as any;
    } as typeof fieldArgs.getRaw;

    return originalPlan(parent, fieldArgs, info);
  };
}

const processedSchemas = new WeakSet<GraphQLSchema>();

/**
 * Wraps the plan of every object field whose arguments reach a tagged input
 * field. Runs in `finalize` because args are attached after the
 * `GraphQLObjectType_fields_field` hook. Idempotent per schema, so every plugin
 * that tags fields can call it without depending on the others being loaded.
 */
export function planTimeEmbedding(schema: GraphQLSchema, build: any): GraphQLSchema {
  if (processedSchemas.has(schema)) return schema;
  processedSchemas.add(schema);

  const { graphql } = build;
  const index = createEmbedIndex(graphql);
  const embedder = toVectorEmbedder(build.llmEmbedder);

  for (const type of Object.values<any>(schema.getTypeMap())) {
    if (!graphql.isObjectType(type) || type.name.startsWith('__')) continue;
    for (const field of Object.values<any>(type.getFields())) {
      const grafastExt = field.extensions?.grafast;
      if (typeof grafastExt?.plan !== 'function') continue;
      const embeddable = new Set<string>(
        field.args.filter((a: any) => index.reaches(a.type)).map((a: any) => a.name)
      );
      if (embeddable.size === 0) continue;
      const argNames = field.args.map((a: any) => a.name);
      grafastExt.plan = withEmbeddedArgs(grafastExt.plan, argNames, embeddable, index, embedder);
    }
  }
  return schema;
}
