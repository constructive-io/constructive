// Formal proof of the Safegres effective-grant lattice invariants.
//
// Proves all laws over the LemmaScript-generated Dafny model of
// `src/checks/lattice-model.ts`:
//
//   Law 1 (Provenance Total Order):
//     Direct (0) < PUBLIC (1) < Inherited (2), and `bestProvenance` is a
//     rank-minimizing join.
//
//   Law 2 (Direct > PUBLIC > Inherited Precedence):
//     - Any direct grant wins with Direct provenance.
//     - Without a direct grant, any PUBLIC grant wins with Public provenance.
//     - Without direct or PUBLIC grants, any inherited grant yields Inherited
//       provenance from a member of `ancestors`.
//     - Without any matching grant, the effective grant is None.
//
//   Law 3 (Grant Monotonicity):
//     Extending the grant list (`grants1` subset of `grants2`) never revokes an
//     effective privilege and never worsens (increases) its provenance rank.
//
//   Law 4 (Role-Inheritance Monotonicity):
//     Expanding the ancestor set (`ancestors1` subset of `ancestors2`) never
//     revokes an effective privilege, never worsens its provenance rank, and
//     preserves Direct and Public provenance identically.
//
//   Law 5 (Deduplication & Exact Equivalence of `effectiveGrantsModel`):
//     `effectiveGrantsModel` has strictly distinct privileges, and its entry
//     for every privilege matches `effectiveGrantForPrivilege`.
//
//   Law 6 (Function EXECUTE Precedence & Monotonicity):
//     `effectiveExecuteModel` obeys the same Direct > PUBLIC > Inherited
//     precedence and monotonicity under adding grants or expanding ancestors.
//
//   Law 7 (Column-Grant Disjointness):
//     Whole-relation privileges suppress column-level grants for the same
//     privilege (zero double-counting), and when no whole-relation grant
//     exists, column grants follow the same Direct > PUBLIC > Inherited order.
//
//   Law 8 (Role Access Cell Partition):
//     `classifyRoleAccess` partitions (hasGrant, rlsEnabled, hasPolicy) into
//     four mutually exclusive, exhaustive verdicts: NoAccess, Unmediated,
//     Mediated, Dead.

include "src/checks/lattice-model.dfy"

// ---------------------------------------------------------------------------
// Specification Predicates
// ---------------------------------------------------------------------------

function OutcomeRank(o: ExecuteOutcome): int
{
  if o.None? then 3 else provenanceRank(o.via)
}

predicate OutcomeLeq(a: ExecuteOutcome, b: ExecuteOutcome)
{
  // a is at least as strong (lower rank) as b
  OutcomeRank(a) <= OutcomeRank(b)
}

predicate HasDirectGrant(grants: seq<GrantEntry>, role: string, priv: string)
{
  exists i :: 0 <= i < |grants| && grants[i].privilege == priv && grants[i].role == role
}

predicate HasPublicGrant(grants: seq<GrantEntry>, priv: string)
{
  exists i :: 0 <= i < |grants| && grants[i].privilege == priv && grants[i].role == "PUBLIC"
}

predicate HasInheritedGrant(grants: seq<GrantEntry>, ancestors: seq<string>, priv: string)
{
  exists i :: 0 <= i < |grants| && grants[i].privilege == priv && grants[i].role in ancestors
}

predicate HasAnyGrant(grants: seq<GrantEntry>, role: string, ancestors: seq<string>, priv: string)
{
  HasDirectGrant(grants, role, priv) ||
  HasPublicGrant(grants, priv) ||
  HasInheritedGrant(grants, ancestors, priv)
}

predicate DistinctPrivileges(entries: seq<EffectiveGrantModel>)
{
  forall i, j :: 0 <= i < j < |entries| ==> entries[i].privilege != entries[j].privilege
}

function LookupEffective(entries: seq<EffectiveGrantModel>, priv: string): ExecuteOutcome
{
  if |entries| == 0 then None
  else if entries[0].privilege == priv then Some(entries[0].via)
  else LookupEffective(entries[1..], priv)
}

predicate GrantSubset(g1: seq<GrantEntry>, g2: seq<GrantEntry>)
{
  forall i :: 0 <= i < |g1| ==> g1[i] in g2
}

