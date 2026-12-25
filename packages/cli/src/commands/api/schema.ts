import { CliError, type CommandContext, type NextStep, type ReadCommand } from '@agentic-kit/command';
import { alignColumns, listed } from '@agentic-kit/harness';
import {
  type FieldNode,
  getIntrospectionQuery,
  type IntrospectionField,
  type IntrospectionInputValue,
  type IntrospectionQuery,
  type IntrospectionSchema,
  type IntrospectionType,
  type IntrospectionTypeRef,
  type OperationDefinitionNode,
  parse,
  print
} from 'graphql';
import { allNodeTypes, policyNodeTypes } from 'node-type-registry';
import { z } from 'zod';

import type { CliCode } from '../../errors';
import { CLI_NAME, failureNext, openSession } from '../../session';
import { type Plane, PLANES, reachableTargets, resolveTarget, send, type Target, TARGET_PROPERTIES, type TargetInput, targetWarnings } from './target';

// `api search` and `api describe` display whatever schema a plane serves, so they read it with standard GraphQL
// introspection. `ORGANIZATION_PATH` is text the CLI prints for the user to run, not a request it sends.

type RootKind = 'query' | 'mutation' | 'subscription';
type MatchKind = RootKind | 'type' | 'field';

/** Where a match sorts among matches of the same quality: entry points first, then types. */
const KIND_ORDER: Record<MatchKind, number> = { query: 0, mutation: 1, subscription: 2, type: 3, field: 4 };
const MAX_LINE = 160;

export interface Match {
  kind: MatchKind;
  /** A type name, a root field name, or Type.field. */
  name: string;
  typeKind?: string;
  /** The return type of a field. */
  type?: string;
  description?: string;
}

function typeName(ref: IntrospectionTypeRef): string {
  switch (ref.kind) {
  case 'NON_NULL':
    return `${typeName(ref.ofType)}!`;
  case 'LIST':
    return `[${typeName(ref.ofType)}]`;
  default:
    return ref.name;
  }
}

function firstLine(text: string | null | undefined): string | undefined {
  const line = text?.split('\n')[0].trim();
  if (!line) return undefined;
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
}

const described = (text: string | null | undefined) => (text ? { description: text } : {});

const fieldsOf = (type: IntrospectionType): readonly IntrospectionField[] => ('fields' in type && type.fields) || [];

function rootKinds(schema: IntrospectionSchema): Map<string, RootKind> {
  const roots: Array<[string | undefined, RootKind]> = [
    [schema.queryType?.name, 'query'],
    [schema.mutationType?.name, 'mutation'],
    [schema.subscriptionType?.name, 'subscription']
  ];
  return new Map(roots.filter((root): root is [string, RootKind] => Boolean(root[0])));
}

const publicTypes = (schema: IntrospectionSchema): IntrospectionType[] => schema.types.filter((type) => !type.name.startsWith('__'));

type Scored = { match: Match; quality: number };

/** Every type and field whose name holds `term`, with how well it matches: an exact name, then a prefix, then the rest. */
function scored(schema: IntrospectionSchema, term: string): Scored[] {
  const wanted = term.toLowerCase();
  const quality = (name: string): number => {
    const lower = name.toLowerCase();
    if (lower === wanted) return 0;
    if (lower.startsWith(wanted)) return 1;
    return lower.includes(wanted) ? 2 : -1;
  };
  const roots = rootKinds(schema);
  const entries: Scored[] = [];
  for (const type of publicTypes(schema)) {
    entries.push({ match: { kind: 'type', name: type.name, typeKind: type.kind, ...shortDescription(type.description) }, quality: quality(type.name) });
    const root = roots.get(type.name);
    for (const field of fieldsOf(type)) {
      entries.push({
        match: { kind: root ?? 'field', name: root ? field.name : `${type.name}.${field.name}`, type: typeName(field.type), ...shortDescription(field.description) },
        quality: quality(field.name)
      });
    }
  }
  return entries.filter((entry) => entry.quality >= 0);
}

