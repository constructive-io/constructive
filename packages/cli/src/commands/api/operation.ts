import { type ChangeCommand, CliError, type CommandContext, type CommandDefinition, ExitCode, isCliError, type NextStep, type Planned, type ReadCommand } from '@agentic-kit/command';
import { type ConfirmPrompt, listed } from '@agentic-kit/harness';
import { createHash } from 'crypto';
import { type FragmentDefinitionNode, type GraphQLError, Kind, type OperationDefinitionNode, parse, print, type SelectionNode, specifiedScalarTypes } from 'graphql';
import { z } from 'zod';

import type { CliCode } from '../../errors';
import { changeExamples, CLI_NAME, failureNext, openSession, type StoredCredentialUse } from '../../session';
import { ORGANIZATIONS_OF_ACCOUNT } from './schema';
import {
  documentError,
  FIX_DOCUMENT,
  type Plane,
  reachableTargets,
  type ReadRequest,
  readRequest,
  type RequestNext,
  resolveTarget,
  send,
  type Target,
  TARGET_PROPERTIES,
  targetWarnings,
  targetWords
} from './target';

const DOCUMENT_INPUT = z
  .object({
    query: z.string().regex(/\S/, { error: 'must not be blank: give a GraphQL document as text, @file.graphql, or -' }).describe('The GraphQL document: the text, @file.graphql, or - to read it from stdin'),
    variables: z.string().optional().describe('The variables: a JSON object, @file.json, or - to read them from stdin'),
    operation_name: z.string().optional().describe('The operation to run, when the document has several'),
    ...TARGET_PROPERTIES
  })
  .superRefine((input, ctx) => {
    if (input.query === '-' && input.variables === '-') ctx.addIssue({ code: 'custom', message: 'cannot read stdin as well as --query: pass one of them as text or @file', path: ['variables'] });
  })
  .meta({ not: { required: ['query', 'variables'], properties: { query: { const: '-' }, variables: { const: '-' } } } });

type DocumentInput = z.output<typeof DOCUMENT_INPUT>;

/** A root field an operation selects: its schema name, its alias, and its arguments as written in the document. */
interface RootField {
  name: string;
  alias?: string;
  arguments: { name: string; value: string }[];
}

/** One operation of a document: its type, its name, and its root fields, with fragments resolved. */
interface Operation {
  type: 'query' | 'mutation' | 'subscription';
  name?: string;
  fields: RootField[];
}

const keyOf = (field: RootField): string => field.alias ?? field.name;

/** The root fields of a selection set: a fragment, inline or spread, adds the fields it selects. */
function rootFields(selections: readonly SelectionNode[], fragments: Map<string, FragmentDefinitionNode>, open: ReadonlySet<string>): RootField[] {
  return selections.flatMap((selection): RootField[] => {
    switch (selection.kind) {
    case Kind.FIELD:
      return [{
        name: selection.name.value,
        ...(selection.alias ? { alias: selection.alias.value } : {}),
        arguments: (selection.arguments ?? []).map((argument) => ({ name: argument.name.value, value: print(argument.value) }))
      }];
    case Kind.INLINE_FRAGMENT:
      return rootFields(selection.selectionSet.selections, fragments, open);
    case Kind.FRAGMENT_SPREAD: {
      const fragment = fragments.get(selection.name.value);
      if (!fragment || open.has(fragment.name.value)) return [];
      return rootFields(fragment.selectionSet.selections, fragments, new Set([...open, fragment.name.value]));
    }
    }
  });
}