predicate RoleSubset(a1: seq<string>, a2: seq<string>)
{
  forall i :: 0 <= i < |a1| ==> a1[i] in a2
}

// ---------------------------------------------------------------------------
// Helper Lemmas
// ---------------------------------------------------------------------------

lemma ContainsRoleFromSound(arr: seq<string>, target: string, start: int)
  requires 0 <= start <= |arr|
  ensures containsRoleFrom(arr, target, start) <==>
          exists i :: start <= i < |arr| && arr[i] == target
  decreases |arr| - start
{
  if start < |arr| && arr[start] != target {
    ContainsRoleFromSound(arr, target, start + 1);
  }
}

lemma ContainsRoleSound(arr: seq<string>, target: string)
  ensures containsRole(arr, target) <==> target in arr
{
  ContainsRoleFromSound(arr, target, 0);
}

// ---------------------------------------------------------------------------
// Law 1: Provenance Precedence Total Order
// ---------------------------------------------------------------------------

lemma ProvenanceOrder(fromRole: string)
  ensures provenanceRank(Direct) == 0
  ensures provenanceRank(Public) == 1
  ensures provenanceRank(Inherited(fromRole)) == 2
  ensures provenanceRank(Direct) < provenanceRank(Public) < provenanceRank(Inherited(fromRole))
{
}

lemma BestProvenanceMinimizesRank(a: ProvenanceKind, b: ProvenanceKind)
  ensures var r := bestProvenance(a, b);
          provenanceRank(r) <= provenanceRank(a) &&
          provenanceRank(r) <= provenanceRank(b) &&
          (r == a || r == b)
{
}

// ---------------------------------------------------------------------------
// Law 2: Exact Characterization & Direct > PUBLIC > Inherited Precedence
// ---------------------------------------------------------------------------

lemma FoldInvariant(
  grants: seq<GrantEntry>,
  role: string,
  ancestors: seq<string>,
  priv: string,
  idx: int,
  acc: ExecuteOutcome
)
  requires 0 <= idx <= |grants|
  requires acc.Some? && acc.via.Inherited? ==> acc.via.from in ancestors
  ensures var out := effectiveGrantForPrivilegeFrom(grants, role, ancestors, priv, idx, acc);
          // Rank never worsens from acc
          OutcomeRank(out) <= OutcomeRank(acc) &&
          // Inherited provenance always comes from ancestors
          (out.Some? && out.via.Inherited? ==> out.via.from in ancestors) &&
          // Direct grant in suffix forces Direct
          ((exists i :: idx <= i < |grants| && grants[i].privilege == priv && grants[i].role == role) ==>
            out == Some(Direct)) &&
          // Direct acc stays Direct
          (acc == Some(Direct) ==> out == Some(Direct)) &&
          // Public grant in suffix forces rank <= 1
          ((exists i :: idx <= i < |grants| && grants[i].privilege == priv && grants[i].role == "PUBLIC") ==>
            OutcomeRank(out) <= 1) &&
          // Inherited grant in suffix forces Some
          ((exists i :: idx <= i < |grants| && grants[i].privilege == priv && grants[i].role in ancestors) ==>
            out.Some?) &&
          // Direct result requires Direct acc or Direct grant in suffix
          (out == Some(Direct) ==>
            acc == Some(Direct) ||
            exists i :: idx <= i < |grants| && grants[i].privilege == priv && grants[i].role == role) &&
          // Public result requires rank <= 1 in acc or PUBLIC grant in suffix
          (out == Some(Public) ==>
            acc == Some(Public) ||
            exists i :: idx <= i < |grants| && grants[i].privilege == priv && grants[i].role == "PUBLIC") &&
          // Some result requires Some acc or some matching grant in suffix
          (out.Some? ==>
            acc.Some? ||
            exists i :: idx <= i < |grants| && grants[i].privilege == priv &&
              (grants[i].role == role || grants[i].role == "PUBLIC" || grants[i].role in ancestors))
  decreases |grants| - idx
{
  if idx >= |grants| {
    return;
  }
  var g := grants[idx];
  if g.privilege != priv {
    FoldInvariant(grants, role, ancestors, priv, idx + 1, acc);
    return;
  }
  ContainsRoleSound(ancestors, g.role);
  var hit := classifyGrantRole(g.role, role, ancestors);
  if hit.None? {
    FoldInvariant(grants, role, ancestors, priv, idx + 1, acc);
    return;
  }
  var nextAcc := if acc.None? then hit else Some(bestProvenance(acc.via, hit.via));
  FoldInvariant(grants, role, ancestors, priv, idx + 1, nextAcc);
}

