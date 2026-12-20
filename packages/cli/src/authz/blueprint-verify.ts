import * as crypto from 'crypto';
import { allNodeTypes } from 'node-type-registry';
import {
  BLUEPRINT_CERTIFICATE_SCHEMA_VERSION,
  type BlueprintCertificatePolicyEntry,
  type BlueprintVerificationCertificate,
  type BlueprintVerificationCertificatePayload,
  canonicalJsonStringify,
  checkBlueprintCertificate,
  computeCertificateSha256,
  type Finding as SafegresFinding,
  type RoleGraph,
  type TableSnapshot,
  verifyCertificateIntegrity
} from 'safegres';

export type BlueprintPrivilege = 'select' | 'insert' | 'update' | 'delete';
export type PolicyPhase = 'using' | 'with_check';
export type VerificationSeverity = 'critical' | 'high' | 'error' | 'warning' | 'info';

export type BlueprintFindingCode =
  | 'CROSS_TENANT_OR_LEAK'
  | 'ALLOW_ALL_WRITE'
  | 'NON_MONOTONIC_POLICY'
  | 'NO_POLICIES_ON_USER_TABLE'
  | 'UNREGISTERED_AUTHZ_NODE'
  | 'NOT_ORG_SCOPED'
  | 'INVALID_BLUEPRINT_STRUCTURE';

export interface AuthzVerificationFinding {
  readonly source: 'blueprint' | 'certificate' | 'live';
  readonly code: string;
  readonly severity: VerificationSeverity;
  readonly table?: string;
  readonly schema?: string;
  readonly role?: string;
  readonly privilege?: string;
  readonly phase?: PolicyPhase;
  readonly message: string;
  readonly hint?: string;
}

export type PolicyAst =
  | { readonly tag: 'AuthzAllowAll' }
  | { readonly tag: 'AuthzDenyAll' }
  | { readonly tag: 'AuthzEntityMembership'; readonly membershipType: number }
  | { readonly tag: 'AuthzMemberOwner'; readonly membershipType: number }
  | { readonly tag: 'AuthzRelatedEntityMembership'; readonly membershipType: number }
  | { readonly tag: 'AuthzRelatedMemberOwner'; readonly membershipType: number }
  | { readonly tag: 'Node'; readonly nodeType: string }
  | { readonly tag: 'And'; readonly left: PolicyAst; readonly right: PolicyAst }
  | { readonly tag: 'Or'; readonly left: PolicyAst; readonly right: PolicyAst }
  | { readonly tag: 'Not'; readonly inner: PolicyAst };

export interface PolicyEvaluationSummary {
  readonly table: string;
  readonly role: string;
  readonly privilege: BlueprintPrivilege;
  readonly phase: PolicyPhase;
  readonly monotonic: boolean;
  readonly orgScoped: boolean;
  readonly simplifiedAst: PolicyAst;
}

export interface BlueprintAnalysisResult {
  readonly name: string;
  readonly definitionSha256: string;
  readonly tableCount: number;
  readonly moduleTableCount: number;
  readonly effectivePolicyCount: number;
  readonly allMonotonic: boolean;
  readonly allOrgScoped: boolean;
  readonly policies: PolicyEvaluationSummary[];
  readonly findings: AuthzVerificationFinding[];
  readonly ok: boolean;
}

export interface BlueprintAnalysisOptions {
  readonly name?: string;
  readonly requireOrgScoped?: boolean;
  readonly orgMembershipType?: number;
}

export interface CertificateCheckSummary {
  readonly schemaVersion: string;
  readonly blueprint: string;
  readonly definitionSha256: string;
  readonly certificateSha256: string;
  readonly verified: boolean;
  readonly valid: boolean;
  readonly matchesBlueprint?: boolean;
  readonly proofBasis?: BlueprintVerificationCertificate['proofBasis'];
  readonly errors: string[];
}

export interface LiveCrossCheckSummary {
  readonly database: string;
  readonly schema?: string;
  readonly tableCount: number;
  readonly findings: AuthzVerificationFinding[];
  readonly ok: boolean;
}

export interface TrustBoundaryStatus {
  readonly layer: string;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly details: string;
}

