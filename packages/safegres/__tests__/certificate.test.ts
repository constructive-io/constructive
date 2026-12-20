import {
  BLUEPRINT_CERTIFICATE_SCHEMA_VERSION,
  type BlueprintVerificationCertificate,
  type BlueprintVerificationCertificatePayload,
  checkBlueprintCertificate,
  computeCertificateSha256,
  verifyCertificateIntegrity
} from '../src/checks/certificate';
import type { RoleGraph } from '../src/checks/lattice';
import type { TableSnapshot } from '../src/pg/introspect';

/**
 * Representative inline PostgreSQL RLS predicate using a hoisted scalar
 * sub-select and direct column comparison (no per-row column-argument function).
 */
const ORG_MEMBERSHIP_USING =
  'tenant_id IN (SELECT m.tenant_id FROM app_public.memberships AS m WHERE m.user_id = (SELECT current_user_id()))';

function makeCertificate(
  overrides: Partial<BlueprintVerificationCertificatePayload> = {}
): BlueprintVerificationCertificate {
  const payload: BlueprintVerificationCertificatePayload = {
    schemaVersion: BLUEPRINT_CERTIFICATE_SCHEMA_VERSION,
    blueprint: 'sample_app',
    definitionSha256: 'a'.repeat(64),
    verified: true,
    proofBasis: {
      prover: 'formal-verifier',
      semanticsPackage: 'policy-verifier',
      theorems: ['OrgScopedIsolation', 'GrantRevocationMonotonic']
    },
    options: {
      requireOrgScoped: true,
      orgMembershipType: 2
    },
    summary: {
      tableCount: 1,
      moduleTableCount: 0,
      effectivePolicyCount: 1,
      allMonotonic: true,
      allOrgScoped: true,
      errorCount: 0,
      warningCount: 0
    },
    policies: [
      {
        table: 'projects',
        role: 'authenticated',
        privilege: 'select',
        phase: 'using',
        monotonic: true,
        orgScoped: true,
        allowUnconditional: false
      }
    ],
    findings: [],
    ...overrides
  };

  return {
    ...payload,
    certificateSha256: computeCertificateSha256(payload)
  };
}

function makeTable(overrides: Partial<TableSnapshot> = {}): TableSnapshot {
  return {
    oid: 1,
    schema: 'app_public',
    name: 'projects',
    owner: 'postgres',
    rlsEnabled: true,
    rlsForced: false,
    isPartitioned: false,
    grants: [
      { role: 'authenticated', privilege: 'SELECT', grantable: false, bypassRls: false }
    ],
    columnGrants: [],
    policies: [
      {
        name: 'projects_select',
        cmd: 'SELECT',
        permissive: true,
        roles: ['authenticated'],
        using: ORG_MEMBERSHIP_USING,
        withCheck: null
      }
    ],
    ...overrides
  };
}

function makeGraph(): RoleGraph {
  const graph: RoleGraph = new Map();
  graph.set('authenticated', {
    name: 'authenticated',
    isSuper: false,
    bypassRls: false,
    inheritsFrom: [],
    canSetRole: []
  });
  graph.set('anonymous', {
    name: 'anonymous',
    isSuper: false,
    bypassRls: false,
    inheritsFrom: [],
    canSetRole: []
  });
  return graph;
}

