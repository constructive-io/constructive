import { cleanTree } from '@pgsql/transform';
import { Deparser, parseSync } from 'plpgsql-parser';

import { stablePrint } from './annotations';
import { sliceStatementBytes, sqlSourceBytes } from './byte-slice';
import { canonicalizeTypes } from './type-canon';

type Node = Record<string, any>;
type Grantee = { role: Node; held: Map<string, boolean> };
type Grants = Map<string, Grantee>;
type ObjectTarget = { class: string; kind: string; schema: string | null; object: Node; existingAllowed?: boolean };

const PRIVILEGES: Record<string, string[]> = {
  OBJECT_TABLE: ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'],
  OBJECT_SEQUENCE: ['usage', 'select', 'update'],
  OBJECT_FUNCTION: ['execute'],
  OBJECT_SCHEMA: ['usage', 'create'],
  OBJECT_TYPE: ['usage'],
  OBJECT_LARGEOBJECT: ['select', 'update']
};
const PUBLIC_DEFAULTS: Record<string, string[]> = {
  OBJECT_FUNCTION: ['execute'],
  OBJECT_TYPE: ['usage']
};
const PUBLIC = { RoleSpec: { roletype: 'ROLESPEC_PUBLIC' } };
const PUBLIC_KEY = stablePrint(PUBLIC);
const scopeKey = (creator: string | null, kind: string, schema: string | null): string =>
  stablePrint([creator, kind, schema]);

function searchPathEntry(arg: Node): string[] {
  const value = arg.A_Const;
  if (value?.sval) return [value.sval.sval ?? ''];
  if (value?.ival) return [String(value.ival.ival ?? 0)];
  if (value?.fval) return [value.fval.fval];
  return [];
}

function routineArgs(types: unknown[]): Node[] {
  return types.map(type => ({ TypeName: { ...canonicalizeTypes({ TypeName: cleanTree(type) }).TypeName, typmods: undefined } }));
}

function target(node: Node, creationSchema: string | undefined): ObjectTarget | undefined {
  const fn = node.CreateFunctionStmt;
  if (fn) {
    const schema = fn.funcname.at(-2)?.String.sval ?? creationSchema;
    if (schema === undefined) return;
    const params = (fn.parameters ?? []).map((p: Node) => p.FunctionParameter);
    const inputs = params.filter((p: Node) => p.mode !== 'FUNC_PARAM_OUT' && p.mode !== 'FUNC_PARAM_TABLE');
    const types = inputs.map((p: Node) => p.argType);
    return {
      class: 'OBJECT_FUNCTION', kind: fn.is_procedure ? 'OBJECT_PROCEDURE' : 'OBJECT_FUNCTION',
      schema, existingAllowed: fn.replace,
      object: { ObjectWithArgs: {
        objname: qualifyNames(fn.funcname, schema), objargs: routineArgs(types),
        objfuncargs: routineArgs(types).map(({ TypeName }) => ({ FunctionParameter: { argType: TypeName, mode: 'FUNC_PARAM_DEFAULT' } }))
      } }
    };
  }
  const relation = node.CreateStmt?.relation ?? node.ViewStmt?.view ?? node.CreateTableAsStmt?.into?.rel ?? node.CreateSeqStmt?.sequence;
  if (relation && relation.relpersistence !== 't') {
    const schema = relation.schemaname ?? creationSchema;
    if (schema === undefined) return;
    const kind = node.CreateSeqStmt ? 'OBJECT_SEQUENCE' : 'OBJECT_TABLE';
    return {
      class: kind, kind, schema,
      object: { RangeVar: { ...relation, schemaname: schema } },
      existingAllowed: node.ViewStmt?.replace ?? node.CreateStmt?.if_not_exists ?? node.CreateTableAsStmt?.if_not_exists ?? node.CreateSeqStmt?.if_not_exists
    };
  }
  const type = node.CreateEnumStmt?.typeName ?? node.CreateRangeStmt?.typeName ?? node.CreateDomainStmt?.domainname
    ?? (node.CompositeTypeStmt ? [node.CompositeTypeStmt.typevar.schemaname, node.CompositeTypeStmt.typevar.relname]
      .filter(Boolean).map(sval => ({ String: { sval } })) : undefined);
  if (type) {
    const schema = type.at(-2)?.String.sval ?? creationSchema;
    if (schema === undefined) return;
    return { class: 'OBJECT_TYPE', kind: 'OBJECT_TYPE', schema, object: { List: { items: qualifyNames(type, schema) } } };
  }
  if (node.CreateSchemaStmt?.schemaname) return {
    class: 'OBJECT_SCHEMA', kind: 'OBJECT_SCHEMA', schema: null,
    object: { String: { sval: node.CreateSchemaStmt.schemaname } }, existingAllowed: node.CreateSchemaStmt.if_not_exists
  };
  return undefined;
}

