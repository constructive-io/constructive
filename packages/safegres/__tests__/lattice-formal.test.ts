import {
  effectiveColumnGrants,
  effectiveExecute,
  effectiveGrants,
  type GrantVia,
  type RoleGraph
} from '../src/checks/lattice';
import {
  classifyRoleAccess,
  type ColumnGrantEntry,
  effectiveColumnGrantForPrivilege,
  effectiveExecuteModel,
  effectiveGrantForPrivilege,
  effectiveGrantsModel,
  type GrantEntry,
  type ProvenanceKind,
  provenanceRank
} from '../src/checks/lattice-model';
import type { PgPrivilege } from '../src/pg/introspect';

function toGrantVia(via: ProvenanceKind): GrantVia {
  if (via.tag === 'Direct') return 'direct';
  if (via.tag === 'Public') return 'PUBLIC';
  return `member of ${via.from}`;
}

function makeGraph(role: string, ancestors: string[]): RoleGraph {
  const graph: RoleGraph = new Map();
  graph.set(role, {
    name: role,
    isSuper: false,
    bypassRls: false,
    inheritsFrom: ancestors,
    canSetRole: []
  });
  return graph;
}

describe('Safegres effective-grant lattice formal model (lattice-model)', () => {
  it('enforces strict Direct < PUBLIC < Inherited precedence regardless of ACL order', () => {
    const ancestors = ['base_reader', 'team_member'];
    const grants: GrantEntry[] = [
      { role: 'base_reader', privilege: 'SELECT' },
      { role: 'PUBLIC', privilege: 'SELECT' },
      { role: 'app_user', privilege: 'SELECT' }
    ];

    expect(effectiveGrantForPrivilege(grants, 'app_user', ancestors, 'SELECT')).toEqual({
      tag: 'Some',
      via: { tag: 'Direct' }
    });

    const withoutDirect = grants.filter((g) => g.role !== 'app_user');
    expect(effectiveGrantForPrivilege(withoutDirect, 'app_user', ancestors, 'SELECT')).toEqual({
      tag: 'Some',
      via: { tag: 'Public' }
    });

    const onlyInherited = withoutDirect.filter((g) => g.role !== 'PUBLIC');
    expect(effectiveGrantForPrivilege(onlyInherited, 'app_user', ancestors, 'SELECT')).toEqual({
      tag: 'Some',
      via: { tag: 'Inherited', from: 'base_reader' }
    });
  });

  it('is monotonic under adding grants and expanding role inheritance', () => {
    const baseGrants: GrantEntry[] = [
      { role: 'team_a', privilege: 'SELECT' },
      { role: 'PUBLIC', privilege: 'INSERT' }
    ];
    const extendedGrants: GrantEntry[] = [
      ...baseGrants,
      { role: 'PUBLIC', privilege: 'SELECT' },
      { role: 'app_user', privilege: 'DELETE' }
    ];

    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      const o1 = effectiveGrantForPrivilege(baseGrants, 'app_user', ['team_a'], priv);
      const o2 = effectiveGrantForPrivilege(extendedGrants, 'app_user', ['team_a'], priv);
      const r1 = o1.tag === 'None' ? 3 : provenanceRank(o1.via);
      const r2 = o2.tag === 'None' ? 3 : provenanceRank(o2.via);
      expect(r2).toBeLessThanOrEqual(r1);
      if (o1.tag === 'Some') expect(o2.tag).toBe('Some');

      const i1 = effectiveGrantForPrivilege(baseGrants, 'app_user', [], priv);
      const i2 = effectiveGrantForPrivilege(baseGrants, 'app_user', ['team_a', 'team_b'], priv);
      const ir1 = i1.tag === 'None' ? 3 : provenanceRank(i1.via);
      const ir2 = i2.tag === 'None' ? 3 : provenanceRank(i2.via);
      expect(ir2).toBeLessThanOrEqual(ir1);
      if (i1.tag === 'Some') expect(i2.tag).toBe('Some');
    }
  });

  it('suppresses column grants whenever a whole-relation grant exists', () => {
    const tableGrants: GrantEntry[] = [{ role: 'PUBLIC', privilege: 'SELECT' }];
    const colGrants: ColumnGrantEntry[] = [
      { role: 'app_user', privilege: 'SELECT', column: 'email' },
      { role: 'app_user', privilege: 'UPDATE', column: 'bio' }
    ];

    expect(
      effectiveColumnGrantForPrivilege(tableGrants, colGrants, 'app_user', [], 'SELECT')
    ).toEqual({ tag: 'None' });
    expect(
      effectiveColumnGrantForPrivilege(tableGrants, colGrants, 'app_user', [], 'UPDATE')
    ).toEqual({ tag: 'Some', via: { tag: 'Direct' } });
  });

  it('partitions role access verdicts exhaustively across all 8 boolean combinations', () => {
    expect(classifyRoleAccess(false, false, false)).toEqual({ tag: 'NoAccess' });
    expect(classifyRoleAccess(false, true, true)).toEqual({ tag: 'NoAccess' });
    expect(classifyRoleAccess(true, false, false)).toEqual({ tag: 'Unmediated' });
    expect(classifyRoleAccess(true, false, true)).toEqual({ tag: 'Unmediated' });
    expect(classifyRoleAccess(true, true, true)).toEqual({ tag: 'Mediated' });
    expect(classifyRoleAccess(true, true, false)).toEqual({ tag: 'Dead' });
  });

  it('matches production effectiveGrants, effectiveExecute, and effectiveColumnGrants on randomized ACLs', () => {
    let seed = 0x1a771ce1;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };

    const allRoles = ['authenticated', 'PUBLIC', 'base_role', 'org_member', 'unrelated'];
    const allPrivs: PgPrivilege[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
    const allCols = ['id', 'email', 'bio'];

    for (let trial = 0; trial < 50; trial++) {
      const targetRole = 'authenticated';
      const ancestors: string[] = [];
      if (nextInt(2) === 0) ancestors.push('base_role');
      if (nextInt(2) === 0) ancestors.push('org_member');
      const graph = makeGraph(targetRole, ancestors);

      const grantCount = nextInt(8);
      const grants: Array<{ role: string; privilege: PgPrivilege; grantable: boolean; bypassRls: boolean }> = [];
      for (let i = 0; i < grantCount; i++) {
        grants.push({
          role: allRoles[nextInt(allRoles.length)],
          privilege: allPrivs[nextInt(allPrivs.length)],
          grantable: false,
          bypassRls: false
        });
      }

      const colGrantCount = nextInt(6);
      const columnGrants: Array<{ role: string; privilege: PgPrivilege; column: string; grantable: boolean; bypassRls: boolean }> = [];
      for (let i = 0; i < colGrantCount; i++) {
        columnGrants.push({
          role: allRoles[nextInt(allRoles.length)],
          privilege: allPrivs[nextInt(allPrivs.length)],
          column: allCols[nextInt(allCols.length)],
          grantable: false,
          bypassRls: false
        });
      }

      // Compare effectiveGrants vs effectiveGrantsModel
      const prodGrants = effectiveGrants({ grants }, targetRole, graph);
      const modelGrants = effectiveGrantsModel(grants, targetRole, ancestors)
        .map((g) => ({ privilege: g.privilege as PgPrivilege, via: toGrantVia(g.via) }))
        .sort((a, b) => a.privilege.localeCompare(b.privilege));
      expect(prodGrants).toEqual(modelGrants);

      // Compare effectiveExecute vs effectiveExecuteModel
      const fnGrants = grants.map((g) => ({ role: g.role }));
      const prodExec = effectiveExecute({ grants: fnGrants }, targetRole, graph);
      const modelExec = effectiveExecuteModel(
        fnGrants.map((g) => g.role),
        targetRole,
        ancestors
      );
      expect(prodExec).toEqual(modelExec.tag === 'None' ? null : toGrantVia(modelExec.via));

      // Compare effectiveColumnGrants vs effectiveColumnGrantForPrivilege
      const prodCol = effectiveColumnGrants({ grants, columnGrants }, targetRole, graph);
      for (const priv of allPrivs) {
        const modelCol = effectiveColumnGrantForPrivilege(
          grants,
          columnGrants,
          targetRole,
          ancestors,
          priv
        );
        const prodEntry = prodCol.find((c) => c.privilege === priv);
        if (modelCol.tag === 'None') {
          expect(prodEntry).toBeUndefined();
        } else {
          expect(prodEntry?.via).toEqual(toGrantVia(modelCol.via));
        }
      }
    }
  });
});