function operationsOf(document: string): Operation[] {
  let parsed;
  try {
    parsed = parse(document);
  } catch (error) {
    // The parser's message quotes the document, which may hold a secret, so only the position is kept.
    const location = (error as GraphQLError).locations?.[0];
    const where = location ? ` (at line ${location.line}, column ${location.column})` : '';
    throw documentError(`The document is not valid GraphQL${where}.`, FIX_DOCUMENT);
  }
  const fragments = new Map(
    parsed.definitions.filter((definition): definition is FragmentDefinitionNode => definition.kind === Kind.FRAGMENT_DEFINITION).map((fragment) => [fragment.name.value, fragment])
  );
  const operations = parsed.definitions.filter((definition): definition is OperationDefinitionNode => definition.kind === Kind.OPERATION_DEFINITION);
  if (operations.length === 0) throw documentError('The document has no operation, only fragments.');
  return operations.map((operation) => ({
    type: operation.operation as Operation['type'],
    name: operation.name?.value,
    fields: rootFields(operation.selectionSet.selections, fragments, new Set())
  }));
}

/** The operation that runs: the one --operation-name names, or the only one. Anything else is refused before a request or a plan. */
function selectOperation(operations: Operation[], name: string | undefined): Operation {
  const names = operations.flatMap((operation) => (operation.name ? [`"${operation.name}"`] : []));
  if (name !== undefined) {
    const named = operations.find((operation) => operation.name === name);
    if (named) return named;
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `The document has no operation named "${name}". It has ${names.join(', ') || 'only an anonymous operation'}.`,
      exitCode: ExitCode.usage,
      details: { flag: '--operation-name' }
    });
  }
  if (operations.length === 1) return operations[0];
  throw new CliError<CliCode>({
    code: 'invalid-input',
    message: `The document has ${operations.length} operations, so --operation-name must say which one runs.`,
    hint: `Pass --operation-name with one of ${names.join(', ')}.`,
    exitCode: ExitCode.usage,
    details: { flag: '--operation-name' }
  });
}

const isChange = (operation: Operation): boolean => operation.type !== 'query';

const fieldText = (field: RootField): string => (field.alias ? `${field.alias} (${field.name})` : field.name);

const callText = (field: RootField): string =>
  `${field.alias ? `${field.alias}: ` : ''}${field.name}${field.arguments.length ? `(${field.arguments.map((argument) => `${argument.name}: ${argument.value}`).join(', ')})` : ''}`;

const describeOperation = (operation: Operation): string =>
  `${operation.type}${operation.name ? ` ${operation.name}` : ''} (${operation.fields.map(fieldText).join(', ') || 'no fields'})`;

/**
 * The variables of a plan: their names, and their values only when they were given as text on the command line. The
 * values a file or stdin gives stay out of the plan, so its digest of them is what ties an approval to those values.
 */
type PlanVariables = { from: 'text'; names: string[]; values: Record<string, unknown> } | { from: 'file' | 'stdin'; names: string[]; digest: string };

const digestOf = (values: Record<string, unknown>): string => createHash('sha256').update(JSON.stringify(values)).digest('hex');

/** The plan of `api mutate`, as data: what runs, where, with which credential, and with which variables. */
interface MutationPlan extends ConfirmPrompt {
  documentDigest: string;
  plane: Plane;
  operation: Operation;
  variables?: PlanVariables;
}

const MAX_VALUE = 80;

function valueText(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
}

function planOf(operation: Operation, target: Target, request: ReadRequest): MutationPlan {
  const given = request.body.variables;
  const names = Object.keys(given ?? {});
  const variables: PlanVariables | undefined = !given
    ? undefined
    : request.variablesFrom === 'text'
      ? { from: 'text', names, values: given }
      : { from: request.variablesFrom === 'stdin' ? 'stdin' : 'file', names, digest: digestOf(given) };
  const what = `${operation.type}${operation.name ? ` ${operation.name}` : ''}`;
  const signedIn = target.credential.kind !== 'none';
  const lines = [
    signedIn ? `Send ${what} on the ${target.plane} plane:` : `Send ${what} to ${target.endpoint} (the ${target.plane} plane), with no credential:`,
    ...operation.fields.map((field) => `  ${callText(field)}`)
  ];
  if (variables?.from === 'text') lines.push(`Variables: ${names.map((name) => `${name} = ${valueText(variables.values[name])}`).join(', ')}`);
  else if (variables) lines.push(`Variables, read from ${variables.from === 'stdin' ? 'stdin' : 'a file'} (values not shown): ${names.join(', ')}`);
  return {
    title: `Send ${operation.type}?`,
    message: lines.join('\n'),
    documentDigest: createHash('sha256').update(request.body.query).digest('hex'),
    target:
      target.credential.kind === 'none'
        ? { kind: 'no-credential', endpoint: target.endpoint }
        : target.credential.kind === 'app' && target.database
          ? { kind: 'database', database: target.database, apiEndpoint: target.endpoint, account: target.credential.account }
          : { kind: 'account', apiEndpoint: target.endpoint, account: target.credential.account },
    plane: target.plane,
    operation,
    ...(variables ? { variables } : {})
  };
}

