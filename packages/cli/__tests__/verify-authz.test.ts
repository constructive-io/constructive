import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  type BlueprintVerificationCertificate,
  type RoleGraph,
  type TableSnapshot
} from 'safegres';
import { PassThrough, Writable } from 'stream';

import {
  analyzeBlueprintAuthz,
  buildInMemoryCertificate
} from '../src/authz/blueprint-verify';
import { createConstructiveCli } from '../src/cli';
import {
  formatVerifyAuthzReport,
  type LiveCatalogIntrospector,
  runVerifyAuthz
} from '../src/commands/verify-authz';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-verify-authz-'));
}

function makeSafeOrgBlueprint(): Record<string, unknown> {
  return {
    name: 'org-crm',
    definition: {
      tables: [
        {
          table_name: 'contacts',
          fields: [
            { name: 'organization_id', type: 'uuid' },
            { name: 'owner_id', type: 'uuid' },
            { name: 'email', type: 'text' }
          ],
          policies: [
            {
              $type: 'AuthzEntityMembership',
              privileges: ['select', 'insert'],
              data: {
                membership_type: 'org',
                entity_field: 'organization_id'
              }
            },
            {
              $type: 'AuthzMemberOwner',
              privileges: ['update', 'delete'],
              data: {
                membership_type: 'org',
                entity_field: 'organization_id',
                owned_by_field: 'owner_id'
              }
            }
          ]
        }
      ],
      modules: [
        {
          name: 'org_memberships',
          type: 'entity_membership'
        }
      ]
    }
  };
}

function makeValidCertificate(blueprint: Record<string, unknown>): BlueprintVerificationCertificate {
  const analysis = analyzeBlueprintAuthz(blueprint, { requireOrgScoped: true });
  return buildInMemoryCertificate(analysis, { requireOrgScoped: true });
}

const ORG_MEMBERSHIP_PREDICATE =
  'organization_id = ANY (ARRAY(SELECT m.entity_id FROM app_memberships.org_memberships AS m WHERE m.actor_id = ((SELECT current_principal_id()))))';

const ORG_MEMBER_OWNER_PREDICATE =
  `owner_id = ((SELECT current_principal_id())) AND ${ORG_MEMBERSHIP_PREDICATE}`;

function makeMatchingCatalog(): {
  database: string;
  tables: TableSnapshot[];
  roleGraph: RoleGraph;
  } {
  const roleGraph: RoleGraph = new Map([
    [
      'authenticated',
      {
        name: 'authenticated',
        isSuper: false,
        bypassRls: false,
        inheritsFrom: [],
        canSetRole: []
      }
    ],
    [
      'anonymous',
      {
        name: 'anonymous',
        isSuper: false,
        bypassRls: false,
        inheritsFrom: [],
        canSetRole: []
      }
    ]
  ]);

  return {
    database: 'test_db',
    tables: [
      {
        schema: 'app_public',
        name: 'contacts',
        oid: 1001,
        owner: 'postgres',
        isPartitioned: false,
        rlsEnabled: true,
        rlsForced: false,
        grants: [
          { role: 'authenticated', privilege: 'SELECT', grantable: false, bypassRls: false },
          { role: 'authenticated', privilege: 'INSERT', grantable: false, bypassRls: false },
          { role: 'authenticated', privilege: 'UPDATE', grantable: false, bypassRls: false },
          { role: 'authenticated', privilege: 'DELETE', grantable: false, bypassRls: false }
        ],
        columnGrants: [],
        policies: [
          {
            name: 'contacts_select_member',
            permissive: true,
            roles: ['authenticated'],
            cmd: 'SELECT',
            using: ORG_MEMBERSHIP_PREDICATE,
            withCheck: null
          },
          {
            name: 'contacts_insert_member',
            permissive: true,
            roles: ['authenticated'],
            cmd: 'INSERT',
            using: null,
            withCheck: ORG_MEMBERSHIP_PREDICATE
          },
          {
            name: 'contacts_update_owner',
            permissive: true,
            roles: ['authenticated'],
            cmd: 'UPDATE',
            using: ORG_MEMBER_OWNER_PREDICATE,
            withCheck: ORG_MEMBER_OWNER_PREDICATE
          },
          {
            name: 'contacts_delete_owner',
            permissive: true,
            roles: ['authenticated'],
            cmd: 'DELETE',
            using: ORG_MEMBER_OWNER_PREDICATE,
            withCheck: null
          }
        ]
      }
    ],
    roleGraph
  };
}

