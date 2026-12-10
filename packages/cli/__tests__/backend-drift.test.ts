import { readdirSync, readFileSync } from 'fs';
import { buildSchema, getNamedType, type GraphQLField, type GraphQLSchema, isObjectType, parse, validate } from 'graphql';
import path from 'path';
import * as ts from 'typescript';

import { createConstructiveCli } from '../src/cli';
import { APP_PLANES, type Plane, PLANES } from '../src/commands/api/target';

type ServedPlane = Exclude<Plane, (typeof APP_PLANES)[number]>;

/**
 * How the CLI serves each mutation of a plane: `typed` names the commands (or global flags) that do what it does,
 * `generic` is reachable only through `api mutate`, and `not-for-agents` says why the CLI does not serve it. A key of
 * `not-for-agents` may name a table, for its plain create, update and delete.
 */
interface PlaneMap {
  typed: Record<string, string[]>;
  generic: string[];
  'not-for-agents': Record<string, string>;
}

// The planes of an app are the APIs of the person's own database, so no copy of their schema is checked in.
const SERVED = PLANES.filter((plane): plane is ServedPlane => !(APP_PLANES as readonly Plane[]).includes(plane));
const SCHEMAS = path.resolve(__dirname, '..', '..', '..', 'sdk', 'constructive-sdk', 'schemas');
const schemas = Object.fromEntries(
  SERVED.map((plane) => [plane, buildSchema(readFileSync(path.join(SCHEMAS, `${plane}.graphql`), 'utf8'))])
) as Record<ServedPlane, GraphQLSchema>;
const map = JSON.parse(readFileSync(path.join(__dirname, 'backend-mutations.json'), 'utf8')) as Record<ServedPlane, PlaneMap>;

const mutationsOf = (plane: ServedPlane): GraphQLField<unknown, unknown>[] => Object.values(schemas[plane].getMutationType().getFields());

/** The table of a plain create, update or delete: its name says the table, and its payload carries a row of it. */
function tableOf(mutation: GraphQLField<unknown, unknown>): string | undefined {
  const table = /^(?:create|update|delete)([A-Z]\w*)$/.exec(mutation.name)?.[1];
  const payload = getNamedType(mutation.type);
  if (table && isObjectType(payload) && Object.values(payload.getFields()).some((field) => getNamedType(field.type).name === table)) return table;
  return undefined;
}

/** The classes the map gives a mutation; with none, two rules: the platform's own rows and verbs, then a plain create, update or delete. */
function classesOf(mutation: GraphQLField<unknown, unknown>, plane: ServedPlane): string[] {
  const { typed, generic, 'not-for-agents': notForAgents } = map[plane];
  const table = tableOf(mutation);
  const listed = [
    ...(mutation.name in typed ? ['typed'] : []),
    ...(generic.includes(mutation.name) ? ['generic'] : []),
    ...(mutation.name in notForAgents || (table && table in notForAgents) ? ['not-for-agents'] : [])
  ];
  if (listed.length) return listed;
  if (/(?:^p|P)latform[A-Z]/.test(mutation.name)) return ['not-for-agents'];
  return table ? ['generic'] : [];
}

