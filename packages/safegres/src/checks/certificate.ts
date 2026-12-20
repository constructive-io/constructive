/**
 * Cross-checks a machine-readable Blueprint Verification Certificate (schema
 * version 1.0) against introspected PostgreSQL catalog snapshots and the
 * Safegres effective-grant lattice.
 *
 * Keeps `safegres` completely standalone (zero dependency on closed-source
 * packages) by validating the canonical JSON SHA-256 envelope directly and
 * checking catalog reality against the certificate's attested policy surface:
 *
 *   - CERT1 (critical): certificate schema/integrity/verified status invalid
 *   - CERT2 (critical): certified table has RLS disabled (or is missing)
 *   - CERT3 (high):     certified (table, role, privilege, phase) lacks an
 *                       applicable permissive policy clause in PostgreSQL
 *   - CERT4 (high):     certified table grants an effective RLS privilege to a
 *                       role that is not attested in the certificate
 */

import * as crypto from 'crypto';

import type { PgPrivilege, PolicyInfo, TableSnapshot } from '../pg/introspect';
import type { Finding } from '../types';
import { CLAUSE_REQUIRED, POLICY_CMDS } from './coverage';
import { effectiveColumnGrants, effectiveGrants, type RoleGraph } from './lattice';

export const BLUEPRINT_CERTIFICATE_SCHEMA_VERSION = '1.0' as const;

export interface BlueprintCertificateProofBasis {
  readonly prover: string;
  readonly semanticsPackage: string;
  readonly coveredAuthzNodeCount: number;
  readonly theorems: readonly string[];
}

export interface BlueprintCertificateOptions {
  readonly requireOrgScoped: boolean;
  readonly orgMembershipType: number;
}

export interface BlueprintCertificateSummary {
  readonly tableCount: number;
  readonly moduleTableCount: number;
  readonly effectivePolicyCount: number;
  readonly allMonotonic: boolean;
  readonly allOrgScoped: boolean;
  readonly errorCount: number;
  readonly warningCount: number;
}

export interface BlueprintCertificatePolicyEntry {
  readonly table: string;
  readonly role: string;
  readonly privilege: string;
  readonly phase: 'using' | 'with_check';
  readonly monotonic: boolean;
  readonly orgScoped: boolean;
  readonly simplifiedAst: unknown;
}

export interface BlueprintCertificateFinding {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly table?: string;
  readonly role?: string;
  readonly privilege?: string;
  readonly phase?: 'using' | 'with_check';
  readonly message: string;
}

export interface BlueprintVerificationCertificatePayload {
  readonly schemaVersion: string;
  readonly blueprint: string;
  readonly definitionSha256: string;
  readonly verified: boolean;
  readonly proofBasis: BlueprintCertificateProofBasis;
  readonly options: BlueprintCertificateOptions;
  readonly summary: BlueprintCertificateSummary;
  readonly policies: readonly BlueprintCertificatePolicyEntry[];
  readonly findings: readonly BlueprintCertificateFinding[];
}

export interface BlueprintVerificationCertificate
  extends BlueprintVerificationCertificatePayload {
  readonly certificateSha256: string;
}

export interface CertificateIntegrityResult {
  readonly valid: boolean;
  readonly errors: string[];
}

export interface CertificateCrossCheckOptions {
  /** Optional schema filter when certificate table names are unqualified. */
  schema?: string;
  /** Roles to exclude from CERT4 uncertified-grant checks (e.g. table owners). */
  ignoreRoles?: string[];
  /** Emit CERT2 when a certified table is absent from `tables` (default: true). */
  requireAllTables?: boolean;
}

const RLS_PRIVILEGES = new Set<string>(['SELECT', 'INSERT', 'UPDATE', 'DELETE']);

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeValue(item)));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const v = obj[key];
    if (v !== undefined) {
      sorted[key] = canonicalizeValue(v);
    }
  }
  return sorted;
}

/** Deterministic canonical JSON serialization with recursively sorted keys. */
export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

/** Computes the canonical SHA-256 hex digest of a certificate payload. */
export function computeCertificateSha256(
  payload: BlueprintVerificationCertificatePayload
): string {
  return crypto
    .createHash('sha256')
    .update(canonicalJsonStringify(payload), 'utf8')
    .digest('hex');
}