export interface VerifyAuthzReport {
  readonly ok: boolean;
  readonly blueprint?: BlueprintAnalysisResult & { readonly path: string };
  readonly certificate?: CertificateCheckSummary & { readonly path?: string };
  readonly live?: LiveCrossCheckSummary;
  readonly trustBoundaries: TrustBoundaryStatus[];
  readonly findings: AuthzVerificationFinding[];
}

const ALL_PRIVILEGES: readonly BlueprintPrivilege[] = ['select', 'insert', 'update', 'delete'];
const WRITE_PRIVILEGES: ReadonlySet<BlueprintPrivilege> = new Set(['insert', 'update', 'delete']);

export const REGISTERED_AUTHZ_NODES: ReadonlySet<string> = new Set(
  allNodeTypes.filter((nt) => nt.category === 'authz').map((nt) => nt.name)
);

const ORG_MEMBERSHIP_NODES: ReadonlySet<string> = new Set([
  'AuthzEntityMembership',
  'AuthzMemberOwner',
  'AuthzRelatedEntityMembership',
  'AuthzRelatedMemberOwner'
]);

export function hashBlueprintDefinition(definition: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(canonicalJsonStringify(definition), 'utf8').digest('hex');
}

export function unwrapBlueprintDefinition(
  raw: Record<string, unknown>,
  fallbackName: string
): { name: string; definition: Record<string, unknown> } {
  const def = raw.definition;
  if (def && typeof def === 'object' && !Array.isArray(def)) {
    const name = typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name.trim() : fallbackName;
    return { name, definition: def as Record<string, unknown> };
  }
  const name = typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name.trim() : fallbackName;
  return { name, definition: raw };
}

function deterministicCustomEntityTypeId(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % 100000;
  }
  return 3 + hash;
}

function normalizeMembershipType(data: Record<string, unknown>): number {
  const entityType = data.entity_type;
  if (typeof entityType === 'string' && entityType.length > 0) {
    if (entityType === 'app') return 1;
    if (entityType === 'org') return 2;
    return deterministicCustomEntityTypeId(entityType);
  }
  const raw = data.membership_type;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw === 'app') return 1;
  if (raw === 'org') return 2;
  return 0;
}

function compileCompositeData(
  data: Record<string, unknown>,
  onUnknownNode: (name: string) => void
): PolicyAst {
  for (const key of Object.keys(data)) {
    const upper = key.toUpperCase();
    const val = data[key];
    if (upper === 'NOT' && val && typeof val === 'object' && !Array.isArray(val)) {
      return { tag: 'Not', inner: compilePolicyNode(val as Record<string, unknown>, onUnknownNode) };
    }
    if ((upper === 'AND' || upper === 'OR') && Array.isArray(val)) {
      const compiled = val
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
        .map((item) => compilePolicyNode(item, onUnknownNode));
      if (compiled.length === 0) return { tag: 'AuthzDenyAll' };
      return compiled.slice(1).reduce<PolicyAst>(
        (acc, next) => (upper === 'OR' ? { tag: 'Or', left: acc, right: next } : { tag: 'And', left: acc, right: next }),
        compiled[0]
      );
    }
  }

  const rawChildren = Array.isArray(data.policies)
    ? data.policies
    : Array.isArray(data.children)
      ? data.children
      : [];
  const compiled = rawChildren
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item) => compilePolicyNode(item, onUnknownNode));

  const opRaw = typeof data.op === 'string' ? data.op : typeof data.operator === 'string' ? data.operator : 'AND';
  const op = opRaw.toUpperCase();
  if (op === 'NOT') {
    const target = compiled[0] ?? (data.policy && typeof data.policy === 'object'
      ? compilePolicyNode(data.policy as Record<string, unknown>, onUnknownNode)
      : { tag: 'AuthzDenyAll' as const });
    return { tag: 'Not', inner: target };
  }
  if (compiled.length === 0) return { tag: 'AuthzDenyAll' };
  return compiled.slice(1).reduce<PolicyAst>(
    (acc, next) => (op === 'OR' ? { tag: 'Or', left: acc, right: next } : { tag: 'And', left: acc, right: next }),
    compiled[0]
  );
}