/**
 * A warning for each mutation root field whose payload names no row: an update
 * or a delete that matched nothing answers with every selected record null and
 * no error, so the row does not exist or this account may not change it.
 */
function unchangedWarnings(data: unknown, operation: Operation): string[] {
  if (operation.type !== 'mutation' || typeof data !== 'object' || data === null) return [];
  const answer = data as Record<string, unknown>;
  return operation.fields
    .filter((field) => {
      const payload = answer[keyOf(field)];
      if (typeof payload !== 'object' || payload === null) return false;
      const records = Object.entries(payload).filter(([key]) => key !== 'clientMutationId' && key !== 'query');
      return records.length > 0 && records.every(([, value]) => value === null);
    })
    .map((field) => `${fieldText(field)} changed no row: its answer names none, so the row does not exist or this account may not change it.`);
}

/** The same command line, run by the other command of the pair. */
function otherCommand(ctx: CommandContext, from: string, to: string, why: string): CliError {
  return new CliError<CliCode>({
    code: 'invalid-input',
    message: `"${CLI_NAME} ${from}" does not run this document: ${why}.`,
    hint: `Run it with "${CLI_NAME} ${to}".`,
    exitCode: ExitCode.usage,
    next: [ctx.followUp([], { command: to, why: `Run the document with ${to}` })]
  });
}

/** The tables of the app's API whose root fields the operation names, by the API's own list of its tables; none when it cannot say. */
async function appTablesOf(operation: Operation, target: Target): Promise<string[]> {
  const names = new Set(operation.fields.map((field) => field.name));
  try {
    const data = (await send(target, { query: '{ _meta { tables { tableName query { all one create update delete } } } }' }, `Reading the tables of ${target.endpoint}`, () => [])) as {
      _meta: { tables: Array<{ tableName: string; query: Record<string, string | null> }> };
    };
    return data._meta.tables.filter((table) => Object.values(table.query ?? {}).some((name) => name !== null && names.has(name))).map((table) => table.tableName);
  } catch {
    return [];
  }
}

/**
 * The next steps for a failed document: for one the row rules of the app refused, the read of the rules of its tables,
 * since the platform account says nothing there; for one too large, where to read the arguments that limit its root fields.
 */
function documentNext(input: DocumentInput, operation: Operation, target: Target, ctx: CommandContext, command: string): RequestNext {
  return async (failure) => {
    if (failure.code === 'permission-denied' && target.plane === 'app') {
      const tables = await appTablesOf(operation, target);
      if (tables.length) return tables.map((table) => ctx.nextFor('access explain', { table_name: table }, `See the rules of ${table}, which refused this ${operation.type} to the user signed in to the app`));
    }
    if (failure.code !== 'query-too-large') return failureNext(failure, ctx, [], command);
    const fields = [...new Set(operation.fields.map((field) => field.name))].slice(0, 3);
    return fields.map((field) => ctx.next(['api', 'describe', field, ...targetWords(input)], `See the arguments that limit the rows of ${field}`));
  };
}

async function request(input: DocumentInput, ctx: CommandContext, command: string, accept: (operation: Operation) => void) {
  const session = await openSession(ctx);
  const read = await readRequest(input, ctx);
  const operation = selectOperation(operationsOf(read.body.query), input.operation_name);
  accept(operation);
  const target = await resolveTarget(input, session, ctx);
  return { target, operation, read, failureNext: documentNext(input, operation, target, ctx, command) };
}