/**
 * Validates the structural integrity, schema version, canonical SHA-256 digest,
 * and verified status of a Blueprint Verification Certificate.
 */
export function verifyCertificateIntegrity(
  certificate: BlueprintVerificationCertificate
): CertificateIntegrityResult {
  const errors: string[] = [];

  if (!certificate || typeof certificate !== 'object') {
    return { valid: false, errors: ['Certificate must be a non-null object.'] };
  }

  if (certificate.schemaVersion !== BLUEPRINT_CERTIFICATE_SCHEMA_VERSION) {
    errors.push(
      `Unsupported certificate schemaVersion "${String(certificate.schemaVersion)}" (expected "${BLUEPRINT_CERTIFICATE_SCHEMA_VERSION}").`
    );
  }

  const { certificateSha256, ...payload } = certificate;
  const expectedHash = computeCertificateSha256(payload);
  if (certificateSha256 !== expectedHash) {
    errors.push(
      `Certificate integrity check failed: certificateSha256 mismatch (got "${certificateSha256}", expected "${expectedHash}").`
    );
  }

  if (!Array.isArray(certificate.policies)) {
    errors.push('Certificate is malformed: "policies" must be an array.');
  }

  if (!certificate.verified || (certificate.summary?.errorCount ?? 0) > 0) {
    errors.push(
      `Certificate for "${certificate.blueprint}" is not verified (errorCount=${certificate.summary?.errorCount ?? 'unknown'}).`
    );
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function normalizePrivilege(privilege: string): PgPrivilege | null {
  const upper = privilege.toUpperCase();
  if (RLS_PRIVILEGES.has(upper)) {
    return upper as PgPrivilege;
  }
  return null;
}

function policyAppliesToRole(
  p: PolicyInfo,
  role: string,
  graph: RoleGraph
): boolean {
  if (p.roles.includes('PUBLIC') || p.roles.includes(role)) return true;
  const ancestors = graph.get(role)?.inheritsFrom ?? [];
  return ancestors.some((a) => p.roles.includes(a));
}

function hasPolicyClauseForRole(
  table: TableSnapshot,
  role: string,
  privilege: PgPrivilege,
  phase: 'using' | 'with_check',
  graph: RoleGraph
): boolean {
  return table.policies.some(
    (p) =>
      p.permissive &&
      POLICY_CMDS[p.cmd].includes(privilege) &&
      policyAppliesToRole(p, role, graph) &&
      (phase === 'using' ? p.using != null : p.withCheck != null)
  );
}

function findMatchingTable(
  tables: readonly TableSnapshot[],
  certTableName: string,
  defaultSchema?: string
): TableSnapshot | undefined {
  const dotIdx = certTableName.indexOf('.');
  if (dotIdx !== -1) {
    const schema = certTableName.slice(0, dotIdx);
    const name = certTableName.slice(dotIdx + 1);
    return tables.find((t) => t.schema === schema && t.name === name);
  }
  if (defaultSchema) {
    return tables.find(
      (t) => t.schema === defaultSchema && t.name === certTableName
    );
  }
  return tables.find((t) => t.name === certTableName);
}

/**
 * Cross-checks a Blueprint Verification Certificate against introspected
 * PostgreSQL tables and the Safegres effective-grant lattice.
 */
export function checkBlueprintCertificate(
  tables: readonly TableSnapshot[],
  graph: RoleGraph,
  certificate: BlueprintVerificationCertificate,
  options: CertificateCrossCheckOptions = {}
): Finding[] {
  const findings: Finding[] = [];
  const integrity = verifyCertificateIntegrity(certificate);
  if (!integrity.valid) {
    for (const err of integrity.errors) {
      findings.push({
        code: 'CERT1',
        severity: 'critical',
        category: 'match',
        direction: 'fail-open',
        dimension: 'security',
        message: err,
        hint: 'Regenerate the blueprint verification certificate from the verified blueprint definition before deploying.'
      });
    }
    return findings;
  }

  const requireAllTables = options.requireAllTables ?? true;
  const ignoreRoles = new Set(options.ignoreRoles ?? []);

  // Group certified policies by table name
  const policiesByTable = new Map<string, BlueprintCertificatePolicyEntry[]>();
  for (const entry of certificate.policies) {
    const list = policiesByTable.get(entry.table);
    if (list) list.push(entry);
    else policiesByTable.set(entry.table, [entry]);
  }

  // Collect all candidate roles from the RoleGraph, table grants, and column grants
  const knownRoles = new Set<string>(graph.keys());
  for (const t of tables) {
    for (const g of t.grants) {
      if (g.role !== 'PUBLIC') knownRoles.add(g.role);
    }
    for (const cg of t.columnGrants) {
      if (cg.role !== 'PUBLIC') knownRoles.add(cg.role);
    }
  }

  for (const [certTable, entries] of policiesByTable.entries()) {
    const table = findMatchingTable(tables, certTable, options.schema);
    if (!table) {
      if (requireAllTables) {
        findings.push({
          code: 'CERT2',
          severity: 'critical',
          category: 'match',
          direction: 'fail-open',
          dimension: 'security',
          schema: options.schema,
          table: certTable,
          message: `Certified table "${certTable}" from blueprint "${certificate.blueprint}" was not found in the introspected database catalog`,
          hint: 'Ensure the blueprint has been deployed to this database or pass the matching schema filter.'
        });
      }
      continue;
    }

    if (!table.rlsEnabled) {
      findings.push({
        code: 'CERT2',
        severity: 'critical',
        category: 'match',
        direction: 'fail-open',
        dimension: 'security',
        schema: table.schema,
        table: table.name,
        message: `Certified table ${table.schema}.${table.name} has Row-Level Security disabled in PostgreSQL, violating blueprint "${certificate.blueprint}" certificate`,
        hint: `Run ALTER TABLE ${table.schema}.${table.name} ENABLE ROW LEVEL SECURITY;`
      });
      continue;
    }

    // Track attested (role, privilege) pairs for CERT4
    const attested = new Set<string>();

    for (const entry of entries) {
      const priv = normalizePrivilege(entry.privilege);
      if (!priv) continue;
      attested.add(`${entry.role}:${priv}`);

      // CERT3: check that the required policy clause actually exists in pg_policy
      const requiredClause = CLAUSE_REQUIRED[priv];
      if (!requiredClause) continue;
      if (!hasPolicyClauseForRole(table, entry.role, priv, entry.phase, graph)) {
        findings.push({
          code: 'CERT3',
          severity: 'high',
          category: 'match',
          direction: 'fail-closed',
          dimension: 'security',
          schema: table.schema,
          table: table.name,
          role: entry.role,
          privilege: priv,
          message: `Certified ${entry.phase.toUpperCase()} policy for ${entry.role} ${priv} on ${table.schema}.${table.name} is missing in PostgreSQL`,
          hint: 'Re-run blueprint policy deployment so PostgreSQL pg_policy matches the verification certificate.'
        });
      }
    }

    // CERT4: detect effective RLS grants on this certified table not attested in certificate
    for (const role of knownRoles) {
      if (ignoreRoles.has(role)) continue;
      const attrs = graph.get(role);
      if (attrs?.isSuper || attrs?.bypassRls) continue;

      const eff = effectiveGrants(table, role, graph);
      const effCols = effectiveColumnGrants(table, role, graph);
      const allEff: Array<{ privilege: PgPrivilege; via: string; columns?: string[] }> = [
        ...eff,
        ...effCols
      ];
      for (const g of allEff) {
        if (!RLS_PRIVILEGES.has(g.privilege)) continue;
        if (attested.has(`${role}:${g.privilege}`) || attested.has(`PUBLIC:${g.privilege}`)) {
          continue;
        }
        // Also allow if an ancestor of `role` is attested for this privilege
        const ancestors = attrs?.inheritsFrom ?? [];
        if (ancestors.some((a) => attested.has(`${a}:${g.privilege}`))) {
          continue;
        }
        const scope = g.columns ? ` on columns (${g.columns.join(', ')}) of` : ' on';
        findings.push({
          code: 'CERT4',
          severity: 'high',
          category: 'match',
          direction: 'fail-open',
          dimension: 'security',
          schema: table.schema,
          table: table.name,
          role,
          privilege: g.privilege,
          message: `Role "${role}" holds effective ${g.privilege} (via ${g.via})${scope} certified table ${table.schema}.${table.name}, which is not attested in blueprint "${certificate.blueprint}" certificate`,
          hint: `Revoke the uncertified ${g.privilege} grant or add an explicit verified policy for "${role}" in the blueprint.`
        });
      }
    }
  }

  return findings;
}