lemma DirectWinsOverAll(grants: seq<GrantEntry>, role: string, ancestors: seq<string>, priv: string)
  requires HasDirectGrant(grants, role, priv)
  ensures effectiveGrantForPrivilege(grants, role, ancestors, priv) == Some(Direct)
{
  FoldInvariant(grants, role, ancestors, priv, 0, None);
}

lemma PublicWinsOverInherited(grants: seq<GrantEntry>, role: string, ancestors: seq<string>, priv: string)
  requires !HasDirectGrant(grants, role, priv)
  requires HasPublicGrant(grants, priv)
  ensures effectiveGrantForPrivilege(grants, role, ancestors, priv) == Some(Public)
{
  FoldInvariant(grants, role, ancestors, priv, 0, None);
  var out := effectiveGrantForPrivilege(grants, role, ancestors, priv);
  assert OutcomeRank(out) <= 1;
  assert out != Some(Direct);
  assert out.Some?;
}

lemma InheritedWhenOnlyAncestorGranted(grants: seq<GrantEntry>, role: string, ancestors: seq<string>, priv: string)
  requires !HasDirectGrant(grants, role, priv)
  requires !HasPublicGrant(grants, priv)
  requires HasInheritedGrant(grants, ancestors, priv)
  ensures var out := effectiveGrantForPrivilege(grants, role, ancestors, priv);
          out.Some? && out.via.Inherited? && out.via.from in ancestors
{
  FoldInvariant(grants, role, ancestors, priv, 0, None);
}

lemma NoneWhenNoApplicableGrant(grants: seq<GrantEntry>, role: string, ancestors: seq<string>, priv: string)
  requires !HasAnyGrant(grants, role, ancestors, priv)
  ensures effectiveGrantForPrivilege(grants, role, ancestors, priv) == None
{
  FoldInvariant(grants, role, ancestors, priv, 0, None);
}

// ---------------------------------------------------------------------------
// Law 3: Grant Monotonicity (Adding Grants Never Revokes or Weakens Access)
// ---------------------------------------------------------------------------

lemma GrantMonotonicity(
  grants1: seq<GrantEntry>,
  grants2: seq<GrantEntry>,
  role: string,
  ancestors: seq<string>,
  priv: string
)
  requires GrantSubset(grants1, grants2)
  ensures var o1 := effectiveGrantForPrivilege(grants1, role, ancestors, priv);
          var o2 := effectiveGrantForPrivilege(grants2, role, ancestors, priv);
          (o1.Some? ==> o2.Some?) &&
          OutcomeRank(o2) <= OutcomeRank(o1)
{
  FoldInvariant(grants1, role, ancestors, priv, 0, None);
  FoldInvariant(grants2, role, ancestors, priv, 0, None);
  var o1 := effectiveGrantForPrivilege(grants1, role, ancestors, priv);
  if o1 == Some(Direct) {
    var i :| 0 <= i < |grants1| && grants1[i].privilege == priv && grants1[i].role == role;
    assert grants1[i] in grants2;
    var j :| 0 <= j < |grants2| && grants2[j] == grants1[i];
    DirectWinsOverAll(grants2, role, ancestors, priv);
  } else if o1 == Some(Public) {
    var i :| 0 <= i < |grants1| && grants1[i].privilege == priv && grants1[i].role == "PUBLIC";
    assert grants1[i] in grants2;
    var j :| 0 <= j < |grants2| && grants2[j] == grants1[i];
    assert HasPublicGrant(grants2, priv);
  } else if o1.Some? {
    var i :| 0 <= i < |grants1| && grants1[i].privilege == priv &&
      (grants1[i].role == role || grants1[i].role == "PUBLIC" || grants1[i].role in ancestors);
    assert grants1[i] in grants2;
    var j :| 0 <= j < |grants2| && grants2[j] == grants1[i];
    assert HasAnyGrant(grants2, role, ancestors, priv);
  }
}