type Requested = Awaited<ReturnType<typeof request>>;

const ROOT_KEYS: Record<Operation['type'], string> = { query: 'queryType', mutation: 'mutationType', subscription: 'subscriptionType' };

/**
 * The planes this run can reach, other than the one `sent` went to, whose root type for the operation has every root
 * field of it, so the whole document can go there: the planes of the backend and those of the app of this directory.
 * A plane that cannot be read has none.
 */
async function planesWithRootFields(operation: Operation, sent: Target, ctx: CommandContext): Promise<Plane[]> {
  const root = ROOT_KEYS[operation.type];
  const fields = [...new Set(operation.fields.map((field) => field.name).filter((name) => !name.startsWith('__')))];
  try {
    const { targets } = await reachableTargets(await openSession(ctx), ctx);
    const found = await Promise.all(
      targets
        .filter((target) => target.plane !== sent.plane)
        .map(async (target): Promise<Plane[]> => {
          try {
            const data = (await send(target, { query: `{ __schema { ${root} { fields { name } } } }` }, `Reading the root fields of ${target.endpoint}`, () => [])) as {
              __schema: Record<string, { fields: Array<{ name: string }> } | null>;
            };
            const names = new Set((data.__schema[root]?.fields ?? []).map((field) => field.name));
            return fields.every((name) => names.has(name)) ? [target.plane] : [];
          } catch {
            return [];
          }
        })
    );
    return found.flat();
  } catch {
    return [];
  }
}

const ROOT_TYPES: Record<Operation['type'], string> = { query: 'Query', mutation: 'Mutation', subscription: 'Subscription' };
const BUILT_IN_SCALARS = new Set(specifiedScalarTypes.map((type) => type.name));

/** The root fields of the operation that the answer refused as fields its root type does not have. */
function refusedRootFields(details: unknown, operation: Operation): string[] {
  const errors = (details as { errors?: Array<Pick<GraphQLError, 'message'>> } | undefined)?.errors ?? [];
  const roots = new Set(operation.fields.map((field) => field.name));
  return errors.flatMap(({ message }) => {
    const [, field, type] = /^Cannot query field "(\w+)" on type "(\w+)"/.exec(message ?? '') ?? [];
    return field && type === ROOT_TYPES[operation.type] && roots.has(field) ? [field] : [];
  });
}