const qualifyNames = (names: Node[], schema: string): Node[] =>
  names.length === 1 ? [{ String: { sval: schema } }, ...names] : names;

function objectKey(kind: string, object: Node, schema?: string): string {
  const names = object.ObjectWithArgs?.objname ?? object.List?.items
    ?? (object.RangeVar ? [object.RangeVar.schemaname, object.RangeVar.relname].filter(Boolean).map(sval => ({ String: { sval } })) : [object]);
  const normalizedKind = /OBJECT_(VIEW|MATVIEW|FOREIGN_TABLE)$/.test(kind) ? 'OBJECT_TABLE'
    : kind === 'OBJECT_DOMAIN' ? 'OBJECT_TYPE' : kind;
  const qualified = names.map((n: Node) => n.String?.sval);
  if (qualified.length === 1 && normalizedKind !== 'OBJECT_SCHEMA' && schema !== undefined) qualified.unshift(schema);
  return stablePrint([normalizedKind, qualified, routineArgs((object.ObjectWithArgs?.objargs ?? []).map((a: Node) => a.TypeName))]);
}

/** Default privileges are per creator, with per-schema ACLs added to the global ACL. */
class Defaults {
  private readonly scopes = new Map<string, Grants>();
  private readonly schemas = new Set(['public', 'pg_catalog', 'information_schema']);
  private searchPath = ['$user', 'public'];
  private session: string | null = null;
  private role: string | null = null;

  get creator(): string | null { return this.role ?? this.session; }

  get resolvedPath(): string[] {
    return this.searchPath
      .map(schema => schema === '$user' ? this.creator : schema)
      .filter((schema): schema is string => schema !== null && this.schemas.has(schema));
  }

  clone(): Defaults {
    const copy = new Defaults();
    copy.schemas.clear();
    for (const schema of this.schemas) copy.schemas.add(schema);
    for (const [key, grants] of this.scopes) {
      copy.scopes.set(key, new Map([...grants].map(([name, { role, held }]) => [name, { role, held: new Map(held) }])));
    }
    return copy;
  }