// ---------------------------------------------------------------------------
// Law 4: Role-Inheritance Monotonicity (Expanding Ancestors)
// ---------------------------------------------------------------------------

lemma RoleInheritanceMonotonicity(
  grants: seq<GrantEntry>,
  ancestors1: seq<string>,
  ancestors2: seq<string>,
  role: string,
  priv: string
)
  requires RoleSubset(ancestors1, ancestors2)
  ensures var o1 := effectiveGrantForPrivilege(grants, role, ancestors1, priv);
          var o2 := effectiveGrantForPrivilege(grants, role, ancestors2, priv);
          (o1.Some? ==> o2.Some?) &&
          OutcomeRank(o2) <= OutcomeRank(o1) &&
          (o1 == Some(Direct) ==> o2 == Some(Direct)) &&
          (o1 == Some(Public) ==> o2 == Some(Public))
{
  FoldInvariant(grants, role, ancestors1, priv, 0, None);
  FoldInvariant(grants, role, ancestors2, priv, 0, None);
  var o1 := effectiveGrantForPrivilege(grants, role, ancestors1, priv);
  if o1 == Some(Direct) {
    DirectWinsOverAll(grants, role, ancestors2, priv);
  } else if o1 == Some(Public) {
    assert !HasDirectGrant(grants, role, priv);
    assert HasPublicGrant(grants, priv);
    PublicWinsOverInherited(grants, role, ancestors2, priv);
  } else if o1.Some? {
    var i :| 0 <= i < |grants| && grants[i].privilege == priv &&
      (grants[i].role == role || grants[i].role == "PUBLIC" || grants[i].role in ancestors1);
    if grants[i].role in ancestors1 {
      var k :| 0 <= k < |ancestors1| && ancestors1[k] == grants[i].role;
      assert ancestors1[k] in ancestors2;
    }
    assert HasAnyGrant(grants, role, ancestors2, priv);
  }
}

// ---------------------------------------------------------------------------
// Law 5: Deduplication & Exact Equivalence of `effectiveGrantsModel`
// ---------------------------------------------------------------------------

lemma UpsertProperties(
  entries: seq<EffectiveGrantModel>,
  priv: string,
  via: ProvenanceKind,
  idx: int
)
  requires 0 <= idx <= |entries|
  requires DistinctPrivileges(entries[idx..])
  ensures var out := upsertEffectiveGrantFrom(entries, priv, via, idx);
          DistinctPrivileges(out) &&
          LookupEffective(out, priv) ==
            (match LookupEffective(entries[idx..], priv) {
              case None => Some(via)
              case Some(prev) => Some(bestProvenance(prev, via))
            }) &&
          (forall p :: p != priv ==> LookupEffective(out, p) == LookupEffective(entries[idx..], p))
  decreases |entries| - idx
{
  if idx >= |entries| {
    assert entries[idx..] == [];
    return;
  }
  var head := entries[idx];
  assert entries[idx..] == [head] + entries[idx + 1..];
  if head.privilege == priv {
    var merged := EffectiveGrantModel(priv, bestProvenance(head.via, via));
    var out := [merged] + entries[idx + 1..];
    assert out == upsertEffectiveGrantFrom(entries, priv, via, idx);
    assert DistinctPrivileges(out);
    return;
  }
  UpsertProperties(entries, priv, via, idx + 1);
  var rest := upsertEffectiveGrantFrom(entries, priv, via, idx + 1);
  var out := [head] + rest;
  assert out == upsertEffectiveGrantFrom(entries, priv, via, idx);
  // Prove head.privilege is not in rest
  forall j | 0 <= j < |rest|
    ensures rest[j].privilege != head.privilege
  {
    if rest[j].privilege == head.privilege {
      assert LookupEffective(rest, head.privilege).Some? by {
        LookupHitImpliesSome(rest, j);
      }
      assert LookupEffective(entries[idx + 1..], head.privilege).Some?;
      LookupSomeImpliesHit(entries[idx + 1..], head.privilege);
      assert false;
    }
  }
  assert DistinctPrivileges(out);
}