/** The steps that read the schema where the document went wrong, from the validation messages of the answer, and a hint for a list filtered the way this API does not. */
function documentRefusal(details: unknown, input: DocumentInput, ctx: CommandContext): { next: NextStep[]; hint?: string } {
  const errors = (details as { errors?: Array<Pick<GraphQLError, 'message'>> } | undefined)?.errors ?? [];
  const roots = new Set(Object.values(ROOT_TYPES));
  const describe = (name: string, why: string): NextStep => ctx.nextFor('api describe', { name, plane: input.plane }, why);
  // A type as GraphQL prints it, [Type!]! for a list; a built-in scalar has nothing more to describe than the message says.
  const describeType = (printed: string, why: (name: string) => string): NextStep[] => {
    const name = /\w+/.exec(printed)[0];
    return BUILT_IN_SCALARS.has(name) ? [] : [describe(name, why(name))];
  };
  const hints: string[] = [];
  const next = errors.flatMap(({ message = '' }): NextStep[] => {
    const argument = /^Unknown argument "(\w+)" on field "(\w+)\.(\w+)"/.exec(message);
    if (argument) {
      const [, name, type, field] = argument;
      if (name === 'filter' || name === 'condition') hints.push(`This API filters a list with where:, not ${name}:, as in ${field}(where: { name: { equalTo: "notes" } }).`);
      return [describe(`${type}.${field}`, `See the arguments of ${type}.${field}`)];
    }
    const selection = /^Field "(\w+)" of type "([^"]+)" must have a selection of subfields/.exec(message);
    if (selection) return describeType(selection[2], (name) => `See the fields of ${name} to select in ${selection[1]} { ... }`);
    const required = /^Field "\w+" argument "(\w+)" of type "([^"]+)" is required/.exec(message);
    if (required) return describeType(required[2], (name) => `See ${name}, the type of the argument ${required[1]}`);
    const requiredField = /^Field "(\w+)\.\w+" of required type "[^"]+" was not provided/.exec(message);
    if (requiredField) return [describe(requiredField[1], `See the fields a value of ${requiredField[1]} must give`)];
    const value = /^Expected value of type "([^"]+)"/.exec(message) ?? /^Value "[^"]*" does not exist in "(\w+)" enum/.exec(message);
    if (value) return describeType(value[1], (name) => `See the values ${name} takes`);
    const undeclared = /^Variable "\$(\w+)" is not defined/.exec(message);
    if (undeclared) {
      const name = undeclared[1];
      hints.push(`Declare $${name} in the operation, as in query Q($${name}: <type>), with the type of the argument it fills: "${CLI_NAME} api describe <Type>.<field>" gives the type of each argument.`);
    }
    const mistyped = /^Variable "\$(\w+)" of type "[^"]+" used in position expecting type "([^"]+)"/.exec(message);
    if (mistyped) hints.push(`Declare $${mistyped[1]} as ${mistyped[2]}, the type of the argument it fills.`);
    const unused = /^Variable "\$(\w+)" is never used/.exec(message);
    if (unused) hints.push(`Remove $${unused[1]} from the variables of the operation, or pass it to the argument it was meant for.`);
    const field = /^Cannot query field "(\w+)" on type "(\w+)"/.exec(message);
    if (field) {
      const [, name, type] = field;
      // A root field this plane lacks may be on another plane, which only a search of every plane finds.
      return roots.has(type) ? [ctx.nextFor('api search', { term: name }, `Find ${name} on every plane`)] : [describe(type, `See the fields of ${type}`)];
    }
    const inputField = /^Field "\w+" is not defined by type "(\w+)"/.exec(message);
    if (inputField) return [describe(inputField[1], `See the fields of ${inputField[1]}`)];
    const type = /^Unknown type "(\w+)"\.(?: Did you mean "(\w+)")?/.exec(message);
    if (type) {
      const [, name, suggested] = type;
      return [suggested ? describe(suggested, `See ${suggested}, the type the backend suggests for ${name}`) : ctx.nextFor('api search', { term: name, plane: input.plane }, `Find types named like ${name}`)];
    }
    return [];
  });
  return { next: next.filter((step, index) => next.findIndex((other) => other.command === step.command) === index), ...(hints.length ? { hint: [...new Set(hints)].join(' ') } : {}) };
}

/**
 * The hint and step for an answer whose public code is all the backend says. getOrganizationId answers
 * ENTITY_TYPE_NOT_FOUND to a call without the entity it is about, which agents make for the organization of the account.
 */
function codeRefusal(details: unknown, ctx: CommandContext): { next: NextStep[]; hint: string } | undefined {
  const errors = (details as { errors?: Array<Pick<GraphQLError, 'extensions' | 'path'>> } | undefined)?.errors ?? [];
  const field = errors.find((error) => error.extensions?.code === 'ENTITY_TYPE_NOT_FOUND')?.path?.[0];
  if (typeof field !== 'string') return undefined;
  return {
    hint:
      `${field} gives the organization that owns an entity, from the id of that entity and the scope of its kind of membership, so it does not find the organization of the account. ` +
      'An organization is a user of type 2, and its id is the one answered when it was made; the step lists the organizations this account sees, with their ids.',
    next: [ctx.next(['api', 'query', ORGANIZATIONS_OF_ACCOUNT, '--plane', 'auth'], 'List the organizations this account sees, with their ids')]
  };
}

/**
 * Sends the document. When the plane refuses root fields of it that its root type does not have and another plane this
 * run can reach has every root field of the document, the error names that plane, and its step sends the document there; for a change, as a new
 * plan, since it goes to another API. Any other document the backend refuses as GraphQL gets the steps of
 * `documentRefusal`, and one it refuses by a code that says too little those of `codeRefusal`.
 */
