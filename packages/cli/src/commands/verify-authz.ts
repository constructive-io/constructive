import { CliError, type CommandContext, ExitCode, type NextStep, type ReadCommand } from '@agentic-kit/command';
import { alignColumns } from '@agentic-kit/harness';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { getPgEnvOptions } from 'pg-env';
import {
  type BlueprintVerificationCertificate,
  introspectRoleGraph,
  introspectTables,
  type RoleGraph,
  type TableSnapshot
} from 'safegres';
import { z } from 'zod';

import {
  analyzeBlueprintAuthz,
  type AuthzVerificationFinding,
  type BlueprintAnalysisResult,
  buildInMemoryCertificate,
  type CertificateCheckSummary,
  crossCheckCertificateAgainstCatalog,
  type LiveCrossCheckSummary,
  type TrustBoundaryStatus,
  validateCertificateAgainstBlueprint,
  type VerifyAuthzReport
} from '../authz/blueprint-verify';
import type { CliCode } from '../errors';
import { CLI_NAME } from '../session';

const CERTIFICATE_FILENAME = 'verification-certificate.json';

const VerifyAuthzInput = z.object({
  blueprint: z.string().optional().describe('Path to a blueprint JSON file or a directory containing blueprint.json / definition.json'),
  certificate: z.string().optional().describe('Path to a verification-certificate.json file (auto-detected beside the blueprint if omitted)'),
  require_org_scoped: z.boolean().optional().describe('Fail if any user table policy does not enforce organization-scoped isolation'),
  org_membership_type: z.number().int().positive().optional().describe('Membership type ID for org-scoped checks (default: 2)'),
  live: z.boolean().optional().describe('Cross-check verified policies against a live PostgreSQL catalog via Safegres'),
  database: z.string().optional().describe('PostgreSQL database name for --live (defaults to PGDATABASE)'),
  pg_schema: z.string().optional().describe('PostgreSQL schema filter for unqualified table names during --live cross-check'),
  ignore_role: z.array(z.string()).optional().describe('Roles to exclude from uncertified grant checks during --live cross-check')
});

export type VerifyAuthzInputValues = z.infer<typeof VerifyAuthzInput>;

export interface LiveCatalogIntrospector {
  (options: { database?: string; schema?: string }): Promise<{
    database: string;
    tables: TableSnapshot[];
    roleGraph: RoleGraph;
  }>;
}