describe('the map of the backend mutations (backend-mutations.json)', () => {
  it('has the planes the CLI serves', () => {
    expect(Object.keys(map)).toEqual(SERVED);
  });

  it.each(SERVED)('gives each mutation of the %s plane one class', (plane) => {
    const wrong = mutationsOf(plane)
      .map((mutation) => [mutation.name, classesOf(mutation, plane)] as const)
      .filter(([, classes]) => classes.length !== 1)
      .map(([name, classes]) => `${name}: ${classes.join(' and ') || 'no class; add it to the map'}`);
    expect(wrong).toEqual([]);
  });

  it.each(SERVED)('names only mutations and tables of the %s plane', (plane) => {
    const mutations = new Set(mutationsOf(plane).map((mutation) => mutation.name));
    const tables = new Set(mutationsOf(plane).map(tableOf));
    const { typed, generic, 'not-for-agents': notForAgents } = map[plane];
    const gone = [
      ...[...Object.keys(typed), ...generic].filter((name) => !mutations.has(name)),
      ...Object.keys(notForAgents).filter((name) => !mutations.has(name) && !tables.has(name))
    ];
    expect(gone).toEqual([]);
  });

  it('names only commands and global flags of the CLI', () => {
    const manifest = createConstructiveCli().manifest();
    const known = new Set([...manifest.commands.map((command) => command.name), ...Object.keys(manifest.globals.properties ?? {}).map((flag) => `--${flag}`)]);
    const unknown = SERVED.flatMap((plane) =>
      Object.entries(map[plane].typed).flatMap(([mutation, names]) => names.filter((name) => !known.has(name)).map((name) => `${plane} ${mutation}: ${name}`))
    );
    expect(unknown).toEqual([]);
  });
});

type CheckedAppPlane = 'app-admin' | 'app-auth';

// The admin and auth planes of an app come from the modules that make the platform's own, so their documents are checked there.
const SCHEMA_OF: Record<CheckedAppPlane, ServedPlane> = { 'app-admin': 'admin', 'app-auth': 'auth' };

/** The plane each GraphQL document written in the CLI source is sent to. */
const PLANE_OF: Record<string, ServedPlane | CheckedAppPlane> = {
  ListDatabases: 'api',
  StepUpPassword: 'auth',
  StepUpSend: 'auth',
  StepUpCode: 'auth',
  DeleteDatabase: 'api',
  createI18NModule: 'modules',
  AppMembers: 'app-admin',
  AppMember: 'app-admin',
  AppMembershipDefaults: 'app-admin',
  ProvisionAppUser: 'app-admin',
  AppInviteToken: 'app-admin',
  ClaimAppInvite: 'app-auth',
  ApproveAppMember: 'app-admin',
  SetAppMembershipDefaults: 'app-admin',
  AccountSecurity: 'auth',
  EnableEmailCodes: 'auth',
  DisableEmailCodes: 'auth',
  EnableApp: 'auth',
  ConfirmApp: 'auth',
  DisableApp: 'auth',
  BackupCodes: 'auth',
  ChangePassword: 'auth',
  SendDeletionToken: 'auth',
  DeleteAccount: 'auth',
  OwnedDatabases: 'api',
  MakeOrganization: 'auth',
  OrganizationsOfAccount: 'auth',
  InviteOrgMember: 'admin',
  OrgMembers: 'admin'
};

const schemaOf = (plane: ServedPlane | CheckedAppPlane): GraphQLSchema => schemas[plane in SCHEMA_OF ? SCHEMA_OF[plane as CheckedAppPlane] : (plane as ServedPlane)];

/** The GraphQL documents written as string literals in the CLI source, by operation name, or by first field when unnamed. */
function sourceDocuments(): Array<[string, string]> {
  const root = path.join(__dirname, '..', 'src');
  const found: Array<[string, string]> = [];
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const file = path.join(entry.parentPath, entry.name);
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const operation = /^\s*(?:query|mutation|subscription)\s*(\w*)\s*[({]/.exec(node.text);
        if (operation) found.push([operation[1] || (/\{\s*(\w+)/.exec(node.text)?.[1] ?? path.relative(root, file)), node.text]);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  }
  return found;
}

describe('the GraphQL documents written in the CLI source', () => {
  const documents = sourceDocuments();

  it('are the ones this test knows the plane of', () => {
    expect(documents.map(([name]) => name).sort()).toEqual(Object.keys(PLANE_OF).sort());
  });

  it.each(documents)('%s is valid on its plane', (name, text) => {
    expect(validate(schemaOf(PLANE_OF[name]), parse(text)).map((error) => error.message)).toEqual([]);
  });
});