async function sendDocument(input: DocumentInput, { target, operation, read, failureNext }: Requested, action: string, ctx: CommandContext): Promise<unknown> {
  try {
    return await send(target, { ...read.body, verbatim: true }, action, failureNext);
  } catch (error) {
    if (!isCliError(error)) throw error;
    const coded = error.code === 'failed' ? codeRefusal(error.details, ctx) : undefined;
    if (coded) throw new CliError<CliCode>({ code: 'failed', message: error.message, hint: coded.hint, exitCode: error.exitCode, details: error.details, next: coded.next });
    if (error.code !== 'invalid-input') throw error;
    const fields = [...new Set(refusedRootFields(error.details, operation))];
    const planes = fields.length ? await planesWithRootFields(operation, target, ctx) : [];
    if (planes.length) {
      const one = fields.length === 1;
      const where = `${listed(fields)} ${one ? 'is' : 'are'} not on the ${target.plane} plane: the ${listed(planes)} ${planes.length === 1 ? 'plane has' : 'planes have'} ${one ? 'it' : 'them'}`;
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: error.message,
        hint: `${where}. Run the document again with --plane ${planes.length === 1 ? planes[0] : 'and one of them'}.`,
        exitCode: ExitCode.usage,
        details: error.details,
        next: planes.map((plane) =>
          ctx.followUp(['--plane', plane], { why: `Send the document to the ${plane} plane, which has ${listed(fields)}`, drop: ['plane', ...(isChange(operation) ? ['yes', 'approve'] : [])] })
        )
      });
    }
    const refusal = documentRefusal(error.details, input, ctx);
    if (!refusal.next.length && !refusal.hint) throw error;
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: error.message,
      hint: refusal.hint ?? error.hint,
      exitCode: ExitCode.usage,
      details: error.details,
      ...(refusal.next.length ? { next: refusal.next } : {})
    });
  }
}

const shown = (data: unknown, target: Target, warnings: string[] = []) => ({
  data,
  text: JSON.stringify(data, null, 2),
  warnings: [...targetWarnings(target), ...warnings]
});

const apiQuery: ReadCommand<typeof DOCUMENT_INPUT, unknown> = {
  name: 'api query',
  summary: 'Run a GraphQL query',
  description:
    'Sends a GraphQL query to a plane (api by default), with the session credential on a plane of the backend and the app sign-in on a plane of the app, and prints its data. ' +
    'A query only reads, so it runs at once; a mutation or a subscription runs with api mutate.',
  effect: 'read',
  input: DOCUMENT_INPUT,
  positionals: ['query'],
  examples: [
    { command: `${CLI_NAME} api query '{ databases(first: 10) { nodes { id name } } }'` },
    { command: `${CLI_NAME} api query @query.graphql --variables '{"first":10}' --plane modules` }
  ],
  async run(input, ctx) {
    const requested = await request(input, ctx, 'api query', (operation) => {
      if (isChange(operation)) throw otherCommand(ctx, 'api query', 'api mutate', `it runs ${describeOperation(operation)}, which can change data`);
    });
    return shown(await sendDocument(input, requested, `The query on ${requested.target.endpoint}`, ctx), requested.target);
  }
};

/** The approved mutation: what is sent, where, and to whom the plan said. */
type MutationPlanned = Planned & StoredCredentialUse & Awaited<ReturnType<typeof request>>;

const DESTRUCTIVE_MUTATION = /^(?:delete|drop|destroy|purge|truncate|remove|revoke|confirmDelete|reset)/i;

/** Words of a root field that destroy something wherever they stand in its name (platformDeleteSitePreview, secretsDel). */
const DESTRUCTIVE_WORDS = new Set(['delete', 'del', 'drop', 'destroy', 'purge', 'truncate', 'remove', 'revoke', 'reset', 'uninstall', 'rollback', 'suspend']);