/**
 * The group of a match: a type or root field of exactly that name, then the operations an agent runs, then the types,
 * then the fields of other types, which repeat a type name in every payload.
 */
function group({ match, quality }: Scored): number {
  if (match.kind === 'field') return 3;
  if (quality === 0) return 0;
  return match.kind === 'type' ? 2 : 1;
}

/** By group, and in each group exact names first, then prefixes, then the rest. */
const byRank = (a: Scored, b: Scored): number =>
  group(a) - group(b) ||
  a.quality - b.quality ||
  KIND_ORDER[a.match.kind] - KIND_ORDER[b.match.kind] ||
  a.match.name.localeCompare(b.match.name);

/** Every type and field whose name holds `term`, in the order of `byRank`. */
export function search(schema: IntrospectionSchema, term: string): Match[] {
  return scored(schema, term).sort(byRank).map((entry) => entry.match);
}

/** A match on every plane that has a type or field of that kind, name and type. */
export type PlaneMatch = Match & { planes: Plane[] };

/** The matches of several planes, in the order of `byRank`: a match that several planes have is one, with each plane in the order of `PLANES`. */
export function searchPlanes(schemas: Array<{ plane: Plane; schema: IntrospectionSchema }>, term: string): PlaneMatch[] {
  const merged = new Map<string, { match: PlaneMatch; quality: number }>();
  for (const { plane, schema } of [...schemas].sort((a, b) => PLANES.indexOf(a.plane) - PLANES.indexOf(b.plane))) {
    for (const { match, quality } of scored(schema, term)) {
      const key = JSON.stringify([match.kind, match.name, match.type ?? match.typeKind]);
      const known = merged.get(key);
      if (known) known.match.planes.push(plane);
      else merged.set(key, { match: { planes: [plane], ...match }, quality });
    }
  }
  return [...merged.values()].sort(byRank).map((entry) => entry.match);
}

function shortDescription(text: string | null | undefined): { description?: string } {
  const line = firstLine(text);
  return line ? { description: line } : {};
}

const argument = (value: IntrospectionInputValue) => ({
  name: value.name,
  type: typeName(value.type),
  ...(value.defaultValue != null ? { defaultValue: value.defaultValue } : {}),
  ...described(value.description)
});

export type Description =
  | { kind: 'type'; name: string; typeKind: string; description?: string; fields?: unknown[]; total?: number }
  | { kind: RootKind | 'field'; parent: string; name: string; type: string; description?: string; args: ReturnType<typeof argument>[] };

/** The entries of a type by its kind: an introspection answer lists every key for every kind, with null for the ones that do not apply. */
function typeEntries(type: IntrospectionType): unknown[] | undefined {
  switch (type.kind) {
  case 'OBJECT':
  case 'INTERFACE':
    return fieldsOf(type).map((field) => ({
      name: field.name,
      type: typeName(field.type),
      ...(field.args.length ? { args: field.args.map((arg) => `${arg.name}: ${typeName(arg.type)}`) } : {}),
      ...shortDescription(field.description)
    }));
  case 'INPUT_OBJECT':
    return (type.inputFields ?? []).map(argument);
  case 'ENUM':
    return (type.enumValues ?? []).map((value) => ({ name: value.name, ...shortDescription(value.description) }));
  case 'UNION':
    return (type.possibleTypes ?? []).map((member) => ({ name: member.name }));
  default:
    return undefined;
  }
}

function describeType(type: IntrospectionType, limit: number): Description {
  const head = { kind: 'type' as const, name: type.name, typeKind: type.kind, ...described(type.description) };
  const entries = typeEntries(type);
  return entries ? { ...head, fields: entries.slice(0, limit), total: entries.length } : head;
}

const namedType = (ref: IntrospectionTypeRef): string => (ref.kind === 'NON_NULL' || ref.kind === 'LIST' ? namedType(ref.ofType) : ref.name);