  apply(node: Node): void {
    const setting = node.VariableSetStmt;
    if (setting?.name === 'search_path') {
      this.searchPath = setting.kind === 'VAR_SET_VALUE'
        ? (setting.args ?? []).flatMap(searchPathEntry)
        : ['$user', 'public'];
    }
    if (setting?.kind === 'VAR_RESET_ALL') this.searchPath = ['$user', 'public'];
    const schema = node.CreateSchemaStmt;
    if (schema) this.schemas.add(schema.schemaname ?? schema.authrole?.rolename ?? this.creator);
    if (node.DropStmt?.removeType === 'OBJECT_SCHEMA') {
      for (const dropped of node.DropStmt.objects) this.schemas.delete(dropped.String.sval);
    }
    if (setting?.name === 'role' || setting?.name === 'session_authorization') {
      const role = setting.args?.[0]?.A_Const?.sval?.sval;
      if (setting.name === 'session_authorization') this.session = role ?? null;
      this.role = setting.name === 'role' && role !== 'none' ? role ?? null : null;
    }
    const stmt = node.AlterDefaultPrivilegesStmt;
    if (!stmt) return;
    const { action } = stmt;
    const all = PRIVILEGES[action.objtype];
    if (!all) return;
    const options = (name: string): Node[] | undefined => stmt.options?.find((o: Node) => o.DefElem.defname === name)?.DefElem.arg.List.items;
    const schemas = options('schemas')?.map(o => o.String.sval) ?? [null];
    const creators = options('roles')?.map(o => o.RoleSpec.rolename ?? this.creator) ?? [this.creator];
    const tokens = action.privileges?.map((p: Node) => p.AccessPriv.priv_name) ?? all;
    for (const creator of creators) for (const schema of schemas) {
      const key = scopeKey(creator, action.objtype, schema);
      const grants = this.scopes.get(key) ?? new Map<string, Grantee>();
      this.scopes.set(key, grants);
      for (const raw of action.grantees) {
        const spec = raw.RoleSpec;
        const principal = spec.roletype === 'ROLESPEC_SESSION_USER' ? this.session
          : spec.roletype === 'ROLESPEC_CURRENT_USER' || spec.roletype === 'ROLESPEC_CURRENT_ROLE' ? this.creator
          : spec.rolename;
        const role = spec.roletype === 'ROLESPEC_PUBLIC' ? PUBLIC : principal == null
          ? { RoleSpec: { roletype: 'ROLESPEC_SESSION_USER' } }
          : { RoleSpec: { roletype: 'ROLESPEC_CSTRING', rolename: principal } };
        const name = spec.roletype === 'ROLESPEC_PUBLIC' ? PUBLIC_KEY : stablePrint([principal ?? null]);
        const initial = schema === null && name === PUBLIC_KEY ? PUBLIC_DEFAULTS[action.objtype] ?? [] : [];
        const entry = grants.get(name) ?? { role, held: new Map<string, boolean>(initial.map(p => [p, false])) };
        grants.set(name, entry);
        for (const token of tokens) {
          if (action.is_grant) entry.held.set(token, Boolean(action.grant_option || entry.held.get(token)));
          else if (!action.grant_option) entry.held.delete(token);
          else if (entry.held.has(token)) entry.held.set(token, false);
        }
      }
    }
  }

  inherited(object: ObjectTarget): Grants {
    const grants: Grants = new Map();
    const defaults = PUBLIC_DEFAULTS[object.class] ?? [];
    if (defaults.length > 0) grants.set(PUBLIC_KEY, { role: PUBLIC, held: new Map(defaults.map(p => [p, false])) });
    for (const schema of object.schema === null ? [null] : [null, object.schema]) {
      for (const [name, entry] of this.scopes.get(scopeKey(this.creator, object.class, schema)) ?? []) {
        if (name === stablePrint([this.creator])) continue;
        const held = schema === null ? new Map<string, boolean>() : new Map(grants.get(name)?.held);
        for (const [token, option] of entry.held) held.set(token, option || held.get(token) === true);
        grants.set(name, { role: entry.role, held });
      }
    }
    return grants;
  }
}

function visit(sql: string, defaults: Defaults, objects: Map<string, Grants>, onCreate?: (at: number, object: ObjectTarget, key: string) => void): void {
  for (const raw of parseSync(sql).sql.stmts) {
    const node = raw.stmt as Node;
    defaults.apply(node);
    if (node.DropStmt) {
      for (const item of node.DropStmt.objects) {
        const kind = node.DropStmt.removeType;
        if (objects.delete(objectKey(kind, item))) continue;
        for (const schema of defaults.resolvedPath) {
          if (objects.delete(objectKey(kind, item, schema))) break;
        }
      }
    }
    const object = target(node, defaults.resolvedPath[0]);
    if (!object) continue;
    const key = objectKey(object.kind, object.object);
    if (object.existingAllowed && objects.has(key)) continue;
    const at = raw.stmt_len === undefined ? Infinity : (raw.stmt_location ?? 0) + raw.stmt_len;
    onCreate?.(at, object, key);
    objects.set(key, defaults.inherited(object));
  }
}