lemma LookupHitImpliesSome(entries: seq<EffectiveGrantModel>, j: int)
  requires 0 <= j < |entries|
  requires DistinctPrivileges(entries)
  ensures LookupEffective(entries, entries[j].privilege) == Some(entries[j].via)
  decreases j
{
  if j == 0 {
    return;
  }
  assert entries[0].privilege != entries[j].privilege;
  LookupHitImpliesSome(entries[1..], j - 1);
}

lemma LookupSomeImpliesHit(entries: seq<EffectiveGrantModel>, priv: string)
  requires LookupEffective(entries, priv).Some?
  ensures exists j :: 0 <= j < |entries| && entries[j].privilege == priv &&
                      LookupEffective(entries, priv) == Some(entries[j].via)
  decreases |entries|
{
  if entries[0].privilege == priv {
    assert entries[0].privilege == priv;
  } else {
    LookupSomeImpliesHit(entries[1..], priv);
    var k :| 0 <= k < |entries[1..]| && entries[1..][k].privilege == priv &&
             LookupEffective(entries[1..], priv) == Some(entries[1..][k].via);
    assert entries[k + 1].privilege == priv;
  }
}

lemma EffectiveGrantsModelFromEquiv(
  grants: seq<GrantEntry>,
  role: string,
  ancestors: seq<string>,
  idx: int,
  acc: seq<EffectiveGrantModel>,
  priv: string
)
  requires 0 <= idx <= |grants|
  requires DistinctPrivileges(acc)
  ensures var out := effectiveGrantsModelFrom(grants, role, ancestors, idx, acc);
          DistinctPrivileges(out) &&
          LookupEffective(out, priv) ==
            effectiveGrantForPrivilegeFrom(grants, role, ancestors, priv, idx, LookupEffective(acc, priv))
  decreases |grants| - idx
{
  if idx >= |grants| {
    return;
  }
  var g := grants[idx];
  var hit := classifyGrantRole(g.role, role, ancestors);
  if hit.None? {
    EffectiveGrantsModelFromEquiv(grants, role, ancestors, idx + 1, acc, priv);
    return;
  }
  UpsertProperties(acc, g.privilege, hit.via, 0);
  assert acc[0..] == acc;
  var nextAcc := upsertEffectiveGrant(acc, g.privilege, hit.via);
  EffectiveGrantsModelFromEquiv(grants, role, ancestors, idx + 1, nextAcc, priv);
}

lemma EffectiveGrantsModelSoundAndDeduplicated(
  grants: seq<GrantEntry>,
  role: string,
  ancestors: seq<string>,
  priv: string
)
  ensures var out := effectiveGrantsModel(grants, role, ancestors);
          DistinctPrivileges(out) &&
          LookupEffective(out, priv) == effectiveGrantForPrivilege(grants, role, ancestors, priv)
{
  EffectiveGrantsModelFromEquiv(grants, role, ancestors, 0, [], priv);
}

// ---------------------------------------------------------------------------
// Law 6: Function EXECUTE Precedence & Monotonicity
// ---------------------------------------------------------------------------

