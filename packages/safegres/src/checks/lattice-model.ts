/**
 * Pure, verification-oriented model of the Safegres effective-grant lattice.
 *
 * Mirrors `effectiveGrants`, `effectiveExecute`, `effectiveColumnGrants`, and
 * the role-access cell classification in `src/checks/lattice.ts` within the
 * LemmaScript-verifiable TypeScript subset so Dafny can mechanically prove:
 *   1. Provenance precedence (Direct < PUBLIC < Inherited)
 *   2. Monotonicity under adding grants
 *   3. Monotonicity under expanding role inheritance
 *   4. Deduplication and exact join equivalence of `effectiveGrantsModel`
 *   5. Column-grant disjointness from whole-relation grants
 *   6. Role access cell partition completeness
 */

export type GrantEntry = {
  role: string;
  privilege: string;
};

export type ColumnGrantEntry = {
  role: string;
  privilege: string;
  column: string;
};

export type ProvenanceKind =
  | { tag: 'Direct' }
  | { tag: 'Public' }
  | { tag: 'Inherited'; from: string };

export type EffectiveGrantModel = {
  privilege: string;
  via: ProvenanceKind;
};

export type ExecuteOutcome =
  | { tag: 'None' }
  | { tag: 'Some'; via: ProvenanceKind };

export type RoleAccessVerdict =
  | { tag: 'NoAccess' }
  | { tag: 'Unmediated' }
  | { tag: 'Mediated' }
  | { tag: 'Dead' };

//@ requires start >= 0 && start <= arr.length
//@ decreases arr.length - start
export function containsRoleFrom(
  arr: string[],
  target: string,
  start: number
): boolean {
  if (start >= arr.length) {
    return false;
  }
  if (arr[start] === target) {
    return true;
  }
  return containsRoleFrom(arr, target, start + 1);
}

export function containsRole(arr: string[], target: string): boolean {
  return containsRoleFrom(arr, target, 0);
}

//@ ensures \result >= 0 && \result <= 2
export function provenanceRank(via: ProvenanceKind): number {
  if (via.tag === 'Direct') {
    return 0;
  }
  if (via.tag === 'Public') {
    return 1;
  }
  return 2;
}

export function bestProvenance(
  existing: ProvenanceKind,
  candidate: ProvenanceKind
): ProvenanceKind {
  if (provenanceRank(candidate) < provenanceRank(existing)) {
    return candidate;
  }
  return existing;
}

export function classifyGrantRole(
  grantRole: string,
  targetRole: string,
  ancestors: string[]
): ExecuteOutcome {
  if (grantRole === targetRole) {
    return { tag: 'Some', via: { tag: 'Direct' } };
  }
  if (grantRole === 'PUBLIC') {
    return { tag: 'Some', via: { tag: 'Public' } };
  }
  if (containsRole(ancestors, grantRole)) {
    return { tag: 'Some', via: { tag: 'Inherited', from: grantRole } };
  }
  return { tag: 'None' };
}

//@ requires idx >= 0 && idx <= grants.length
//@ decreases grants.length - idx
export function effectiveGrantForPrivilegeFrom(
  grants: GrantEntry[],
  role: string,
  ancestors: string[],
  privilege: string,
  idx: number,
  acc: ExecuteOutcome
): ExecuteOutcome {
  if (idx >= grants.length) {
    return acc;
  }
  const g = grants[idx];
  if (g.privilege !== privilege) {
    return effectiveGrantForPrivilegeFrom(grants, role, ancestors, privilege, idx + 1, acc);
  }
  const hit = classifyGrantRole(g.role, role, ancestors);
  if (hit.tag === 'None') {
    return effectiveGrantForPrivilegeFrom(grants, role, ancestors, privilege, idx + 1, acc);
  }
  const nextAcc: ExecuteOutcome =
    acc.tag === 'None'
      ? hit
      : { tag: 'Some', via: bestProvenance(acc.via, hit.via) };
  return effectiveGrantForPrivilegeFrom(grants, role, ancestors, privilege, idx + 1, nextAcc);
}

export function effectiveGrantForPrivilege(
  grants: GrantEntry[],
  role: string,
  ancestors: string[],
  privilege: string
): ExecuteOutcome {
  return effectiveGrantForPrivilegeFrom(grants, role, ancestors, privilege, 0, { tag: 'None' });
}

//@ requires idx >= 0 && idx <= entries.length
//@ decreases entries.length - idx
export function upsertEffectiveGrantFrom(
  entries: EffectiveGrantModel[],
  privilege: string,
  via: ProvenanceKind,
  idx: number
): EffectiveGrantModel[] {
  if (idx >= entries.length) {
    return [{ privilege, via }];
  }
  const head = entries[idx];
  const rest = upsertEffectiveGrantFrom(entries, privilege, via, idx + 1);
  if (head.privilege === privilege) {
    const merged: EffectiveGrantModel = {
      privilege,
      via: bestProvenance(head.via, via)
    };
    return [merged, ...entries.slice(idx + 1)];
  }
  return [head, ...rest];
}