/** Words of a root field that change who may reach what: rules, grants, row security, roles, members, keys and second factors. */
const ACCESS_WORDS = new Set([
  'policy', 'policies', 'grant', 'grants', 'privilege', 'privileges', 'rls', 'security', 'secure', 'role', 'roles',
  'membership', 'memberships', 'principal', 'principals', 'blueprint', 'disable', 'mint'
]);

/** The words of a camelCase field name, lowercased: createApiKey is create, api, key. */
const wordsOf = (name: string): string[] => (name.match(/[A-Z]?[a-z0-9]+|[A-Z]+(?![a-z])/g) ?? []).map((word) => word.toLowerCase());

/**
 * The data API of an app names its root fields after the app's own tables (an insurance app has createPolicy),
 * so only the start of a name is read there; every other plane is the platform's, whose names are known.
 */
const readsWholeName = (plane: Plane): boolean => plane !== 'app';

const isDestructiveOperation = (operation: Operation, plane: Plane): boolean =>
  operation.fields.some(
    (field) => DESTRUCTIVE_MUTATION.test(field.name) || (readsWholeName(plane) && wordsOf(field.name).some((word) => DESTRUCTIVE_WORDS.has(word)))
  );

/** The root fields that change access on a platform plane; the typed commands show their findings, a raw document shows none. */
function accessFields(operation: Operation, plane: Plane): string[] {
  if (!readsWholeName(plane)) return [];
  const names = operation.fields
    .filter((field) => {
      const words = wordsOf(field.name);
      return words.some((word) => ACCESS_WORDS.has(word)) || words.some((word, at) => word === 'api' && /^keys?$/.test(words[at + 1] ?? ''));
    })
    .map((field) => field.name);
  return [...new Set(names)];
}

const apiMutate: ChangeCommand<typeof DOCUMENT_INPUT, unknown, MutationPlanned> = {
  name: 'api mutate',
  summary: 'Run a GraphQL mutation',
  description:
    'Sends a GraphQL document with a mutation or a subscription to a plane (api by default), with the credential api query sends there. ' +
    'It is a change: without --yes it stops with the plan (the endpoint, the account, each root field with its arguments, and the variables) until a person approves it. ' +
    'Deletion mutations (delete*, drop*, remove*, revoke*, purge*, destroy*, truncate*, reset*) are treated as destructive, and on every plane but app so is a mutation that changes access (rules, grants, row security, roles, members, keys, a blueprint): both require interactive terminal confirmation.',
  effect: 'write',
  input: DOCUMENT_INPUT,
  positionals: ['query'],
  examples: changeExamples('api mutate @create.graphql --variables @vars.json', { plan: 'See the plan; nothing is sent' }),
  notes: ['Give a secret (a password, a token) in --variables - or @file, never as text on the command line.'],
  async plan(input, ctx) {
    const requested = await request(input, ctx, 'api mutate', (selected) => {
      if (!isChange(selected)) throw otherCommand(ctx, 'api mutate', 'api query', 'the operation that runs only reads');
    });
    const destructive = isDestructiveOperation(requested.operation, requested.target.plane);
    const access = accessFields(requested.operation, requested.target.plane);
    const plan = planOf(requested.operation, requested.target, requested.read);
    // A raw document is not checked the way access set or blueprint apply are, so a change of access is itself the finding.
    if (access.length > 0) plan.message += `\nfinding (high): ${access.join(', ')} changes who can reach data or act, and a raw mutation is not checked for what it opens.`;
    return {
      plan,
      ...(destructive ? { destructive: true } : {}),
      ...(requested.target.credential.kind === 'session' ? {} : { sendsStoredCredential: false as const }),
      ...requested
    };
  },
  async apply(input, planned, ctx) {
    const { target, operation } = planned;
    const data = await sendDocument(input, planned, `The ${operation.type} on ${target.endpoint}`, ctx);
    return shown(data, target, unchangedWarnings(data, operation));
  }
};

export const operationCommands: CommandDefinition[] = [apiQuery, apiMutate];