function correction(object: ObjectTarget, current: Grants, wanted: Grants): string[] {
  const sql: string[] = [];
  for (const name of new Set([...current.keys(), ...wanted.keys()])) {
    let before = current.get(name)?.held ?? new Map();
    const after = wanted.get(name)?.held ?? new Map();
    const grantee = (wanted.get(name) ?? current.get(name))!.role;
    const emit = (tokens: string[], grant: boolean, option: boolean): void => {
      if (!tokens.length) return;
      sql.push(`${Deparser.deparse({ GrantStmt: {
        is_grant: grant || undefined, grant_option: option || undefined, behavior: 'DROP_RESTRICT',
        targtype: 'ACL_TARGET_OBJECT', objtype: object.kind, objects: [object.object], grantees: [grantee],
        privileges: tokens.length === PRIVILEGES[object.class].length ? undefined : tokens.map(priv_name => ({ AccessPriv: { priv_name } }))
      } } as any, { pretty: false })};`);
    };
    if (before.get('maintain') !== after.get('maintain')) {
      const all = PRIVILEGES[object.class];
      emit(all, false, false);
      before = new Map();
      if (after.has('maintain')) {
        const option = after.get('maintain')!;
        emit(all, true, option);
        before = new Map(all.map(privilege => [privilege, option]));
      }
    }
    emit([...before.keys()].filter(p => !after.has(p)), false, false);
    emit([...before.keys()].filter(p => before.get(p) && after.get(p) === false), false, true);
    emit([...after.keys()].filter(p => !after.get(p) && !before.has(p)), true, false);
    emit([...after.keys()].filter(p => after.get(p) && !before.get(p)), true, true);
  }
  return sql;
}

/** Reconcile inherited privileges immediately after CREATE, before explicit grants or owner changes. */
export function reconcileCreationAcls(from: string, to: string, changes: { deploy: string; revert: string }[]): void {
  if (changes.length === 0 || !/\balter\s+default\s+privileges\b/i.test(from + to)) return;
  const a = { defaults: new Defaults(), objects: new Map<string, Grants>() };
  const b = { defaults: new Defaults(), objects: new Map<string, Grants>() };
  visit(from, a.defaults, a.objects);
  visit(to, b.defaults, b.objects);
  const rewrite = (ordered: typeof changes, phase: 'deploy' | 'revert', prior: typeof a, desired: typeof b): void => {
    const defaults = prior.defaults.clone();
    const objects = new Map(prior.objects);
    for (const change of ordered) {
      const bytes = sqlSourceBytes(change[phase]);
      const pieces: string[] = [];
      let cursor = 0;
      visit(change[phase], defaults, objects, (at, object, key) => {
        const wanted = desired.objects.get(key);
        if (!wanted) return;
        const extra = correction(object, defaults.inherited(object), wanted);
        if (extra.length === 0) return;
        const end = Math.min(bytes.length, at);
        const hasSemicolon = bytes[end] === 59;
        pieces.push(sliceStatementBytes(bytes, cursor, end - cursor), hasSemicolon || bytes[end - 1] !== 59 ? ';' : '', '\n', extra.join('\n'), '\n');
        cursor = end + Number(hasSemicolon);
      });
      if (pieces.length > 0) change[phase] = pieces.join('') + sliceStatementBytes(bytes, cursor);
    }
  };
  rewrite(changes, 'deploy', a, b);
  rewrite([...changes].reverse(), 'revert', b, a);
}