/** The input object types the arguments of a field take, each once: what a person must write to call it. */
export function inputTypesOf(schema: IntrospectionSchema, description: Description): string[] {
  if (description.kind === 'type') return [];
  const kinds = new Map(publicTypes(schema).map((type) => [type.name, type.kind]));
  const parent = publicTypes(schema).find((type) => type.name === description.parent);
  const field = parent && fieldsOf(parent).find((candidate) => candidate.name === description.name);
  return [...new Set((field?.args ?? []).map((arg) => namedType(arg.type)).filter((name) => kinds.get(name) === 'INPUT_OBJECT'))];
}

function describeField(parent: string, kind: RootKind | 'field', field: IntrospectionField): Description {
  return { kind, parent, name: field.name, type: typeName(field.type), ...described(field.description), args: field.args.map(argument) };
}

/** A type by its name, a field as Type.field, or a root field by its name alone. */
export function describe(schema: IntrospectionSchema, name: string, limit: number): Description | undefined {
  const types = publicTypes(schema);
  const type = types.find((candidate) => candidate.name === name);
  if (type) return describeType(type, limit);
  const roots = rootKinds(schema);
  const [parentName, fieldName] = name.includes('.') ? name.split('.', 2) : [undefined, name];
  const parents = parentName ? types.filter((candidate) => candidate.name === parentName) : types.filter((candidate) => roots.has(candidate.name));
  for (const parent of parents) {
    const field = fieldsOf(parent).find((candidate) => candidate.name === fieldName);
    if (field) return describeField(parent.name, roots.get(parent.name) ?? 'field', field);
  }
  return undefined;
}

async function introspectTarget(target: Target, ctx: CommandContext, command: string): Promise<IntrospectionSchema> {
  const data = (await send(target, { query: getIntrospectionQuery() }, `Reading the schema of ${target.endpoint}`, (failure) => failureNext(failure, ctx, [], command))) as IntrospectionQuery;
  return data.__schema;
}

async function introspect(input: TargetInput, ctx: CommandContext, command: string): Promise<{ schema: IntrospectionSchema; target: Target }> {
  const session = await openSession(ctx);
  const target = await resolveTarget(input, session, ctx);
  return { schema: await introspectTarget(target, ctx, command), target };
}

type PlaneRead = { target: Target; schema: IntrospectionSchema } | { target: Target; error: unknown };