function compilePolicyNode(
  node: Record<string, unknown>,
  onUnknownNode: (name: string) => void
): PolicyAst {
  const rawType = typeof node.$type === 'string' ? node.$type : typeof node.type === 'string' ? node.type : undefined;
  if (!rawType) {
    const compositeKey = Object.keys(node).find((k) => {
      const upper = k.toUpperCase();
      return upper === 'AND' || upper === 'OR' || upper === 'NOT';
    });
    if (compositeKey) {
      return compileCompositeData(node, onUnknownNode);
    }
    const keys = Object.keys(node);
    if (keys.length === 1) {
      const onlyKey = keys[0];
      const nested = node[onlyKey];
      if (onlyKey.startsWith('Authz') && nested && typeof nested === 'object' && !Array.isArray(nested)) {
        return compilePolicyNode({ $type: onlyKey, data: nested }, onUnknownNode);
      }
    }
    onUnknownNode('<missing $type>');
    return { tag: 'AuthzDenyAll' };
  }

  if (!REGISTERED_AUTHZ_NODES.has(rawType)) {
    onUnknownNode(rawType);
    return { tag: 'AuthzDenyAll' };
  }

  const data = (node.data && typeof node.data === 'object' && !Array.isArray(node.data)
    ? node.data
    : {}) as Record<string, unknown>;

  if (rawType === 'AuthzAllowAll') return { tag: 'AuthzAllowAll' };
  if (rawType === 'AuthzDenyAll') return { tag: 'AuthzDenyAll' };
  if (rawType === 'AuthzComposite') return compileCompositeData(data, onUnknownNode);

  if (
    rawType === 'AuthzEntityMembership' ||
    rawType === 'AuthzMemberOwner' ||
    rawType === 'AuthzRelatedEntityMembership' ||
    rawType === 'AuthzRelatedMemberOwner'
  ) {
    return { tag: rawType, membershipType: normalizeMembershipType(data) };
  }

  return { tag: 'Node', nodeType: rawType };
}

export function simplifyPolicyAst(ast: PolicyAst): PolicyAst {
  switch (ast.tag) {
    case 'And': {
      const left = simplifyPolicyAst(ast.left);
      const right = simplifyPolicyAst(ast.right);
      if (left.tag === 'AuthzDenyAll' || right.tag === 'AuthzDenyAll') return { tag: 'AuthzDenyAll' };
      if (left.tag === 'AuthzAllowAll') return right;
      if (right.tag === 'AuthzAllowAll') return left;
      return { tag: 'And', left, right };
    }
    case 'Or': {
      const left = simplifyPolicyAst(ast.left);
      const right = simplifyPolicyAst(ast.right);
      if (left.tag === 'AuthzAllowAll' || right.tag === 'AuthzAllowAll') return { tag: 'AuthzAllowAll' };
      if (left.tag === 'AuthzDenyAll') return right;
      if (right.tag === 'AuthzDenyAll') return left;
      return { tag: 'Or', left, right };
    }
    case 'Not': {
      const inner = simplifyPolicyAst(ast.inner);
      if (inner.tag === 'AuthzAllowAll') return { tag: 'AuthzDenyAll' };
      if (inner.tag === 'AuthzDenyAll') return { tag: 'AuthzAllowAll' };
      return { tag: 'Not', inner };
    }
    default:
      return ast;
  }
}

export function isPolicyMonotonic(ast: PolicyAst): boolean {
  switch (ast.tag) {
    case 'Not':
      return ast.inner.tag === 'AuthzAllowAll' || ast.inner.tag === 'AuthzDenyAll';
    case 'And':
    case 'Or':
      return isPolicyMonotonic(ast.left) && isPolicyMonotonic(ast.right);
    default:
      return true;
  }
}

export function isPolicyOrgScoped(ast: PolicyAst, orgMembershipType: number): boolean {
  switch (ast.tag) {
    case 'AuthzDenyAll':
      return true;
    case 'AuthzEntityMembership':
    case 'AuthzMemberOwner':
    case 'AuthzRelatedEntityMembership':
    case 'AuthzRelatedMemberOwner':
      return ast.membershipType === orgMembershipType;
    case 'And':
      return isPolicyOrgScoped(ast.left, orgMembershipType) || isPolicyOrgScoped(ast.right, orgMembershipType);
    case 'Or':
      return isPolicyOrgScoped(ast.left, orgMembershipType) && isPolicyOrgScoped(ast.right, orgMembershipType);
    default:
      return false;
  }
}