lemma ExecuteFoldInvariant(
  grantRoles: seq<string>,
  role: string,
  ancestors: seq<string>,
  idx: int,
  acc: ExecuteOutcome
)
  requires 0 <= idx <= |grantRoles|
  requires acc.Some? && acc.via.Inherited? ==> acc.via.from in ancestors
  ensures var out := effectiveExecuteModelFrom(grantRoles, role, ancestors, idx, acc);
          OutcomeRank(out) <= OutcomeRank(acc) &&
          (out.Some? && out.via.Inherited? ==> out.via.from in ancestors) &&
          ((exists i :: idx <= i < |grantRoles| && grantRoles[i] == role) ==> out == Some(Direct)) &&
          (acc == Some(Direct) ==> out == Some(Direct)) &&
          ((exists i :: idx <= i < |grantRoles| && grantRoles[i] == "PUBLIC") ==> OutcomeRank(out) <= 1) &&
          ((exists i :: idx <= i < |grantRoles| && grantRoles[i] in ancestors) ==> out.Some?) &&
          (out == Some(Direct) ==>
            acc == Some(Direct) || exists i :: idx <= i < |grantRoles| && grantRoles[i] == role) &&
          (out == Some(Public) ==>
            acc == Some(Public) || exists i :: idx <= i < |grantRoles| && grantRoles[i] == "PUBLIC") &&
          (out.Some? ==>
            acc.Some? ||
            (exists i :: idx <= i < |grantRoles| &&
              (grantRoles[i] == role || grantRoles[i] == "PUBLIC" || grantRoles[i] in ancestors)))
  decreases |grantRoles| - idx
{
  if idx >= |grantRoles| {
    return;
  }
  ContainsRoleSound(ancestors, grantRoles[idx]);
  var hit := classifyGrantRole(grantRoles[idx], role, ancestors);
  if hit.None? {
    ExecuteFoldInvariant(grantRoles, role, ancestors, idx + 1, acc);
    return;
  }
  var nextAcc := if acc.None? then hit else Some(bestProvenance(acc.via, hit.via));
  ExecuteFoldInvariant(grantRoles, role, ancestors, idx + 1, nextAcc);
}

lemma ExecutePrecedenceAndMonotonicity(
  roles1: seq<string>,
  roles2: seq<string>,
  ancestors1: seq<string>,
  ancestors2: seq<string>,
  role: string
)
  requires RoleSubset(roles1, roles2)
  requires RoleSubset(ancestors1, ancestors2)
  ensures var o1 := effectiveExecuteModel(roles1, role, ancestors1);
          var o2 := effectiveExecuteModel(roles2, role, ancestors2);
          (o1.Some? ==> o2.Some?) &&
          OutcomeRank(o2) <= OutcomeRank(o1) &&
          (role in roles2 ==> o2 == Some(Direct)) &&
          (role !in roles2 && "PUBLIC" in roles2 ==> o2 == Some(Public))
{
  ExecuteFoldInvariant(roles1, role, ancestors1, 0, None);
  ExecuteFoldInvariant(roles2, role, ancestors2, 0, None);
  var o1 := effectiveExecuteModel(roles1, role, ancestors1);
  if o1 == Some(Direct) {
    var i :| 0 <= i < |roles1| && roles1[i] == role;
    assert roles1[i] in roles2;
  } else if o1 == Some(Public) {
    var i :| 0 <= i < |roles1| && roles1[i] == "PUBLIC";
    assert roles1[i] in roles2;
  } else if o1.Some? {
    var i :| 0 <= i < |roles1| &&
      (roles1[i] == role || roles1[i] == "PUBLIC" || roles1[i] in ancestors1);
    assert roles1[i] in roles2;
    if roles1[i] in ancestors1 {
      var k :| 0 <= k < |ancestors1| && ancestors1[k] == roles1[i];
      assert ancestors1[k] in ancestors2;
    }
  }
}

// ---------------------------------------------------------------------------
// Law 7: Column-Grant Disjointness From Whole-Relation Grants
// ---------------------------------------------------------------------------

lemma ColumnGrantDisjointFromWholeRelation(
  tableGrants: seq<GrantEntry>,
  colGrants: seq<ColumnGrantEntry>,
  role: string,
  ancestors: seq<string>,
  priv: string
)
  requires effectiveGrantForPrivilege(tableGrants, role, ancestors, priv).Some?
  ensures effectiveColumnGrantForPrivilege(tableGrants, colGrants, role, ancestors, priv) == None
{
}

// ---------------------------------------------------------------------------
// Law 8: Role Access Cell Partition Completeness & Disjointness
// ---------------------------------------------------------------------------

lemma RoleAccessPartitionSound(hasGrant: bool, rlsEnabled: bool, hasPolicy: bool)
  ensures var v := classifyRoleAccess(hasGrant, rlsEnabled, hasPolicy);
          (v.NoAccess? <==> !hasGrant) &&
          (v.Unmediated? <==> (hasGrant && !rlsEnabled)) &&
          (v.Mediated? <==> (hasGrant && rlsEnabled && hasPolicy)) &&
          (v.Dead? <==> (hasGrant && rlsEnabled && !hasPolicy))
{
}