/** The schema of each of `targets`, read together; a plane that fails is kept with its error. */
async function introspectAll(targets: Target[], ctx: CommandContext, command: string): Promise<PlaneRead[]> {
  return Promise.all(
    targets.map(async (target): Promise<PlaneRead> => {
      try {
        const schema = await introspectTarget(target, ctx, command);
        if (!Array.isArray(schema?.types)) throw new Error(`the answer of ${target.endpoint} holds no schema`);
        return { target, schema };
      } catch (error) {
        return { target, error };
      }
    })
  );
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The warnings of planes read together: each credential warning once, then each plane that could not be read. */
function readWarnings(reads: PlaneRead[]): string[] {
  return [
    ...new Set(reads.flatMap((read) => targetWarnings(read.target))),
    ...reads.flatMap((read) => ('error' in read ? [`The ${read.target.plane} plane was not searched: ${errorText(read.error)}`] : []))
  ];
}

function matchLine(match: Match): string {
  const what = match.type ? `${match.name}: ${match.type}` : `${match.name} (${match.typeKind})`;
  return `${match.kind.padEnd(12)} ${what}${match.description ? `  ${match.description}` : ''}`;
}

/** The matches of several planes, one a line, the planes of each in a column of their own. */
const planeMatchLines = (matches: PlaneMatch[]): string => alignColumns(matches.map((match) => [match.planes.join(','), matchLine(match)])).join('\n');

function descriptionText(description: Description): string {
  if (description.kind === 'type') {
    const lines = [`type ${description.name} (${description.typeKind})${description.description ? `: ${description.description}` : ''}`];
    for (const entry of (description.fields ?? []) as Array<{ name: string; type?: string; args?: string[]; defaultValue?: string; description?: string }>) {
      const args = entry.args ? `(${entry.args.join(', ')})` : '';
      const fallback = entry.defaultValue !== undefined ? ` = ${entry.defaultValue}` : '';
      lines.push(`  ${entry.name}${args}${entry.type ? `: ${entry.type}` : ''}${fallback}${entry.description ? `  ${firstLine(entry.description)}` : ''}`);
    }
    if (description.total !== undefined && description.total > (description.fields?.length ?? 0)) {
      lines.push(`  … ${description.total - (description.fields?.length ?? 0)} more`);
    }
    return lines.join('\n');
  }
  const args = description.args.map((arg) => `${arg.name}: ${arg.type}`).join(', ');
  const lines = [`${description.kind} ${description.parent}.${description.name}(${args}): ${description.type}`];
  if (description.description) lines.push(description.description);
  if (description.args.length) {
    lines.push('Arguments:', ...description.args.map((arg) => `  ${arg.name}: ${arg.type}${arg.description ? `  ${firstLine(arg.description)}` : ''}`));
  }
  return lines.join('\n');
}

/** The words people use for an organization. No name of this API holds them: it names an organization Org, and makes one as a user. */
const ORGANIZATION_WORDS = new Set(['org', 'orgs', 'organization', 'organizations', 'organisation', 'organisations', 'team', 'teams']);

/** What an organization is in this API, said before the steps of `organizationSteps`. */
export const ORGANIZATION_TEXT =
  'An organization is a user of type 2 (a person is type 1), and the account that makes one becomes its owner. ' +
  'These operations, in order, make one, find its id, invite a member and see the members, once each <...> in them is filled in.';

export const ORGANIZATIONS_OF_ACCOUNT = 'query OrganizationsOfAccount { users(where: { type: { equalTo: 2 } }) { nodes { id displayName } } }';

/** The operations of an organization in the order that works. The drift guard checks each document against the schema of its plane. */
const ORGANIZATION_PATH: Array<{ plane: Plane; document: string; why: (calls: string) => string }> = [
  {
    plane: 'auth',
    document: 'mutation MakeOrganization { createUser(input: { user: { displayName: "<name>", type: 2 } }) { user { id } } }',
    why: (calls) => `Make the organization with ${calls}: the user.id it answers is the <organization id>`
  },
  { plane: 'auth', document: ORGANIZATIONS_OF_ACCOUNT, why: (calls) => `Or find the <organization id> later with ${calls}, the organizations this account sees` },
  {
    plane: 'admin',
    document: 'mutation InviteOrgMember { createOrgInvite(input: { orgInvite: { entityId: "<organization id>", email: "<email>" } }) { orgInvite { id } } }',
    why: (calls) => `Invite a member by email with ${calls}`
  },
  {
    plane: 'admin',
    document: 'query OrgMembers { orgMemberships(where: { entityId: { equalTo: "<organization id>" } }) { nodes { actorId isOwner } } orgInvites(where: { entityId: { equalTo: "<organization id>" } }) { nodes { email } } }',
    why: (calls) => `See the members and the open invites with ${calls}`
  }
];

/** The `api describe` of each operation of an organization, in order, with the calls of its document. */
export const organizationSteps = (step: (words: string[], why: string) => NextStep): NextStep[] =>
  ORGANIZATION_PATH.map(({ plane, document, why }) => {
    const fields = (parse(document).definitions[0] as OperationDefinitionNode).selectionSet.selections as FieldNode[];
    const calls = fields.map((field) => `${field.name.value}(${field.arguments.map((argument) => `${argument.name.value}: ${print(argument.value)}`).join(', ')})`).join(' and ');
    return step(['api', 'describe', fields[0].name.value, '--plane', plane], why(calls));
  });

/** For a term that names an organization, which no name of this API holds: what one is, and its operations in order. */
const aboutTerm = (term: string, ctx: CommandContext): { warnings: string[]; next: NextStep[] } =>
  ORGANIZATION_WORDS.has(term.toLowerCase()) ? { warnings: [ORGANIZATION_TEXT], next: organizationSteps((words, why) => ctx.next(words, why)) } : { warnings: [], next: [] };

const SearchInput = z.object({
  term: z.string().describe('A part of a type or field name, in any case'),
  limit: z.number().int().min(1, { error: 'must be 1 or more' }).default(20).describe('Show at most this many matches'),
  ...TARGET_PROPERTIES
});

const apiSearch: ReadCommand<typeof SearchInput, { matches: Array<Match | PlaneMatch>; total: number }> = {
  name: 'api search',
  summary: 'Search the GraphQL schema',
  description:
    'Reads the schema of a plane by introspection, and lists the types and fields whose names hold the term, with the first line of each description. ' +
    'With no --plane it reads every plane it can reach together (the planes of the backend, and of the app when this directory is bound to a database), and names the planes of each match.',
  effect: 'read',
  input: SearchInput,
  positionals: ['term'],
  examples: [{ command: `${CLI_NAME} api search invite` }, { command: `${CLI_NAME} api search blueprint --plane modules` }],
  async run(input, ctx) {
    const { limit } = input;
    const about = aboutTerm(input.term, ctx);
    if (input.plane !== undefined) {
      const { schema, target } = await introspect(input, ctx, 'api search');
      const all = search(schema, input.term);
      const matches = all.slice(0, limit);
      const text = matches.length ? matches.map(matchLine).join('\n') : `No type or field name holds "${input.term}".`;
      return {
        data: { matches, total: all.length },
        text,
        empty: matches.length === 0,
        next: [...about.next, ...searchNext(all, matches, () => input.plane, ctx)],
        warnings: [...about.warnings, ...targetWarnings(target)]
      };
    }
    const session = await openSession(ctx);
    const reachable = await reachableTargets(session, ctx);
    const reads = await introspectAll(reachable.targets, ctx, 'api search');
    const read = reads.filter((entry): entry is { target: Target; schema: IntrospectionSchema } => 'schema' in entry);
    // With no plane read, the failure is the one a search of the api plane gives, with its steps.
    if (read.length === 0) throw (reads[0] as { error: unknown }).error;
    const all = searchPlanes(read.map((entry) => ({ plane: entry.target.plane, schema: entry.schema })), input.term);
    const matches = all.slice(0, limit);
    const text = matches.length ? planeMatchLines(matches) : `No type or field name holds "${input.term}" on any plane.`;
    return {
      data: { matches, total: all.length },
      text,
      empty: matches.length === 0,
      next: [...about.next, ...searchNext(all, matches, () => matches[0].planes[0], ctx)],
      warnings: [...about.warnings, ...reachable.warnings, ...readWarnings(reads)]
    };
  }
};

/** The next step of a search: the command that shows every match when some are left out, or the description of the first match. */
function searchNext(all: Match[], matches: Match[], plane: () => Plane | undefined, ctx: CommandContext): NextStep[] {
  if (all.length > matches.length) return [ctx.followUp(['--limit', String(all.length)], { drop: ['--limit'], why: 'Show every match' })];
  return matches.length ? [ctx.nextFor('api describe', { name: matches[0].name, plane: plane() }, 'See its fields or arguments')] : [];
}

const RULE_TYPES = new Set(policyNodeTypes.map((node) => node.name));
const NODE_TYPES = new Set(allNodeTypes.map((node) => node.name));

/**
 * For a type of the node type registry or its parameters (AuthzValueExistsParams), which no GraphQL schema has: what
 * it is, and the command that shows it.
 */
function registryType(name: string, ctx: CommandContext): { what: string; step: NextStep } | undefined {
  const type = name.replace(/Params$/, '');
  if (RULE_TYPES.has(type)) return { what: `${type} is a rule type`, step: ctx.nextFor('access types', { type }, `See the parameters of the rule type ${type}`) };
  if (NODE_TYPES.has(type)) return { what: `${type} is a node type`, step: ctx.nextFor('table nodes', { type }, `See the node type ${type}`) };
  return undefined;
}

const DescribeInput = z.object({
  name: z.string().describe('A type, Type.field, or a root field name'),
  limit: z.number().int().min(1, { error: 'must be 1 or more' }).default(50).describe('Show at most this many fields of a type'),
  ...TARGET_PROPERTIES
});

const apiDescribe: ReadCommand<typeof DescribeInput, Description> = {
  name: 'api describe',
  summary: 'Describe a type or a field',
  description: 'Reads the schema of a plane by introspection. NAME is a type (Database), a field (Database.name), or a root field (databases).',
  effect: 'read',
  input: DescribeInput,
  positionals: ['name'],
  examples: [{ command: `${CLI_NAME} api describe Database` }, { command: `${CLI_NAME} api describe databases` }],
  async run(input, ctx) {
    const { limit } = input;
    const { schema, target } = await introspect(input, ctx, 'api describe');
    const description = describe(schema, input.name, limit);
    if (!description) {
      const { planes, leftOut } = input.plane === undefined ? await planesWith(input.name, target, ctx) : { planes: [], leftOut: [] };
      const registry = planes.length ? undefined : registryType(input.name, ctx);
      if (registry) {
        throw new CliError<CliCode>({
          code: 'not-found',
          message: `The schema of ${target.endpoint} has no type or field named "${input.name}": ${registry.what}, not a GraphQL type.`,
          hint: `Run "${registry.step.command}" to see it.`,
          next: [registry.step]
        });
      }
      const where = planes.length ? ` The ${listed(planes)} ${planes.length === 1 ? 'plane has' : 'planes have'} it.` : '';
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `The schema of ${target.endpoint} has no type or field named "${input.name}".${where}`,
        hint: [planes.length ? 'Describe it on that plane with --plane.' : 'Names are case-sensitive. Search for a part of the name.', ...leftOut].join(' '),
        next: planes.length
          ? planes.map((plane) => ctx.nextFor('api describe', { name: input.name, plane }, `Describe it on the ${plane} plane`))
          : [ctx.nextFor('api search', { term: input.name, plane: input.plane }, 'Find similar names')]
      });
    }
    const truncated = description.kind === 'type' && description.total !== undefined && description.total > (description.fields?.length ?? 0);
    const next = [
      ...(truncated ? [ctx.followUp(['--limit', String(description.total)], { drop: ['--limit'], why: 'Show every field' })] : []),
      ...inputTypesOf(schema, description).map((name) => ctx.nextFor('api describe', { name, plane: input.plane }, `See the fields of ${name}, its input`))
    ];
    return { data: description, text: descriptionText(description), next: next.length ? next : undefined, warnings: targetWarnings(target) };
  }
};

/**
 * The other planes this run can reach whose schema has a type or field named `name`, and why planes were left out; a
 * plane that cannot be read is left out too, and named as one that may have it.
 */
async function planesWith(name: string, read: Target, ctx: CommandContext): Promise<{ planes: Plane[]; leftOut: string[] }> {
  const { targets, warnings } = await reachableTargets(await openSession(ctx), ctx);
  const reads = await introspectAll(targets.filter((target) => target.plane !== read.plane), ctx, 'api describe');
  const unread = reads.flatMap((entry) => ('error' in entry ? [`The ${entry.target.plane} plane could not be read, so it may have it: ${errorText(entry.error)}`] : []));
  return { planes: reads.flatMap((entry) => ('schema' in entry && describe(entry.schema, name, 1) ? [entry.target.plane] : [])), leftOut: [...warnings, ...unread] };
}

export const schemaCommands = [apiSearch, apiDescribe];