function containsOrgMembershipNode(ast: PolicyAst, orgMembershipType: number): boolean {
  switch (ast.tag) {
    case 'AuthzEntityMembership':
    case 'AuthzMemberOwner':
    case 'AuthzRelatedEntityMembership':
    case 'AuthzRelatedMemberOwner':
      return ast.membershipType === orgMembershipType;
    case 'And':
    case 'Or':
      return (
        containsOrgMembershipNode(ast.left, orgMembershipType) ||
        containsOrgMembershipNode(ast.right, orgMembershipType)
      );
    case 'Not':
      return containsOrgMembershipNode(ast.inner, orgMembershipType);
    default:
      return false;
  }
}

export function hasCrossTenantOrLeak(ast: PolicyAst, orgMembershipType: number): boolean {
  if (isPolicyOrgScoped(ast, orgMembershipType)) return false;
  switch (ast.tag) {
    case 'Or': {
      const leftOrg = containsOrgMembershipNode(ast.left, orgMembershipType);
      const rightOrg = containsOrgMembershipNode(ast.right, orgMembershipType);
      const leftScoped = isPolicyOrgScoped(ast.left, orgMembershipType);
      const rightScoped = isPolicyOrgScoped(ast.right, orgMembershipType);
      if ((leftOrg && !rightScoped) || (rightOrg && !leftScoped)) {
        return true;
      }
      return (
        hasCrossTenantOrLeak(ast.left, orgMembershipType) ||
        hasCrossTenantOrLeak(ast.right, orgMembershipType)
      );
    }
    case 'And':
      return (
        hasCrossTenantOrLeak(ast.left, orgMembershipType) ||
        hasCrossTenantOrLeak(ast.right, orgMembershipType)
      );
    case 'Not':
      return hasCrossTenantOrLeak(ast.inner, orgMembershipType);
    default:
      return false;
  }
}

function extractPrivilegesFromGrants(grants: unknown): BlueprintPrivilege[] {
  if (!Array.isArray(grants)) return [];
  const privs = new Set<BlueprintPrivilege>();
  for (const grant of grants) {
    if (!grant || typeof grant !== 'object') continue;
    const rawPrivs = (grant as Record<string, unknown>).privileges;
    if (!Array.isArray(rawPrivs)) continue;
    for (const item of rawPrivs) {
      const candidate = Array.isArray(item) ? item[0] : item;
      if (typeof candidate === 'string') {
        const lower = candidate.toLowerCase();
        if (lower === 'select' || lower === 'insert' || lower === 'update' || lower === 'delete') {
          privs.add(lower);
        }
      }
    }
  }
  return [...privs];
}

function extractDefaultRole(grants: unknown): string {
  if (Array.isArray(grants) && grants.length > 0) {
    const first = grants[0];
    if (first && typeof first === 'object') {
      const roles = (first as Record<string, unknown>).roles;
      if (Array.isArray(roles) && typeof roles[0] === 'string' && roles[0].length > 0) {
        return roles[0];
      }
    }
  }
  return 'authenticated';
}

function normalizePolicyPrivileges(
  raw: unknown,
  fallbackPrivileges: BlueprintPrivilege[]
): BlueprintPrivilege[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return fallbackPrivileges.length > 0 ? fallbackPrivileges : [...ALL_PRIVILEGES];
  }
  const out: BlueprintPrivilege[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const lower = item.toLowerCase();
    if (lower === 'all') return [...ALL_PRIVILEGES];
    if (lower === 'select' || lower === 'insert' || lower === 'update' || lower === 'delete') {
      if (!out.includes(lower)) out.push(lower);
    }
  }
  return out.length > 0 ? out : [...ALL_PRIVILEGES];
}

function policyPhasesFor(privilege: BlueprintPrivilege, rawPolicy: Record<string, unknown>): PolicyPhase[] {
  const hasExplicitWithCheck = rawPolicy.with_check === true;
  if (privilege === 'insert') return ['with_check'];
  if (privilege === 'select' || privilege === 'delete') return ['using'];
  // update
  if (hasExplicitWithCheck) return ['with_check'];
  return ['using', 'with_check'];
}

interface PolicyBucket {
  readonly table: string;
  readonly role: string;
  readonly privilege: BlueprintPrivilege;
  readonly phase: PolicyPhase;
  readonly permissive: PolicyAst[];
  readonly restrictive: PolicyAst[];
}