function readJsonObject(filePath: string, label: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) {
    throw new CliError<CliCode>({
      code: 'not-found',
      message: `${label} file not found: ${filePath}`,
      exitCode: ExitCode.failure
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `Failed to parse ${label} JSON at ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
      exitCode: ExitCode.usage
    });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `${label} at ${filePath} must be a JSON object.`,
      exitCode: ExitCode.usage
    });
  }
  return parsed as Record<string, unknown>;
}

function resolveInputPaths(
  input: VerifyAuthzInputValues,
  cwd: string
): { blueprintPath?: string; certificatePath?: string } {
  let blueprintPath: string | undefined;
  let certificatePath: string | undefined;

  if (input.blueprint) {
    const resolved = path.resolve(cwd, input.blueprint);
    if (!fs.existsSync(resolved)) {
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `Blueprint path not found: ${resolved}`,
        exitCode: ExitCode.failure
      });
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      const candidates = ['blueprint.json', 'definition.json'];
      blueprintPath = candidates.map((file) => path.join(resolved, file)).find((file) => fs.existsSync(file));
      if (!blueprintPath && !input.certificate) {
        const certCandidate = path.join(resolved, CERTIFICATE_FILENAME);
        if (fs.existsSync(certCandidate)) {
          certificatePath = certCandidate;
        }
      }
      if (!blueprintPath && !certificatePath && !input.certificate) {
        throw new CliError<CliCode>({
          code: 'not-found',
          message: `No blueprint.json, definition.json, or ${CERTIFICATE_FILENAME} found in ${resolved}.`,
          exitCode: ExitCode.failure
        });
      }
      if (!input.certificate && !certificatePath) {
        const siblingCert = path.join(resolved, CERTIFICATE_FILENAME);
        if (fs.existsSync(siblingCert)) certificatePath = siblingCert;
      }
    } else {
      blueprintPath = resolved;
      if (!input.certificate) {
        const siblingCert = path.join(path.dirname(resolved), CERTIFICATE_FILENAME);
        if (fs.existsSync(siblingCert)) certificatePath = siblingCert;
      }
    }
  }

  if (input.certificate) {
    certificatePath = path.resolve(cwd, input.certificate);
  }

  if (!blueprintPath && !certificatePath) {
    throw new CliError<CliCode>({
      code: 'missing-input',
      message: 'Provide a blueprint path or --certificate <path> to verify.',
      hint: `Example: ${CLI_NAME} verify-authz ./blueprint.json`,
      exitCode: ExitCode.usage
    });
  }

  return { blueprintPath, certificatePath };
}

async function defaultIntrospectLiveCatalog(options: {
  database?: string;
  schema?: string;
}): Promise<{ database: string; tables: TableSnapshot[]; roleGraph: RoleGraph }> {
  const pgConfig = getPgEnvOptions(options.database ? { database: options.database } : {});
  const database = options.database ?? pgConfig.database ?? 'postgres';
  const client = new Client({
    host: pgConfig.host,
    port: pgConfig.port,
    user: pgConfig.user,
    password: pgConfig.password,
    database
  });
  await client.connect();
  try {
    const tables = await introspectTables(client, {
      schemas: options.schema ? [options.schema] : undefined
    });
    const roleGraph = await introspectRoleGraph(client);
    return { database, tables, roleGraph };
  } finally {
    await client.end();
  }
}

export async function runVerifyAuthz(
  input: VerifyAuthzInputValues,
  cwd: string,
  introspectLive: LiveCatalogIntrospector = defaultIntrospectLiveCatalog
): Promise<VerifyAuthzReport> {
  const { blueprintPath, certificatePath } = resolveInputPaths(input, cwd);
  const findings: AuthzVerificationFinding[] = [];
  const trustBoundaries: TrustBoundaryStatus[] = [];

  let blueprintResult: (BlueprintAnalysisResult & { path: string }) | undefined;
  let certificateSummary: (CertificateCheckSummary & { path?: string }) | undefined;
  let loadedCertificate: BlueprintVerificationCertificate | undefined;
  let liveSummary: LiveCrossCheckSummary | undefined;

  if (blueprintPath) {
    const rawBlueprint = readJsonObject(blueprintPath, 'Blueprint');
    const fallbackName = path.basename(blueprintPath, path.extname(blueprintPath));
    const analysis = analyzeBlueprintAuthz(rawBlueprint, {
      name: fallbackName,
      requireOrgScoped: input.require_org_scoped,
      orgMembershipType: input.org_membership_type
    });
    blueprintResult = { ...analysis, path: blueprintPath };
    findings.push(...analysis.findings);
    const errorCount = analysis.findings.filter((f) => f.severity === 'error' || f.severity === 'critical' || f.severity === 'high').length;
    const warningCount = analysis.findings.filter((f) => f.severity === 'warning').length;
    trustBoundaries.push({
      layer: 'Static Policy Analysis',
      status: analysis.ok ? 'passed' : 'failed',
      details: analysis.ok
        ? `${analysis.tableCount} user table(s), ${analysis.effectivePolicyCount} effective policy bucket(s), monotonic=${analysis.allMonotonic}, orgScoped=${analysis.allOrgScoped}${warningCount > 0 ? `, ${warningCount} warning(s)` : ''}`
        : `${errorCount} error(s), ${warningCount} warning(s) across ${analysis.tableCount} user table(s)`
    });
  } else {
    trustBoundaries.push({
      layer: 'Static Policy Analysis',
      status: 'skipped',
      details: 'No blueprint file provided'
    });
  }

  if (certificatePath) {
    const rawCert = readJsonObject(certificatePath, 'Verification certificate') as unknown as BlueprintVerificationCertificate;
    loadedCertificate = rawCert;
    const { summary, findings: certFindings } = validateCertificateAgainstBlueprint(rawCert, blueprintResult);
    certificateSummary = { ...summary, path: certificatePath };
    findings.push(...certFindings);
    trustBoundaries.push({
      layer: 'Proof Certificate',
      status: summary.valid ? 'passed' : 'failed',
      details: summary.valid
        ? `schema v${summary.schemaVersion}, SHA-256 verified${summary.matchesBlueprint === true ? ', matches blueprint digest' : ''}${summary.proofBasis ? `, ${summary.proofBasis.theorems.length} theorem(s)` : ''}`
        : `${summary.errors.length} integrity error(s)`
    });
  } else {
    trustBoundaries.push({
      layer: 'Proof Certificate',
      status: 'skipped',
      details: 'No verification-certificate.json provided or found beside blueprint'
    });
  }

  if (input.live) {
    const certForLive: BlueprintVerificationCertificate | undefined =
      loadedCertificate ??
      (blueprintResult && blueprintResult.ok
        ? buildInMemoryCertificate(blueprintResult, {
            requireOrgScoped: input.require_org_scoped,
            orgMembershipType: input.org_membership_type
          })
        : undefined);

    if (!certForLive) {
      trustBoundaries.push({
        layer: 'Live Catalog Cross-Check',
        status: 'skipped',
        details: 'Skipped because static blueprint verification failed'
      });
    } else {
      const { database, tables, roleGraph } = await introspectLive({
        database: input.database,
        schema: input.pg_schema
      });
      liveSummary = crossCheckCertificateAgainstCatalog(tables, roleGraph, certForLive, {
        database,
        schema: input.pg_schema,
        ignoreRoles: input.ignore_role
      });
      findings.push(...liveSummary.findings);
      trustBoundaries.push({
        layer: 'Live Catalog Cross-Check',
        status: liveSummary.ok ? 'passed' : 'failed',
        details: liveSummary.ok
          ? `Database "${liveSummary.database}" (${liveSummary.tableCount} table(s)): RLS enabled, pg_policy clauses present, and effective grants match certificate`
          : `Database "${liveSummary.database}": ${liveSummary.findings.length} catalog discrepancy finding(s)`
      });
    }
  } else {
    trustBoundaries.push({
      layer: 'Live Catalog Cross-Check',
      status: 'skipped',
      details: 'Pass --live to cross-check against a PostgreSQL catalog'
    });
  }

  const hasBlockingFinding = findings.some(
    (f) => f.severity === 'critical' || f.severity === 'high' || f.severity === 'error'
  );

  return {
    ok: !hasBlockingFinding,
    ...(blueprintResult ? { blueprint: blueprintResult } : {}),
    ...(certificateSummary ? { certificate: certificateSummary } : {}),
    ...(liveSummary ? { live: liveSummary } : {}),
    trustBoundaries,
    findings
  };
}

export function formatVerifyAuthzReport(report: VerifyAuthzReport): string {
  const lines: string[] = [];
  lines.push(`Authz Verification Report: ${report.ok ? 'PASS' : 'FAIL'}`);

  if (report.blueprint) {
    lines.push(
      `Blueprint: ${report.blueprint.name} (sha256: ${report.blueprint.definitionSha256.slice(0, 12)}...)`
    );
  }
  if (report.certificate) {
    lines.push(
      `Certificate: ${report.certificate.blueprint} (v${report.certificate.schemaVersion}, sha256: ${report.certificate.certificateSha256.slice(0, 12)}...)`
    );
  }

  lines.push('');
  lines.push('Trust Boundaries');
  lines.push(
    ...alignColumns([
      ['LAYER', 'STATUS', 'DETAILS'],
      ...report.trustBoundaries.map((tb) => [tb.layer, tb.status.toUpperCase(), tb.details])
    ])
  );

  if (report.blueprint && report.blueprint.policies.length > 0) {
    const byTable = new Map<
      string,
      { roles: Set<string>; privs: Set<string>; monotonic: boolean; orgScoped: boolean }
    >();
    for (const p of report.blueprint.policies) {
      let row = byTable.get(p.table);
      if (!row) {
        row = { roles: new Set(), privs: new Set(), monotonic: true, orgScoped: true };
        byTable.set(p.table, row);
      }
      row.roles.add(p.role);
      row.privs.add(p.privilege);
      if (!p.monotonic) row.monotonic = false;
      if (!p.orgScoped) row.orgScoped = false;
    }

    lines.push('');
    lines.push('Verified Table Policies');
    lines.push(
      ...alignColumns([
        ['TABLE', 'ROLES', 'PRIVILEGES', 'MONOTONIC', 'ORG-SCOPED'],
        ...[...byTable.entries()].map(([table, info]) => [
          table,
          [...info.roles].sort().join(', '),
          [...info.privs].sort().join(', '),
          info.monotonic ? 'yes' : 'no',
          info.orgScoped ? 'yes' : 'no'
        ])
      ])
    );
  }

  if (report.findings.length > 0) {
    lines.push('');
    lines.push(`Findings (${report.findings.length})`);
    for (const finding of report.findings) {
      const targetParts = [finding.schema ? `${finding.schema}.${finding.table ?? ''}` : finding.table, finding.role, finding.privilege]
        .filter(Boolean)
        .join(' ');
      const scope = targetParts ? ` [${targetParts}]` : '';
      lines.push(`  [${finding.severity.toUpperCase()}] ${finding.code}${scope}: ${finding.message}`);
      if (finding.hint) {
        lines.push(`    fix: ${finding.hint}`);
      }
    }
  }

  return lines.join('\n');
}

function nextStepsFor(report: VerifyAuthzReport, input: VerifyAuthzInputValues, ctx: CommandContext): NextStep[] {
  const steps: NextStep[] = [];
  if (!report.ok) {
    steps.push(ctx.next(['access', 'types'], 'List the Authz rule types and their security properties'));
    steps.push(ctx.next(['help', 'rules'], 'Read the access rule shape and composition guide'));
    return steps;
  }
  if (!input.live && report.blueprint) {
    steps.push(
      ctx.next(
        ['verify-authz', input.blueprint, '--live'],
        'Cross-check the verified policies against a live PostgreSQL catalog via Safegres'
      )
    );
  }
  if (report.blueprint) {
    steps.push(
      ctx.next(
        ['blueprint', 'apply', '--input', `@${input.blueprint}`, '--dry-run'],
        'Preview applying this verified blueprint to the bound database'
      )
    );
  }
  return steps;
}

const verifyAuthzCommand: ReadCommand<typeof VerifyAuthzInput, VerifyAuthzReport> = {
  name: 'verify-authz',
  summary: 'Verify blueprint authorization policies, proof certificates, and live RLS catalogs',
  description:
    'Statically verifies blueprint Authz* policies against formal security invariants (cross-tenant OR leaks, unconditional writes, non-monotonic negation, missing policies, and unregistered nodes), validates verification-certificate.json canonical SHA-256 envelopes, and optionally cross-checks a live PostgreSQL catalog via Safegres (--live).',
  effect: 'read',
  input: VerifyAuthzInput,
  positionals: ['blueprint'],
  examples: [
    { command: `${CLI_NAME} verify-authz ./blueprint.json`, description: 'Verify a blueprint file (and sibling verification-certificate.json if present)' },
    { command: `${CLI_NAME} verify-authz ./blueprint.json --require-org-scoped`, description: 'Enforce strict organization-scoped tenant isolation on every user table' },
    { command: `${CLI_NAME} verify-authz --certificate ./verification-certificate.json --live --schema app_public`, description: 'Cross-check a verification certificate against a live PostgreSQL catalog' }
  ],
  notes: [
    'With --live, PostgreSQL connection settings come from standard PG* environment variables (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE) or --database.',
    'Exits with code 0 when all enabled assurance layers pass, and exit code 1 (authz-verification-failed) with structured findings when any blocking invariant fails.'
  ],
  async run(input, ctx) {
    const report = await runVerifyAuthz(input, ctx.cwd);
    const text = formatVerifyAuthzReport(report);
    const next = nextStepsFor(report, input, ctx);

    if (!report.ok) {
      const errorCount = report.findings.filter(
        (f) => f.severity === 'critical' || f.severity === 'high' || f.severity === 'error'
      ).length;
      throw new CliError<CliCode>({
        code: 'authz-verification-failed',
        message: `Authz verification failed with ${errorCount} blocking finding(s).\n\n${text}`,
        hint: 'Fix the reported policy or certificate findings and re-run verify-authz.',
        exitCode: ExitCode.failure,
        details: report,
        next
      });
    }

    const warnings = report.findings
      .filter((f) => f.severity === 'warning')
      .map((f) => `${f.code}${f.table ? ` (${f.table})` : ''}: ${f.message}`);

    return {
      data: report,
      text,
      warnings,
      next
    };
  }
};

export const verifyAuthzCommands = [verifyAuthzCommand];