describe('Safegres blueprint proof certificate cross-checking', () => {
  it('passes cleanly when catalog RLS, grants, and compiled inline policies match the verified certificate', async () => {
    const cert = makeCertificate();
    expect(verifyCertificateIntegrity(cert)).toEqual({ valid: true, errors: [] });

    const findings = await checkBlueprintCertificate([makeTable()], makeGraph(), cert, {
      schema: 'app_public'
    });
    expect(findings).toEqual([]);
  });

  it('flags CERT1 when certificateSha256 is tampered or certificate is unverified', async () => {
    const cert = makeCertificate();
    const tampered: BlueprintVerificationCertificate = {
      ...cert,
      certificateSha256: '0'.repeat(64)
    };
    const tamperedFindings = await checkBlueprintCertificate([makeTable()], makeGraph(), tampered);
    expect(tamperedFindings).toHaveLength(1);
    expect(tamperedFindings[0].code).toBe('CERT1');
    expect(tamperedFindings[0].severity).toBe('critical');

    const unverified = makeCertificate({
      verified: false,
      summary: {
        tableCount: 1,
        moduleTableCount: 0,
        effectivePolicyCount: 1,
        allMonotonic: false,
        allOrgScoped: false,
        errorCount: 1,
        warningCount: 0
      }
    });
    const unverifiedFindings = await checkBlueprintCertificate([makeTable()], makeGraph(), unverified);
    expect(unverifiedFindings.some((f) => f.code === 'CERT1')).toBe(true);

    const malformedPayload = {
      ...makeCertificate(),
      policies: undefined as unknown as BlueprintVerificationCertificate['policies']
    };
    const { certificateSha256: _ignored, ...rawPayload } = malformedPayload;
    const malformed: BlueprintVerificationCertificate = {
      ...rawPayload,
      certificateSha256: computeCertificateSha256(rawPayload)
    };
    const malformedFindings = await checkBlueprintCertificate([makeTable()], makeGraph(), malformed);
    expect(malformedFindings.some((f) => f.code === 'CERT1')).toBe(true);
  });

  it('flags CERT2 when a certified table has RLS disabled or is missing', async () => {
    const cert = makeCertificate();
    const noRls = await checkBlueprintCertificate(
      [makeTable({ rlsEnabled: false })],
      makeGraph(),
      cert
    );
    expect(noRls.map((f) => f.code)).toEqual(['CERT2']);

    const missing = await checkBlueprintCertificate([], makeGraph(), cert);
    expect(missing.map((f) => f.code)).toEqual(['CERT2']);

    const wrongSchema = await checkBlueprintCertificate(
      [makeTable({ schema: 'other_schema' })],
      makeGraph(),
      cert,
      { schema: 'app_public' }
    );
    expect(wrongSchema.map((f) => f.code)).toEqual(['CERT2']);
  });

  it('flags CERT3 when a certified policy clause is missing from pg_policy', async () => {
    const cert = makeCertificate();
    const findings = await checkBlueprintCertificate(
      [makeTable({ policies: [] })],
      makeGraph(),
      cert
    );
    expect(findings.map((f) => f.code)).toEqual(['CERT3']);
    expect(findings[0].role).toBe('authenticated');
    expect(findings[0].privilege).toBe('SELECT');
  });

  it('flags CERT4 when an uncertified role holds an effective grant (including via PUBLIC)', async () => {
    const cert = makeCertificate();
    const tableWithPublicGrant = makeTable({
      grants: [
        { role: 'authenticated', privilege: 'SELECT', grantable: false, bypassRls: false },
        { role: 'PUBLIC', privilege: 'SELECT', grantable: false, bypassRls: false }
      ]
    });
    const findings = await checkBlueprintCertificate(
      [tableWithPublicGrant],
      makeGraph(),
      cert
    );
    expect(findings.map((f) => f.code)).toEqual(['CERT4']);
    expect(findings[0].role).toBe('anonymous');
    expect(findings[0].privilege).toBe('SELECT');
    expect(findings[0].message).toContain('via PUBLIC');

    const tableWithColGrant = makeTable({
      columnGrants: [
        { role: 'anonymous', privilege: 'SELECT', column: 'email', grantable: false, bypassRls: false }
      ]
    });
    const colFindings = await checkBlueprintCertificate([tableWithColGrant], makeGraph(), cert);
    expect(colFindings.map((f) => f.code)).toEqual(['CERT4']);
    expect(colFindings[0].role).toBe('anonymous');
    expect(colFindings[0].message).toContain('columns (email)');
  });

  it('flags CERT5 when pg_policy is trivially permissive (USING true) without allowUnconditional', async () => {
    const cert = makeCertificate();
    const trivialTable = makeTable({
      policies: [
        {
          name: 'projects_select',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: 'true',
          withCheck: null
        }
      ]
    });
    const findings = await checkBlueprintCertificate([trivialTable], makeGraph(), cert);
    expect(findings.map((f) => f.code)).toEqual(['CERT5']);
    expect(findings[0].severity).toBe('critical');

    const allowAllCert = makeCertificate({
      policies: [
        {
          table: 'projects',
          role: 'authenticated',
          privilege: 'select',
          phase: 'using',
          monotonic: true,
          orgScoped: false,
          allowUnconditional: true
        }
      ]
    });
    const allowedFindings = await checkBlueprintCertificate([trivialTable], makeGraph(), allowAllCert);
    expect(allowedFindings).toEqual([]);
  });

  it('flags CERT6 when pg_policy passes a table column into a per-row function call', async () => {
    const cert = makeCertificate();
    const perRowFnTable = makeTable({
      policies: [
        {
          name: 'projects_select_member',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: 'is_org_member(entity_id)',
          withCheck: null
        }
      ]
    });
    const findings = await checkBlueprintCertificate([perRowFnTable], makeGraph(), cert);
    expect(findings.map((f) => f.code)).toEqual(['CERT6']);
    expect(findings[0].severity).toBe('high');
    expect(findings[0].message).toContain('entity_id');
    expect(findings[0].message).toContain('is_org_member()');

    // Also catches per-row function calls on the LHS of IN (SELECT ... FROM ...)
    const lhsSubqueryFnTable = makeTable({
      policies: [
        {
          name: 'projects_select_lhs_fn',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: 'lower(tenant_id) IN (SELECT m.tenant_id FROM app_public.memberships AS m)',
          withCheck: null
        }
      ]
    });
    const lhsFindings = await checkBlueprintCertificate([lhsSubqueryFnTable], makeGraph(), cert);
    expect(lhsFindings.map((f) => f.code)).toEqual(['CERT6']);
    expect(lhsFindings[0].message).toContain('tenant_id');
    expect(lhsFindings[0].message).toContain('lower()');
  });

  it('allows permissive USING (true) when narrowed by a non-trivial restrictive policy, and emits CERT3 on parse errors', async () => {
    const cert = makeCertificate();
    const restrictedTable = makeTable({
      policies: [
        {
          name: 'projects_allow_all_base',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: 'true',
          withCheck: null
        },
        {
          name: 'projects_restrict_tenant',
          cmd: 'SELECT',
          permissive: false,
          roles: ['authenticated'],
          using: ORG_MEMBERSHIP_USING,
          withCheck: null
        }
      ]
    });
    const restrictedFindings = await checkBlueprintCertificate([restrictedTable], makeGraph(), cert);
    expect(restrictedFindings).toEqual([]);

    // A session-only restrictive guard (no own-table column) must NOT suppress CERT5
    const sessionOnlyGuardTable = makeTable({
      policies: [
        {
          name: 'projects_allow_all_base',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: 'true',
          withCheck: null
        },
        {
          name: 'projects_session_guard',
          cmd: 'SELECT',
          permissive: false,
          roles: ['authenticated'],
          using: "current_setting('app.read_only', true) <> 'true'",
          withCheck: null
        }
      ]
    });
    const sessionGuardFindings = await checkBlueprintCertificate([sessionOnlyGuardTable], makeGraph(), cert);
    expect(sessionGuardFindings.map((f) => f.code)).toEqual(['CERT5']);

    // UPDATE restrictive policy without WITH CHECK inherits USING for new rows
    const updateCert = makeCertificate({
      policies: [
        {
          table: 'projects',
          role: 'authenticated',
          privilege: 'update',
          phase: 'with_check',
          monotonic: true,
          orgScoped: true,
          allowUnconditional: false
        }
      ]
    });
    const inheritedWriteTable = makeTable({
      grants: [
        { role: 'authenticated', privilege: 'UPDATE', grantable: false, bypassRls: false }
      ],
      policies: [
        {
          name: 'projects_update_base',
          cmd: 'UPDATE',
          permissive: true,
          roles: ['authenticated'],
          using: ORG_MEMBERSHIP_USING,
          withCheck: 'true'
        },
        {
          name: 'projects_restrict_update',
          cmd: 'UPDATE',
          permissive: false,
          roles: ['authenticated'],
          using: ORG_MEMBERSHIP_USING,
          withCheck: null
        }
      ]
    });
    const inheritedFindings = await checkBlueprintCertificate([inheritedWriteTable], makeGraph(), updateCert);
    expect(inheritedFindings).toEqual([]);

    const unparseableTable = makeTable({
      policies: [
        {
          name: 'projects_broken_sql',
          cmd: 'SELECT',
          permissive: true,
          roles: ['authenticated'],
          using: '(((broken sql',
          withCheck: null
        }
      ]
    });
    const parseFindings = await checkBlueprintCertificate([unparseableTable], makeGraph(), cert);
    expect(parseFindings.map((f) => f.code)).toEqual(['CERT3']);
    expect(parseFindings[0].message).toContain('unparseable');
  });
});