function evaluateTablePolicies(
  tableName: string,
  rawPolicies: unknown[],
  grants: unknown,
  orgMembershipType: number,
  requireOrgScoped: boolean,
  findings: AuthzVerificationFinding[],
  summaries: PolicyEvaluationSummary[]
): void {
  const defaultRole = 'authenticated';
  const fallbackPrivs: BlueprintPrivilege[] = ['select', 'insert', 'update', 'delete'];
  const buckets = new Map<string, PolicyBucket>();

  for (const raw of rawPolicies) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const policyObj = raw as Record<string, unknown>;
    const unknownNodes: string[] = [];
    const ast = compilePolicyNode(policyObj, (unknown) => {
      unknownNodes.push(unknown);
    });
    const explicitWithCheck =
      policyObj.with_check && typeof policyObj.with_check === 'object' && !Array.isArray(policyObj.with_check)
        ? compilePolicyNode(policyObj.with_check as Record<string, unknown>, (unknown) => {
            unknownNodes.push(unknown);
          })
        : undefined;
    for (const unknown of unknownNodes) {
      findings.push({
        source: 'blueprint',
        code: 'UNREGISTERED_AUTHZ_NODE',
        severity: 'error',
        table: tableName,
        message: `Table "${tableName}" references unregistered Authz node "${unknown}".`,
        hint: `Use one of the ${REGISTERED_AUTHZ_NODES.size} Authz nodes from the node type registry (run "constructive access types").`
      });
    }

    const role =
      typeof policyObj.policy_role === 'string' && policyObj.policy_role.length > 0
        ? policyObj.policy_role
        : typeof policyObj.role === 'string' && policyObj.role.length > 0
          ? policyObj.role
          : defaultRole;
    const isPermissive = policyObj.permissive !== false;
    const privileges = normalizePolicyPrivileges(policyObj.privileges, fallbackPrivs);

    for (const privilege of privileges) {
      for (const phase of policyPhasesFor(privilege, policyObj)) {
        const key = `${role}:${privilege}:${phase}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { table: tableName, role, privilege, phase, permissive: [], restrictive: [] };
          buckets.set(key, bucket);
        }
        const phaseAst = phase === 'with_check' && explicitWithCheck ? explicitWithCheck : ast;
        if (isPermissive) bucket.permissive.push(phaseAst);
        else bucket.restrictive.push(phaseAst);
      }
    }
  }

  for (const bucket of buckets.values()) {
    const permissiveCombined: PolicyAst =
      bucket.permissive.length === 0
        ? { tag: 'AuthzDenyAll' }
        : bucket.permissive.slice(1).reduce<PolicyAst>(
            (acc, next) => ({ tag: 'Or', left: acc, right: next }),
            bucket.permissive[0]
          );

    const effectiveRaw = bucket.restrictive.reduce<PolicyAst>(
      (acc, next) => ({ tag: 'And', left: acc, right: next }),
      permissiveCombined
    );

    const simplified = simplifyPolicyAst(effectiveRaw);
    const monotonic = isPolicyMonotonic(simplified);
    const orgScoped = isPolicyOrgScoped(simplified, orgMembershipType);

    summaries.push({
      table: bucket.table,
      role: bucket.role,
      privilege: bucket.privilege,
      phase: bucket.phase,
      monotonic,
      orgScoped,
      simplifiedAst: simplified
    });

    if (hasCrossTenantOrLeak(simplified, orgMembershipType)) {
      findings.push({
        source: 'blueprint',
        code: 'CROSS_TENANT_OR_LEAK',
        severity: 'error',
        table: bucket.table,
        role: bucket.role,
        privilege: bucket.privilege,
        phase: bucket.phase,
        message: `Table "${bucket.table}" (${bucket.role} ${bucket.privilege} ${bucket.phase}) combines an org-scoped membership policy with an unscoped policy via OR, allowing removed org members to retain access.`,
        hint: 'Replace bare AuthzDirectOwner + AuthzEntityMembership with AuthzMemberOwner (or add an org-scoped restrictive policy with permissive: false).'
      });
    }

    if (WRITE_PRIVILEGES.has(bucket.privilege) && simplified.tag === 'AuthzAllowAll') {
      findings.push({
        source: 'blueprint',
        code: 'ALLOW_ALL_WRITE',
        severity: 'error',
        table: bucket.table,
        role: bucket.role,
        privilege: bucket.privilege,
        phase: bucket.phase,
        message: `Table "${bucket.table}" (${bucket.role} ${bucket.privilege} ${bucket.phase}) simplifies to unconditional AuthzAllowAll on a write privilege.`,
        hint: 'Scope writes with AuthzDirectOwner, AuthzEntityMembership, or AuthzMemberOwner.'
      });
    }

    if (!monotonic) {
      findings.push({
        source: 'blueprint',
        code: 'NON_MONOTONIC_POLICY',
        severity: 'warning',
        table: bucket.table,
        role: bucket.role,
        privilege: bucket.privilege,
        phase: bucket.phase,
        message: `Table "${bucket.table}" (${bucket.role} ${bucket.privilege} ${bucket.phase}) uses NOT negation, which breaks grant-revocation monotonicity.`,
        hint: 'Prefer positive capability/membership checks or restrictive AuthzDenyAll / AuthzNotReadOnly policies instead of NOT.'
      });
    }

    if (requireOrgScoped && !orgScoped) {
      findings.push({
        source: 'blueprint',
        code: 'NOT_ORG_SCOPED',
        severity: 'error',
        table: bucket.table,
        role: bucket.role,
        privilege: bucket.privilege,
        phase: bucket.phase,
        message: `Table "${bucket.table}" (${bucket.role} ${bucket.privilege} ${bucket.phase}) does not enforce org-scoped isolation (membership_type=${orgMembershipType}).`,
        hint: 'Use AuthzEntityMembership, AuthzMemberOwner, AuthzRelatedEntityMembership, or AuthzRelatedMemberOwner bound to the organization entity.'
      });
    }
  }
}

export function analyzeBlueprintAuthz(
  rawBlueprint: Record<string, unknown>,
  options: BlueprintAnalysisOptions = {}
): BlueprintAnalysisResult {
  const { name, definition } = unwrapBlueprintDefinition(rawBlueprint, options.name ?? 'blueprint');
  const orgMembershipType = options.orgMembershipType ?? 2;
  const requireOrgScoped = options.requireOrgScoped ?? false;
  const definitionSha256 = hashBlueprintDefinition(definition);

  const findings: AuthzVerificationFinding[] = [];
  const summaries: PolicyEvaluationSummary[] = [];
  let tableCount = 0;
  let moduleTableCount = 0;

  const hasValidTables = Array.isArray(definition.tables);
  const hasInvalidTablesType = definition.tables !== undefined && !hasValidTables;
  const hasAnySection =
    hasValidTables || Array.isArray(definition.relations) || Array.isArray(definition.modules);

  if (hasInvalidTablesType || !hasAnySection) {
    findings.push({
      source: 'blueprint',
      code: 'INVALID_BLUEPRINT_STRUCTURE',
      severity: 'error',
      message: hasInvalidTablesType
        ? 'Blueprint "tables" must be an array of table definitions.'
        : 'Blueprint definition is missing a "tables", "relations", or "modules" array.',
      hint: 'Pass a valid Constructive blueprint JSON file containing a "tables" array (either at root or under "definition").'
    });
  }

  const defaultSchema =
    typeof definition.schema_name === 'string' && definition.schema_name.trim().length > 0
      ? definition.schema_name.trim()
      : undefined;

  const tables: unknown[] = Array.isArray(definition.tables) ? definition.tables : [];
  for (const entry of tables) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const tableObj = entry as Record<string, unknown>;
    const isModuleTable = Boolean(tableObj.module && typeof tableObj.module === 'object');

    if (isModuleTable) {
      moduleTableCount += 1;
      const moduleInfo = tableObj.module as Record<string, unknown>;
      const moduleLabel = typeof moduleInfo.type === 'string' ? `module:${moduleInfo.type}` : 'module';
      if (tableObj.provisions && typeof tableObj.provisions === 'object' && !Array.isArray(tableObj.provisions)) {
        for (const [key, prov] of Object.entries(tableObj.provisions as Record<string, unknown>)) {
          if (!prov || typeof prov !== 'object' || Array.isArray(prov)) continue;
          const provObj = prov as Record<string, unknown>;
          if (Array.isArray(provObj.policies) && provObj.policies.length > 0) {
            evaluateTablePolicies(
              `${moduleLabel}.${key}`,
              provObj.policies,
              provObj.grants,
              orgMembershipType,
              requireOrgScoped,
              findings,
              summaries
            );
          }
        }
      }
      if (Array.isArray(tableObj.policies) && tableObj.policies.length > 0) {
        const label =
          typeof tableObj.table_name === 'string' && tableObj.table_name.length > 0
            ? tableObj.table_name
            : moduleLabel;
        evaluateTablePolicies(
          label,
          tableObj.policies,
          tableObj.grants,
          orgMembershipType,
          requireOrgScoped,
          findings,
          summaries
        );
      }
      continue;
    }

    tableCount += 1;
    const rawTableName =
      typeof tableObj.table_name === 'string' && tableObj.table_name.length > 0
        ? tableObj.table_name
        : `table_${tableCount}`;
    const tableSchema =
      typeof tableObj.schema_name === 'string' && tableObj.schema_name.trim().length > 0
        ? tableObj.schema_name.trim()
        : defaultSchema;
    const tableName =
      tableSchema && !rawTableName.includes('.') ? `${tableSchema}.${rawTableName}` : rawTableName;
    const rawPolicies = Array.isArray(tableObj.policies) ? tableObj.policies : [];
    if (rawPolicies.length === 0) {
      findings.push({
        source: 'blueprint',
        code: 'NO_POLICIES_ON_USER_TABLE',
        severity: 'error',
        table: tableName,
        message: `User table "${tableName}" declares no RLS policies.`,
        hint: 'Add at least one Authz* policy (or AuthzDenyAll to lock the table).'
      });
      continue;
    }

    evaluateTablePolicies(
      tableName,
      rawPolicies,
      tableObj.grants,
      orgMembershipType,
      requireOrgScoped,
      findings,
      summaries
    );
  }

  const relations = Array.isArray(definition.relations) ? definition.relations : [];
  for (const rel of relations) {
    if (!rel || typeof rel !== 'object' || Array.isArray(rel)) continue;
    const relObj = rel as Record<string, unknown>;
    if (!Array.isArray(relObj.policies) || relObj.policies.length === 0) continue;
    const junctionName =
      typeof relObj.junction_table_name === 'string' && relObj.junction_table_name.length > 0
        ? relObj.junction_table_name
        : `${String(relObj.source_table ?? 'source')}_${String(relObj.target_table ?? 'target')}`;
    evaluateTablePolicies(
      junctionName,
      relObj.policies,
      relObj.grants,
      orgMembershipType,
      requireOrgScoped,
      findings,
      summaries
    );
  }

  const errorCount = findings.filter((f) => f.severity === 'error' || f.severity === 'critical' || f.severity === 'high').length;
  return {
    name,
    definitionSha256,
    tableCount,
    moduleTableCount,
    effectivePolicyCount: summaries.length,
    allMonotonic: summaries.every((s) => s.monotonic),
    allOrgScoped: summaries.every((s) => s.orgScoped),
    policies: summaries,
    findings,
    ok: errorCount === 0
  };
}

export function buildInMemoryCertificate(
  analysis: BlueprintAnalysisResult,
  options: BlueprintAnalysisOptions = {}
): BlueprintVerificationCertificate {
  const errorCount = analysis.findings.filter((f) => f.severity === 'error').length;
  const warningCount = analysis.findings.filter((f) => f.severity === 'warning').length;
  const policies: BlueprintCertificatePolicyEntry[] = analysis.policies.map((p) => ({
    table: p.table,
    role: p.role,
    privilege: p.privilege,
    phase: p.phase,
    monotonic: p.monotonic,
    orgScoped: p.orgScoped,
    simplifiedAst: p.simplifiedAst
  }));

  const payload: BlueprintVerificationCertificatePayload = {
    schemaVersion: BLUEPRINT_CERTIFICATE_SCHEMA_VERSION,
    blueprint: analysis.name,
    definitionSha256: analysis.definitionSha256,
    verified: analysis.ok,
    proofBasis: {
      prover: 'constructive-cli-static',
      semanticsPackage: '@constructive-io/cli',
      coveredAuthzNodeCount: REGISTERED_AUTHZ_NODES.size,
      theorems: [
        'ConjunctiveNarrowing',
        'GrantRevocationMonotonic',
        'OrgScopedIsolation',
        'SimplifyPreservesSemantics'
      ]
    },
    options: {
      requireOrgScoped: options.requireOrgScoped ?? false,
      orgMembershipType: options.orgMembershipType ?? 2
    },
    summary: {
      tableCount: analysis.tableCount,
      moduleTableCount: analysis.moduleTableCount,
      effectivePolicyCount: analysis.effectivePolicyCount,
      allMonotonic: analysis.allMonotonic,
      allOrgScoped: analysis.allOrgScoped,
      errorCount,
      warningCount
    },
    policies,
    findings: analysis.findings
      .filter((f) => f.severity === 'error' || f.severity === 'warning')
      .map((f) => ({
        code: f.code,
        severity: f.severity === 'warning' ? 'warning' : 'error',
        table: f.table,
        role: f.role,
        privilege: f.privilege,
        phase: f.phase,
        message: f.message
      }))
  };

  return {
    ...payload,
    certificateSha256: computeCertificateSha256(payload)
  };
}

export function validateCertificateAgainstBlueprint(
  certificate: BlueprintVerificationCertificate,
  blueprintAnalysis?: BlueprintAnalysisResult
): { summary: CertificateCheckSummary; findings: AuthzVerificationFinding[] } {
  const integrity = verifyCertificateIntegrity(certificate);
  const errors = [...integrity.errors];
  const findings: AuthzVerificationFinding[] = integrity.errors.map((err) => ({
    source: 'certificate',
    code: 'CERT1',
    severity: 'critical',
    message: err,
    hint: 'Regenerate the verification certificate from the current blueprint definition.'
  }));

  let matchesBlueprint: boolean | undefined;
  if (blueprintAnalysis) {
    matchesBlueprint = certificate.definitionSha256 === blueprintAnalysis.definitionSha256;
    if (!matchesBlueprint) {
      const msg =
        `Certificate definitionSha256 ("${certificate.definitionSha256}") does not match blueprint "${blueprintAnalysis.name}" ("${blueprintAnalysis.definitionSha256}").`;
      errors.push(msg);
      findings.push({
        source: 'certificate',
        code: 'CERT_DIGEST_MISMATCH',
        severity: 'critical',
        message: msg,
        hint: 'The blueprint changed after this certificate was emitted; recompile and re-emit the verification certificate.'
      });
    }
  }

  return {
    summary: {
      schemaVersion: String(certificate.schemaVersion ?? ''),
      blueprint: String(certificate.blueprint ?? ''),
      definitionSha256: String(certificate.definitionSha256 ?? ''),
      certificateSha256: String(certificate.certificateSha256 ?? ''),
      verified: Boolean(certificate.verified),
      valid: errors.length === 0,
      ...(matchesBlueprint !== undefined ? { matchesBlueprint } : {}),
      ...(certificate.proofBasis ? { proofBasis: certificate.proofBasis } : {}),
      errors
    },
    findings
  };
}

export function crossCheckCertificateAgainstCatalog(
  tables: readonly TableSnapshot[],
  graph: RoleGraph,
  certificate: BlueprintVerificationCertificate,
  options: { database: string; schema?: string; ignoreRoles?: string[] }
): LiveCrossCheckSummary {
  const rawFindings: SafegresFinding[] = checkBlueprintCertificate(tables, graph, certificate, {
    schema: options.schema,
    ignoreRoles: options.ignoreRoles
  });

  const findings: AuthzVerificationFinding[] = rawFindings.map((f) => ({
    source: 'live',
    code: f.code,
    severity: f.severity === 'critical' ? 'critical' : f.severity === 'high' ? 'high' : 'warning',
    schema: f.schema,
    table: f.table,
    role: f.role,
    privilege: f.privilege,
    message: f.message,
    hint: f.hint
  }));

  return {
    database: options.database,
    ...(options.schema ? { schema: options.schema } : {}),
    tableCount: tables.length,
    findings,
    ok: findings.length === 0
  };
}

export function isOrgMembershipNode(nodeType: string): boolean {
  return ORG_MEMBERSHIP_NODES.has(nodeType);
}