export function upsertEffectiveGrant(
  entries: EffectiveGrantModel[],
  privilege: string,
  via: ProvenanceKind
): EffectiveGrantModel[] {
  return upsertEffectiveGrantFrom(entries, privilege, via, 0);
}

//@ requires idx >= 0 && idx <= grants.length
//@ decreases grants.length - idx
export function effectiveGrantsModelFrom(
  grants: GrantEntry[],
  role: string,
  ancestors: string[],
  idx: number,
  acc: EffectiveGrantModel[]
): EffectiveGrantModel[] {
  if (idx >= grants.length) {
    return acc;
  }
  const g = grants[idx];
  const hit = classifyGrantRole(g.role, role, ancestors);
  const nextAcc =
    hit.tag === 'None'
      ? acc
      : upsertEffectiveGrant(acc, g.privilege, hit.via);
  return effectiveGrantsModelFrom(grants, role, ancestors, idx + 1, nextAcc);
}

export function effectiveGrantsModel(
  grants: GrantEntry[],
  role: string,
  ancestors: string[]
): EffectiveGrantModel[] {
  return effectiveGrantsModelFrom(grants, role, ancestors, 0, []);
}

//@ requires idx >= 0 && idx <= grantRoles.length
//@ decreases grantRoles.length - idx
export function effectiveExecuteModelFrom(
  grantRoles: string[],
  role: string,
  ancestors: string[],
  idx: number,
  acc: ExecuteOutcome
): ExecuteOutcome {
  if (idx >= grantRoles.length) {
    return acc;
  }
  const hit = classifyGrantRole(grantRoles[idx], role, ancestors);
  if (hit.tag === 'None') {
    return effectiveExecuteModelFrom(grantRoles, role, ancestors, idx + 1, acc);
  }
  const nextAcc: ExecuteOutcome =
    acc.tag === 'None'
      ? hit
      : { tag: 'Some', via: bestProvenance(acc.via, hit.via) };
  return effectiveExecuteModelFrom(grantRoles, role, ancestors, idx + 1, nextAcc);
}

export function effectiveExecuteModel(
  grantRoles: string[],
  role: string,
  ancestors: string[]
): ExecuteOutcome {
  return effectiveExecuteModelFrom(grantRoles, role, ancestors, 0, { tag: 'None' });
}

//@ requires idx >= 0 && idx <= colGrants.length
//@ decreases colGrants.length - idx
export function effectiveColumnGrantFoldFrom(
  colGrants: ColumnGrantEntry[],
  role: string,
  ancestors: string[],
  privilege: string,
  idx: number,
  acc: ExecuteOutcome
): ExecuteOutcome {
  if (idx >= colGrants.length) {
    return acc;
  }
  const g = colGrants[idx];
  if (g.privilege !== privilege) {
    return effectiveColumnGrantFoldFrom(colGrants, role, ancestors, privilege, idx + 1, acc);
  }
  const hit = classifyGrantRole(g.role, role, ancestors);
  if (hit.tag === 'None') {
    return effectiveColumnGrantFoldFrom(colGrants, role, ancestors, privilege, idx + 1, acc);
  }
  const nextAcc: ExecuteOutcome =
    acc.tag === 'None'
      ? hit
      : { tag: 'Some', via: bestProvenance(acc.via, hit.via) };
  return effectiveColumnGrantFoldFrom(colGrants, role, ancestors, privilege, idx + 1, nextAcc);
}

export function effectiveColumnGrantForPrivilege(
  tableGrants: GrantEntry[],
  colGrants: ColumnGrantEntry[],
  role: string,
  ancestors: string[],
  privilege: string
): ExecuteOutcome {
  const whole = effectiveGrantForPrivilege(tableGrants, role, ancestors, privilege);
  if (whole.tag === 'Some') {
    return { tag: 'None' };
  }
  return effectiveColumnGrantFoldFrom(colGrants, role, ancestors, privilege, 0, { tag: 'None' });
}

export function classifyRoleAccess(
  hasGrant: boolean,
  rlsEnabled: boolean,
  hasPolicy: boolean
): RoleAccessVerdict {
  if (!hasGrant) {
    return { tag: 'NoAccess' };
  }
  if (!rlsEnabled) {
    return { tag: 'Unmediated' };
  }
  if (hasPolicy) {
    return { tag: 'Mediated' };
  }
  return { tag: 'Dead' };
}