function sink() {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      text += String(chunk);
      done();
    }
  });
  return { stream, text: () => text };
}

async function runCli(argv: string[], cwd: string): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  const stdout = sink();
  const stderr = sink();
  const stdin = new PassThrough();
  const cli = createConstructiveCli();
  const code = await cli.run(argv, {
    cwd,
    env: { ...process.env, CONSTRUCTIVE_STASH_DIR: path.join(cwd, '.stash') },
    stdin,
    stdout: stdout.stream,
    stderr: stderr.stream
  });
  return { code, stdout: stdout.text(), stderr: stderr.text() };
}

describe('verify-authz static analysis', () => {
  it('passes a safe org-scoped blueprint with AuthzEntityMembership and AuthzMemberOwner', () => {
    const result = analyzeBlueprintAuthz(makeSafeOrgBlueprint(), {
      requireOrgScoped: true
    });

    expect(result.ok).toBe(true);
    expect(result.tableCount).toBe(1);
    expect(result.allMonotonic).toBe(true);
    expect(result.allOrgScoped).toBe(true);
    expect(result.findings).toHaveLength(0);
    expect(result.policies.length).toBeGreaterThanOrEqual(4);
  });

  it('detects CROSS_TENANT_OR_LEAK when permissive OR mixes membership and bare direct ownership', () => {
    const leaky = {
      name: 'leaky-org',
      definition: {
        tables: [
          {
            table_name: 'documents',
            policies: [
              {
                $type: 'AuthzEntityMembership',
                privileges: ['select'],
                data: { membership_type: 'org' }
              },
              {
                $type: 'AuthzDirectOwner',
                privileges: ['select'],
                data: { owned_by_field: 'owner_id' }
              }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(leaky);
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === 'CROSS_TENANT_OR_LEAK')).toBe(true);
    const finding = result.findings.find((f) => f.code === 'CROSS_TENANT_OR_LEAK');
    expect(finding?.hint).toContain('AuthzMemberOwner');
  });

  it('detects ALLOW_ALL_WRITE on write privileges while allowing AuthzAllowAll on SELECT', () => {
    const publicReadUnsafeWrite = {
      name: 'public-blog',
      definition: {
        tables: [
          {
            table_name: 'posts',
            policies: [
              { $type: 'AuthzAllowAll', privileges: ['select'] },
              { $type: 'AuthzAllowAll', privileges: ['insert', 'delete'] }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(publicReadUnsafeWrite);
    expect(result.ok).toBe(false);
    const writeFindings = result.findings.filter((f) => f.code === 'ALLOW_ALL_WRITE');
    expect(writeFindings).toHaveLength(2);
    expect(writeFindings.map((f) => f.privilege).sort()).toEqual(['delete', 'insert']);
  });

  it('detects NON_MONOTONIC_POLICY when NOT is used in a policy expression', () => {
    const nonMonotonic = {
      name: 'negated-policy',
      definition: {
        tables: [
          {
            table_name: 'secrets',
            policies: [
              {
                privileges: ['select'],
                NOT: { $type: 'AuthzDirectOwner' }
              }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(nonMonotonic);
    expect(result.allMonotonic).toBe(false);
    expect(result.findings.some((f) => f.code === 'NON_MONOTONIC_POLICY' && f.severity === 'warning')).toBe(true);
  });

  it('detects NO_POLICIES_ON_USER_TABLE for user tables without policies', () => {
    const unprotected = {
      name: 'unprotected',
      definition: {
        tables: [{ table_name: 'invoices', fields: [{ name: 'amount', type: 'int' }] }]
      }
    };

    const result = analyzeBlueprintAuthz(unprotected);
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === 'NO_POLICIES_ON_USER_TABLE')).toBe(true);
  });

  it('detects UNREGISTERED_AUTHZ_NODE for unknown Authz node types', () => {
    const unknown = {
      name: 'unknown-node',
      definition: {
        tables: [
          {
            table_name: 'widgets',
            policies: [{ $type: 'AuthzMadeUpRule', privileges: ['select'] }]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(unknown);
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === 'UNREGISTERED_AUTHZ_NODE')).toBe(true);
  });

  it('enforces NOT_ORG_SCOPED when requireOrgScoped is true', () => {
    const personal = {
      name: 'personal-notes',
      definition: {
        tables: [
          {
            table_name: 'notes',
            policies: [{ $type: 'AuthzDirectOwner', privileges: ['select', 'insert'] }]
          }
        ]
      }
    };

    const relaxed = analyzeBlueprintAuthz(personal, { requireOrgScoped: false });
    expect(relaxed.ok).toBe(true);
    expect(relaxed.allOrgScoped).toBe(false);

    const strict = analyzeBlueprintAuthz(personal, { requireOrgScoped: true });
    expect(strict.ok).toBe(false);
    expect(strict.findings.some((f) => f.code === 'NOT_ORG_SCOPED')).toBe(true);
  });

  it('evaluates explicit with_check separately from using on UPDATE policies', () => {
    const bp = {
      name: 'update-with-check',
      definition: {
        tables: [
          {
            table_name: 'tasks',
            policies: [
              {
                $type: 'AuthzEntityMembership',
                privileges: ['update'],
                data: { membership_type: 2, entity_field: 'organization_id' },
                with_check: {
                  $type: 'AuthzDirectOwner',
                  data: { owned_by_field: 'owner_id' }
                }
              }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(bp, { requireOrgScoped: true });
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === 'NOT_ORG_SCOPED' && f.phase === 'with_check')).toBe(true);
  });

  it('gives custom entity_type precedence over membership_type and does not default unspecified membership to org', () => {
    const bp = {
      name: 'custom-team',
      definition: {
        tables: [
          {
            table_name: 'team_docs',
            policies: [
              {
                $type: 'AuthzEntityMembership',
                privileges: ['select'],
                data: { entity_type: 'team', membership_type: 2 }
              },
              {
                $type: 'AuthzEntityMembership',
                privileges: ['insert'],
                data: {}
              }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(bp, { requireOrgScoped: true });
    expect(result.ok).toBe(false);
    const notOrg = result.findings.filter((f) => f.code === 'NOT_ORG_SCOPED');
    expect(notOrg.map((f) => f.privilege).sort()).toEqual(['insert', 'select']);
  });

  it('preserves schema_name on tables so live verification targets the exact schema', () => {
    const bp = {
      name: 'multi-schema',
      definition: {
        tables: [
          {
            schema_name: 'billing_public',
            table_name: 'invoices',
            policies: [
              {
                $type: 'AuthzEntityMembership',
                privileges: ['select'],
                data: { membership_type: 2 }
              }
            ]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(bp, { requireOrgScoped: true });
    expect(result.ok).toBe(true);
    expect(result.policies[0].table).toBe('billing_public.invoices');
  });

  it('rejects malformed blueprints missing tables or with non-array tables', () => {
    const empty = analyzeBlueprintAuthz({ name: 'empty', definition: {} });
    expect(empty.ok).toBe(false);
    expect(empty.findings.some((f) => f.code === 'INVALID_BLUEPRINT_STRUCTURE')).toBe(true);

    const badType = analyzeBlueprintAuthz({ name: 'bad', definition: { tables: 'not-an-array' } });
    expect(badType.ok).toBe(false);
    expect(badType.findings.some((f) => f.code === 'INVALID_BLUEPRINT_STRUCTURE')).toBe(true);
  });

  it('defaults omitted policy role and privileges to authenticated and all four CRUD operations', () => {
    const bp = {
      name: 'defaults-check',
      definition: {
        tables: [
          {
            table_name: 'items',
            grants: [{ roles: ['anonymous'], privileges: [['select', '*']] }],
            policies: [{ $type: 'AuthzAllowAll' }]
          }
        ]
      }
    };

    const result = analyzeBlueprintAuthz(bp);
    expect(result.ok).toBe(false);
    expect(result.policies.every((p) => p.role === 'authenticated')).toBe(true);
    expect(result.findings.filter((f) => f.code === 'ALLOW_ALL_WRITE').length).toBeGreaterThanOrEqual(3);
  });
});

describe('verify-authz certificate and live Safegres cross-check', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('verifies blueprint + matching certificate + matching live catalog', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const cert = makeValidCertificate(blueprint);
    fs.writeFileSync(path.join(tmpDir, 'blueprint.json'), JSON.stringify(blueprint, null, 2));
    fs.writeFileSync(
      path.join(tmpDir, 'verification-certificate.json'),
      JSON.stringify(cert, null, 2)
    );

    const mockIntrospect: LiveCatalogIntrospector = async () => makeMatchingCatalog();

    const report = await runVerifyAuthz(
      { blueprint: tmpDir, live: true, require_org_scoped: true },
      tmpDir,
      mockIntrospect
    );

    expect(report.ok).toBe(true);
    expect(report.findings).toHaveLength(0);
    expect(report.trustBoundaries.map((b) => b.status)).toEqual(['passed', 'passed', 'passed']);

    const formatted = formatVerifyAuthzReport(report);
    expect(formatted).toContain('Authz Verification Report: PASS');
    expect(formatted).toContain('Static Policy Analysis');
    expect(formatted).toContain('Proof Certificate');
    expect(formatted).toContain('Live Catalog Cross-Check');
  });

  it('flags tampered certificate SHA-256 and digest mismatch against blueprint', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const cert = makeValidCertificate(blueprint);
    const tampered = {
      ...cert,
      definitionSha256: '0'.repeat(64)
    };
    fs.writeFileSync(path.join(tmpDir, 'blueprint.json'), JSON.stringify(blueprint, null, 2));
    fs.writeFileSync(
      path.join(tmpDir, 'verification-certificate.json'),
      JSON.stringify(tampered, null, 2)
    );

    const report = await runVerifyAuthz({ blueprint: tmpDir }, tmpDir);
    expect(report.ok).toBe(false);
    expect(report.certificate?.valid).toBe(false);
    expect(report.certificate?.matchesBlueprint).toBe(false);
    expect(report.findings.some((f) => f.code === 'CERT1')).toBe(true);
    expect(report.findings.some((f) => f.code === 'CERT_DIGEST_MISMATCH')).toBe(true);
  });

  it('detects live catalog drift (CERT2 disabled RLS and CERT4 uncertified grant) via Safegres', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const bpPath = path.join(tmpDir, 'blueprint.json');
    fs.writeFileSync(bpPath, JSON.stringify(blueprint, null, 2));

    const rlsDisabledCatalog = makeMatchingCatalog();
    rlsDisabledCatalog.tables[0].rlsEnabled = false;
    const rlsReport = await runVerifyAuthz(
      { blueprint: bpPath, live: true },
      tmpDir,
      async () => rlsDisabledCatalog
    );
    expect(rlsReport.ok).toBe(false);
    expect(rlsReport.live?.ok).toBe(false);
    expect(rlsReport.findings.some((f) => f.code === 'CERT2')).toBe(true);

    const extraGrantCatalog = makeMatchingCatalog();
    extraGrantCatalog.tables[0].grants.push({
      role: 'anonymous',
      privilege: 'DELETE',
      grantable: false,
      bypassRls: false
    });
    const grantReport = await runVerifyAuthz(
      { blueprint: bpPath, live: true },
      tmpDir,
      async () => extraGrantCatalog
    );
    expect(grantReport.ok).toBe(false);
    expect(grantReport.live?.ok).toBe(false);
    expect(grantReport.findings.some((f) => f.code === 'CERT4')).toBe(true);
  });

  it('rejects trivially permissive USING (true) (CERT5) and per-row column-argument functions (CERT6) via Safegres AST checks', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const bpPath = path.join(tmpDir, 'blueprint.json');
    fs.writeFileSync(bpPath, JSON.stringify(blueprint, null, 2));

    const trivialCatalog = makeMatchingCatalog();
    trivialCatalog.tables[0].policies[0].using = 'true';
    const trivialReport = await runVerifyAuthz(
      { blueprint: bpPath, live: true },
      tmpDir,
      async () => trivialCatalog
    );
    expect(trivialReport.ok).toBe(false);
    expect(trivialReport.live?.ok).toBe(false);
    expect(trivialReport.findings.some((f) => f.code === 'CERT5')).toBe(true);

    const perRowFnCatalog = makeMatchingCatalog();
    perRowFnCatalog.tables[0].policies[0].using = 'is_org_member(organization_id)';
    const perRowFnReport = await runVerifyAuthz(
      { blueprint: bpPath, live: true },
      tmpDir,
      async () => perRowFnCatalog
    );
    expect(perRowFnReport.ok).toBe(false);
    expect(perRowFnReport.live?.ok).toBe(false);
    expect(perRowFnReport.findings.some((f) => f.code === 'CERT6')).toBe(true);
  });
});

describe('verify-authz CLI command', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns exit 0 and text report for a valid blueprint and sibling certificate', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const cert = makeValidCertificate(blueprint);
    fs.writeFileSync(path.join(tmpDir, 'blueprint.json'), JSON.stringify(blueprint, null, 2));
    fs.writeFileSync(
      path.join(tmpDir, 'verification-certificate.json'),
      JSON.stringify(cert, null, 2)
    );

    const res = await runCli(['verify-authz', tmpDir], tmpDir);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Authz Verification Report: PASS');
    expect(res.stdout).toContain('contacts');
  });

  it('returns structured JSON envelope with --json', async () => {
    const blueprint = makeSafeOrgBlueprint();
    const bpPath = path.join(tmpDir, 'blueprint.json');
    fs.writeFileSync(bpPath, JSON.stringify(blueprint, null, 2));

    const res = await runCli(['verify-authz', bpPath, '--json'], tmpDir);
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.data.ok).toBe(true);
    expect(parsed.data.blueprint.name).toBe('org-crm');
    expect(parsed.data.trustBoundaries).toHaveLength(3);
  });

  it('exits non-zero with authz-verification-failed when blueprint has blocking findings', async () => {
    const leaky = {
      name: 'leaky',
      definition: {
        tables: [
          {
            table_name: 'orders',
            policies: [
              { $type: 'AuthzAllowAll', privileges: ['delete'] }
            ]
          }
        ]
      }
    };
    const bpPath = path.join(tmpDir, 'leaky.json');
    fs.writeFileSync(bpPath, JSON.stringify(leaky, null, 2));

    const res = await runCli(['verify-authz', bpPath, '--json'], tmpDir);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe('authz-verification-failed');
    expect(parsed.error.details.findings.some((f: { code: string }) => f.code === 'ALLOW_ALL_WRITE')).toBe(true);
  });

  it('returns not-found when the blueprint file does not exist', async () => {
    const res = await runCli(['verify-authz', path.join(tmpDir, 'missing.json'), '--json'], tmpDir);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe('not-found');
  });
});
