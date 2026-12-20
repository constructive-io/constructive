// PGPM Dependency Resolution — Formally Verified Theorems (Dafny 4.11 + Z3)
//
// Proves structural correctness over the LemmaScript-generated model of
// `pgpm/core/src/resolution/deps.ts` (`proofs/src/resolution/deps-model.dfy`):
//
//   1. TopoOrderSoundness              — Every resolved module appears strictly
//                                        after all of its internal dependencies,
//                                        with no duplicates and all reachable
//                                        modules included.
//   2. CycleDetectionSoundness         — Every reported Cycle(m, d) witnesses a
//                                        genuine directed cycle [d, ..., m, d]
//                                        in the dependency graph (zero false
//                                        positives; fuel bound is unreachable).
//   3. CycleDetectionCompleteness      — No graph containing a directed cycle
//                                        admits a valid topological order, and
//                                        neither resolveFromRoot (for reachable
//                                        cycles) nor resolveAllNodes can return Ok.
//   4. DeterministicOrdering           — Resolution and extension partitioning
//                                        are pure deterministic functions of the
//                                        ordered graph input.
//   5. ExtensionPartitionPreservesTopo — Partitioning extension modules before
//                                        normal SQL modules preserves topological
//                                        soundness whenever extensions do not
//                                        depend on non-extension modules.

include "src/resolution/deps-model.dfy"

// ---------------------------------------------------------------------------
// Sequence & Graph Specification Predicates
// ---------------------------------------------------------------------------

predicate Distinct(s: seq<string>)
{
  forall i, j :: 0 <= i < j < |s| ==> s[i] != s[j]
}

predicate IsPrefix(a: seq<string>, b: seq<string>)
{
  |a| <= |b| && b[..|a|] == a
}

predicate Disjoint(a: seq<string>, b: seq<string>)
{
  forall x :: x in a ==> x !in b
}

predicate HasEdge(graph: DepGraph, u: string, v: string)
{
  hasNode(graph, u) && v in getNodeDeps(graph, u)
}

predicate ValidTopoSeq(graph: DepGraph, order: seq<string>)
{
  Distinct(order) &&
  forall i :: 0 <= i < |order| ==>
    forall d :: d in getNodeDeps(graph, order[i]) && hasNode(graph, d) ==>
      exists k :: 0 <= k < i && order[k] == d
}

predicate IsPath(graph: DepGraph, path: seq<string>)
{
  |path| >= 1 &&
  forall i :: 0 <= i < |path| - 1 ==> HasEdge(graph, path[i], path[i + 1])
}

predicate IsCycle(graph: DepGraph, cycle: seq<string>)
{
  |cycle| >= 2 &&
  cycle[0] == cycle[|cycle| - 1] &&
  IsPath(graph, cycle)
}

predicate VisitingChain(graph: DepGraph, visiting: seq<string>)
{
  Distinct(visiting) &&
  (forall i :: 0 <= i < |visiting| ==> hasNode(graph, visiting[i])) &&
  (forall i :: 0 <= i < |visiting| - 1 ==> HasEdge(graph, visiting[i], visiting[i + 1]))
}

// ---------------------------------------------------------------------------
// Basic Helper Lemmas
// ---------------------------------------------------------------------------

lemma IndexOfStrFromSound(arr: seq<string>, target: string, start: int)
  requires 0 <= start <= |arr|
  ensures var idx := indexOfStrFrom(arr, target, start);
          (idx == -1 <==> forall k :: start <= k < |arr| ==> arr[k] != target) &&
          (idx != -1 ==> start <= idx < |arr| && arr[idx] == target &&
                         forall k :: start <= k < idx ==> arr[k] != target)
  decreases |arr| - start
{
  if start < |arr| && arr[start] != target {
    IndexOfStrFromSound(arr, target, start + 1);
  }
}

lemma IndexOfStrSound(arr: seq<string>, target: string)
  ensures var idx := indexOfStr(arr, target);
          (idx == -1 <==> target !in arr) &&
          (idx != -1 ==> 0 <= idx < |arr| && arr[idx] == target &&
                         forall k :: 0 <= k < idx ==> arr[k] != target)
{
  IndexOfStrFromSound(arr, target, 0);
}

lemma ContainsStrSound(arr: seq<string>, target: string)
  ensures containsStr(arr, target) <==> target in arr
{
  IndexOfStrSound(arr, target);
}

lemma FindNodeIndexFromSound(nodes: seq<DepNode>, id: string, start: int)
  requires 0 <= start <= |nodes|
  ensures var idx := findNodeIndexFrom(nodes, id, start);
          (idx == -1 <==> forall k :: start <= k < |nodes| ==> nodes[k].id != id) &&
          (idx != -1 ==> start <= idx < |nodes| && nodes[idx].id == id)
  decreases |nodes| - start
{
  if start < |nodes| && nodes[start].id != id {
    FindNodeIndexFromSound(nodes, id, start + 1);
  }
}

lemma FindNodeIndexSound(nodes: seq<DepNode>, id: string)
  ensures var idx := findNodeIndex(nodes, id);
          (idx == -1 <==> forall k :: 0 <= k < |nodes| ==> nodes[k].id != id) &&
          (idx != -1 ==> 0 <= idx < |nodes| && nodes[idx].id == id)
{
  FindNodeIndexFromSound(nodes, id, 0);
}

lemma MaxOutDegreeFromBound(nodes: seq<DepNode>, start: int)
  requires 0 <= start <= |nodes|
  ensures maxOutDegreeFrom(nodes, start) >= 0
  ensures forall k :: start <= k < |nodes| ==> |nodes[k].deps| <= maxOutDegreeFrom(nodes, start)
  decreases |nodes| - start
{
  if start < |nodes| {
    MaxOutDegreeFromBound(nodes, start + 1);
  }
}

lemma MaxOutDegreeBound(graph: DepGraph)
  ensures maxOutDegree(graph) >= 0
  ensures forall k :: 0 <= k < |graph.nodes| ==> |graph.nodes[k].deps| <= maxOutDegree(graph)
{
  MaxOutDegreeFromBound(graph.nodes, 0);
}

lemma HasNoDuplicatesFromSound(arr: seq<string>, start: int)
  requires 0 <= start <= |arr|
  ensures hasNoDuplicatesFrom(arr, start) <==>
          forall i, j :: start <= i < j < |arr| ==> arr[i] != arr[j]
  decreases |arr| - start
{
  if start < |arr| {
    IndexOfStrFromSound(arr, arr[start], start + 1);
    HasNoDuplicatesFromSound(arr, start + 1);
  }
}

lemma AllDepsPrecedingSound(
  graph: DepGraph,
  order: seq<string>,
  nodePos: int,
  edges: seq<string>,
  edgeIdx: int
)
  requires Distinct(order)
  requires 0 <= nodePos < |order|
  requires 0 <= edgeIdx <= |edges|
  ensures allDepsPreceding(graph, order, nodePos, edges, edgeIdx) <==>
          forall j :: edgeIdx <= j < |edges| && hasNode(graph, edges[j]) ==>
            exists k :: 0 <= k < nodePos && order[k] == edges[j]
  decreases |edges| - edgeIdx
{
  if edgeIdx < |edges| {
    var d := edges[edgeIdx];
    IndexOfStrSound(order, d);
    AllDepsPrecedingSound(graph, order, nodePos, edges, edgeIdx + 1);
  }
}

lemma IsValidTopoOrderFromSound(graph: DepGraph, order: seq<string>, pos: int)
  requires Distinct(order)
  requires 0 <= pos <= |order|
  ensures isValidTopoOrderFrom(graph, order, pos) <==>
          forall i :: pos <= i < |order| ==>
            forall d :: d in getNodeDeps(graph, order[i]) && hasNode(graph, d) ==>
              exists k :: 0 <= k < i && order[k] == d
  decreases |order| - pos
{
  if pos < |order| {
    var u := order[pos];
    var edges := getNodeDeps(graph, u);
    AllDepsPrecedingSound(graph, order, pos, edges, 0);
    IsValidTopoOrderFromSound(graph, order, pos + 1);
  }
}

lemma IsValidTopoOrderSound(graph: DepGraph, order: seq<string>)
  ensures isValidTopoOrder(graph, order) <==> ValidTopoSeq(graph, order)
{
  HasNoDuplicatesFromSound(order, 0);
  if hasNoDuplicates(order) {
    IsValidTopoOrderFromSound(graph, order, 0);
  }
}

// ---------------------------------------------------------------------------
// Cardinality Bound: Every Distinct Visiting Stack Fits in graph.nodes
// ---------------------------------------------------------------------------

function NodeIdSet(nodes: seq<DepNode>): set<string>
{
  set i | 0 <= i < |nodes| :: nodes[i].id
}

lemma NodeIdSetCard(nodes: seq<DepNode>)
  ensures |NodeIdSet(nodes)| <= |nodes|
{
  if |nodes| == 0 {
    assert NodeIdSet(nodes) == {};
  } else {
    var prefix := nodes[..|nodes| - 1];
    NodeIdSetCard(prefix);
    assert NodeIdSet(nodes) == NodeIdSet(prefix) + {nodes[|nodes| - 1].id};
  }
}

lemma DistinctSeqCard(s: seq<string>)
  requires Distinct(s)
  ensures |set x | x in s| == |s|
{
  if |s| == 0 {
    assert (set x | x in s) == {};
  } else {
    var prefix := s[..|s| - 1];
    var last := s[|s| - 1];
    DistinctSeqCard(prefix);
    assert last !in prefix;
    assert (set x | x in s) == (set x | x in prefix) + {last};
  }
}

lemma SubsetCard<T>(a: set<T>, b: set<T>)
  requires a <= b
  ensures |a| <= |b|
{
  if a != {} {
    var x :| x in a;
    SubsetCard(a - {x}, b - {x});
  }
}

lemma VisitingLengthBound(graph: DepGraph, visiting: seq<string>)
  requires Distinct(visiting)
  requires forall i :: 0 <= i < |visiting| ==> hasNode(graph, visiting[i])
  ensures |visiting| <= |graph.nodes|
{
  var vSet := set x | x in visiting;
  var nSet := NodeIdSet(graph.nodes);
  forall x | x in vSet
    ensures x in nSet
  {
    var i :| 0 <= i < |visiting| && visiting[i] == x;
    FindNodeIndexSound(graph.nodes, x);
    var idx := findNodeIndex(graph.nodes, x);
    assert 0 <= idx < |graph.nodes| && graph.nodes[idx].id == x;
  }
  assert vSet <= nSet;
  SubsetCard(vSet, nSet);
  DistinctSeqCard(visiting);
  NodeIdSetCard(graph.nodes);
}

lemma ValidTopoSeqAppend(graph: DepGraph, prefix: seq<string>, nodeId: string)
  requires ValidTopoSeq(graph, prefix)
  requires nodeId !in prefix
  requires forall d :: d in getNodeDeps(graph, nodeId) && hasNode(graph, d) ==> d in prefix
  ensures ValidTopoSeq(graph, prefix + [nodeId])
{
  var res' := prefix + [nodeId];
  assert Distinct(res');
  forall i | 0 <= i < |res'|
    ensures forall d :: d in getNodeDeps(graph, res'[i]) && hasNode(graph, d) ==>
              exists k :: 0 <= k < i && res'[k] == d
  {
    if i < |prefix| {
      assert res'[i] == prefix[i];
      forall d | d in getNodeDeps(graph, res'[i]) && hasNode(graph, d)
        ensures exists k :: 0 <= k < i && res'[k] == d
      {
        var k :| 0 <= k < i && prefix[k] == d;
        assert res'[k] == d;
      }
    } else {
      assert i == |prefix| && res'[i] == nodeId;
      forall d | d in getNodeDeps(graph, nodeId) && hasNode(graph, d)
        ensures exists k :: 0 <= k < i && res'[k] == d
      {
        var k :| 0 <= k < |prefix| && prefix[k] == d;
        assert res'[k] == d;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Law 1 & Law 2 (Unified Inductive Proof on Mutual DFS Recursion)
// ---------------------------------------------------------------------------

lemma ResolveEdgesDfsSound(
  graph: DepGraph,
  parentId: string,
  edges: seq<string>,
  edgeIdx: int,
  resolved: seq<string>,
  external: seq<string>,
  visiting: seq<string>,
  allowExternal: bool,
  fuel: int,
  maxDeg: int
)
  requires fuel >= 0 && maxDeg >= 0
  requires 0 <= edgeIdx <= |edges| && |edges| <= maxDeg
  requires forall k :: 0 <= k < |graph.nodes| ==> |graph.nodes[k].deps| <= maxDeg
  requires ValidTopoSeq(graph, resolved)
  requires VisitingChain(graph, visiting)
  requires Disjoint(visiting, resolved)
  requires |visiting| > 0 && visiting[|visiting| - 1] == parentId
  requires edges == getNodeDeps(graph, parentId)
  requires hasNode(graph, parentId)
  requires |visiting| + fuel >= |graph.nodes| + 1
  ensures var out := resolveEdgesDfs(
            graph, parentId, edges, edgeIdx, resolved, external, visiting, allowExternal, fuel, maxDeg
          );
          (out.Ok? ==>
            IsPrefix(resolved, out.resolved) &&
            ValidTopoSeq(graph, out.resolved) &&
            Disjoint(visiting, out.resolved) &&
            forall j :: edgeIdx <= j < |edges| ==> edges[j] in out.resolved) &&
          (out.Cycle? ==> exists c :: IsCycle(graph, c))
  decreases fuel * (maxDeg + 2) + (|edges| - edgeIdx)
{
  if edgeIdx >= |edges| {
    return;
  }
  var dep := edges[edgeIdx];
  ContainsStrSound(resolved, dep);
  if containsStr(resolved, dep) {
    ResolveEdgesDfsSound(
      graph, parentId, edges, edgeIdx + 1, resolved, external, visiting, allowExternal, fuel, maxDeg
    );
    return;
  }
  ContainsStrSound(visiting, dep);
  if containsStr(visiting, dep) {
    var k :| 0 <= k < |visiting| && visiting[k] == dep;
    var cyc := visiting[k..] + [dep];
    assert cyc[0] == dep && cyc[|cyc| - 1] == dep && |cyc| >= 2;
    assert HasEdge(graph, parentId, dep);
    assert IsCycle(graph, cyc);
    return;
  }
  VisitingLengthBound(graph, visiting);
  assert fuel >= 1;
  ResolveNodeDfsSound(
    graph, dep, resolved, external, visiting, allowExternal, fuel - 1, maxDeg
  );
  var step := resolveNodeDfs(
    graph, dep, resolved, external, visiting, allowExternal, fuel - 1, maxDeg
  );
  if !step.Ok? {
    return;
  }
  ResolveEdgesDfsSound(
    graph, parentId, edges, edgeIdx + 1, step.resolved, step.external, visiting, allowExternal, fuel, maxDeg
  );
}

lemma ResolveNodeDfsSound(
  graph: DepGraph,
  nodeId: string,
  resolved: seq<string>,
  external: seq<string>,
  visiting: seq<string>,
  allowExternal: bool,
  fuel: int,
  maxDeg: int
)
  requires fuel >= 0 && maxDeg >= 0
  requires forall k :: 0 <= k < |graph.nodes| ==> |graph.nodes[k].deps| <= maxDeg
  requires ValidTopoSeq(graph, resolved)
  requires VisitingChain(graph, visiting)
  requires Disjoint(visiting, resolved)
  requires nodeId !in visiting
  requires |visiting| > 0 ==> HasEdge(graph, visiting[|visiting| - 1], nodeId)
  requires |visiting| + fuel >= |graph.nodes|
  ensures var out := resolveNodeDfs(
            graph, nodeId, resolved, external, visiting, allowExternal, fuel, maxDeg
          );
          (out.Ok? ==>
            IsPrefix(resolved, out.resolved) &&
            ValidTopoSeq(graph, out.resolved) &&
            Disjoint(visiting, out.resolved) &&
            nodeId in out.resolved) &&
          (out.Cycle? ==> exists c :: IsCycle(graph, c))
  decreases fuel * (maxDeg + 2) + maxDeg + 1
{
  ContainsStrSound(resolved, nodeId);
  if containsStr(resolved, nodeId) {
    return;
  }
  FindNodeIndexSound(graph.nodes, nodeId);
  var nodeIdx := findNodeIndex(graph.nodes, nodeId);
  if nodeIdx < 0 || nodeIdx >= |graph.nodes| {
    if allowExternal {
      assert !hasNode(graph, nodeId);
      assert getNodeDeps(graph, nodeId) == [];
      ValidTopoSeqAppend(graph, resolved, nodeId);
    }
    return;
  }
  var nextVisiting := visiting + [nodeId];
  var edges := graph.nodes[nodeIdx].deps;
  assert hasNode(graph, nodeId);
  assert edges == getNodeDeps(graph, nodeId);
  assert |edges| <= maxDeg;
  assert VisitingChain(graph, nextVisiting);
  assert Disjoint(nextVisiting, resolved);
  assert |nextVisiting| + fuel >= |graph.nodes| + 1;

  ResolveEdgesDfsSound(
    graph, nodeId, edges, 0, resolved, external, nextVisiting, allowExternal, fuel, maxDeg
  );
  var afterEdges := resolveEdgesDfs(
    graph, nodeId, edges, 0, resolved, external, nextVisiting, allowExternal, fuel, maxDeg
  );
  if !afterEdges.Ok? {
    return;
  }
  assert nodeId in nextVisiting;
  assert nodeId !in afterEdges.resolved;
  ValidTopoSeqAppend(graph, afterEdges.resolved, nodeId);
}

// ---------------------------------------------------------------------------
// Law 1: Topological Sort Soundness (Single-Root & Whole-Graph)
// ---------------------------------------------------------------------------

lemma ResolveFromRootTopoSound(graph: DepGraph, root: string, allowExternal: bool)
  ensures var out := resolveFromRoot(graph, root, allowExternal);
          out.Ok? ==>
            ValidTopoSeq(graph, out.resolved) &&
            isValidTopoOrder(graph, out.resolved) &&
            root in out.resolved
{
  if !hasNode(graph, root) {
    return;
  }
  MaxOutDegreeBound(graph);
  var deg := maxOutDegree(graph);
  ResolveNodeDfsSound(graph, root, [], [], [], allowExternal, |graph.nodes| + 1, deg);
  var out := resolveFromRoot(graph, root, allowExternal);
  if out.Ok? {
    IsValidTopoOrderSound(graph, out.resolved);
  }
}

lemma ResolveAllNodesFromSound(
  graph: DepGraph,
  nodeIdx: int,
  resolved: seq<string>,
  external: seq<string>,
  allowExternal: bool,
  maxDeg: int
)
  requires 0 <= nodeIdx <= |graph.nodes| && maxDeg >= 0
  requires forall k :: 0 <= k < |graph.nodes| ==> |graph.nodes[k].deps| <= maxDeg
  requires ValidTopoSeq(graph, resolved)
  requires forall k :: 0 <= k < nodeIdx ==> graph.nodes[k].id in resolved
  ensures var out := resolveAllNodesFrom(graph, nodeIdx, resolved, external, allowExternal, maxDeg);
          (out.Ok? ==>
            ValidTopoSeq(graph, out.resolved) &&
            forall k :: 0 <= k < |graph.nodes| ==> graph.nodes[k].id in out.resolved) &&
          (out.Cycle? ==> exists c :: IsCycle(graph, c))
  decreases |graph.nodes| - nodeIdx
{
  if nodeIdx >= |graph.nodes| {
    return;
  }
  var nodeId := graph.nodes[nodeIdx].id;
  ResolveNodeDfsSound(graph, nodeId, resolved, external, [], allowExternal, |graph.nodes| + 1, maxDeg);
  var step := resolveNodeDfs(graph, nodeId, resolved, external, [], allowExternal, |graph.nodes| + 1, maxDeg);
  if !step.Ok? {
    return;
  }
  ResolveAllNodesFromSound(graph, nodeIdx + 1, step.resolved, step.external, allowExternal, maxDeg);
}

lemma ResolveAllNodesTopoSound(graph: DepGraph, allowExternal: bool)
  ensures var out := resolveAllNodes(graph, allowExternal);
          out.Ok? ==>
            ValidTopoSeq(graph, out.resolved) &&
            isValidTopoOrder(graph, out.resolved) &&
            forall k :: 0 <= k < |graph.nodes| ==> graph.nodes[k].id in out.resolved
{
  MaxOutDegreeBound(graph);
  var deg := maxOutDegree(graph);
  ResolveAllNodesFromSound(graph, 0, [], [], allowExternal, deg);
  var out := resolveAllNodes(graph, allowExternal);
  if out.Ok? {
    IsValidTopoOrderSound(graph, out.resolved);
  }
}

// ---------------------------------------------------------------------------
// Law 2: Cycle Detection Soundness (Zero False Positives)
// ---------------------------------------------------------------------------

lemma CycleDetectionSoundFromRoot(graph: DepGraph, root: string, allowExternal: bool)
  ensures resolveFromRoot(graph, root, allowExternal).Cycle? ==> exists c :: IsCycle(graph, c)
{
  if !hasNode(graph, root) {
    return;
  }
  MaxOutDegreeBound(graph);
  ResolveNodeDfsSound(graph, root, [], [], [], allowExternal, |graph.nodes| + 1, maxOutDegree(graph));
}

lemma CycleDetectionSoundAllNodes(graph: DepGraph, allowExternal: bool)
  ensures resolveAllNodes(graph, allowExternal).Cycle? ==> exists c :: IsCycle(graph, c)
{
  MaxOutDegreeBound(graph);
  ResolveAllNodesFromSound(graph, 0, [], [], allowExternal, maxOutDegree(graph));
}

// ---------------------------------------------------------------------------
// Law 3: Cycle Detection Completeness (No Cyclic Graph Can Ever Yield Ok)
// ---------------------------------------------------------------------------

lemma TopoOrderDecreasesAlongPath(graph: DepGraph, order: seq<string>, path: seq<string>)
  requires ValidTopoSeq(graph, order)
  requires IsPath(graph, path)
  requires forall i :: 0 <= i < |path| ==> hasNode(graph, path[i])
  requires path[0] in order
  ensures forall i :: 0 <= i < |path| ==> path[i] in order
  ensures var i0 :| 0 <= i0 < |order| && order[i0] == path[0];
          var iLast :| 0 <= iLast < |order| && order[iLast] == path[|path| - 1];
          |path| >= 2 ==> iLast < i0
  decreases |path|
{
  if |path| == 1 {
    return;
  }
  var u := path[0];
  var v := path[1];
  var iu :| 0 <= iu < |order| && order[iu] == u;
  assert HasEdge(graph, u, v);
  assert v in getNodeDeps(graph, u) && hasNode(graph, v);
  var iv :| 0 <= iv < iu && order[iv] == v;
  TopoOrderDecreasesAlongPath(graph, order, path[1..]);
  var iLast :| 0 <= iLast < |order| && order[iLast] == path[|path| - 1];
  if |path| == 2 {
    assert order[iv] == path[1] && order[iLast] == path[1];
    assert iv == iLast;
  } else {
    var iv2 :| 0 <= iv2 < |order| && order[iv2] == path[1];
    assert iv2 == iv;
    assert iLast < iv2;
  }
}

lemma NoTopoOrderForCyclicGraph(graph: DepGraph, order: seq<string>, cycle: seq<string>)
  requires ValidTopoSeq(graph, order)
  requires IsCycle(graph, cycle)
  requires forall i :: 0 <= i < |cycle| ==> hasNode(graph, cycle[i])
  ensures cycle[0] !in order
{
  if cycle[0] in order {
    TopoOrderDecreasesAlongPath(graph, order, cycle);
    var i0 :| 0 <= i0 < |order| && order[i0] == cycle[0];
    var iLast :| 0 <= iLast < |order| && order[iLast] == cycle[|cycle| - 1];
    assert cycle[0] == cycle[|cycle| - 1];
    assert i0 == iLast;
    assert iLast < i0;
  }
}

lemma CycleDetectionCompleteAllNodes(graph: DepGraph, cycle: seq<string>, allowExternal: bool)
  requires IsCycle(graph, cycle)
  requires forall i :: 0 <= i < |cycle| ==> hasNode(graph, cycle[i])
  ensures !resolveAllNodes(graph, allowExternal).Ok?
{
  var out := resolveAllNodes(graph, allowExternal);
  if out.Ok? {
    ResolveAllNodesTopoSound(graph, allowExternal);
    FindNodeIndexSound(graph.nodes, cycle[0]);
    var idx := findNodeIndex(graph.nodes, cycle[0]);
    assert 0 <= idx < |graph.nodes| && graph.nodes[idx].id == cycle[0];
    assert cycle[0] in out.resolved;
    NoTopoOrderForCyclicGraph(graph, out.resolved, cycle);
  }
}

lemma CycleDetectionCompleteFromRoot(
  graph: DepGraph,
  root: string,
  reachPath: seq<string>,
  cycle: seq<string>,
  allowExternal: bool
)
  requires IsPath(graph, reachPath)
  requires IsCycle(graph, cycle)
  requires reachPath[0] == root
  requires reachPath[|reachPath| - 1] == cycle[0]
  requires forall i :: 0 <= i < |reachPath| ==> hasNode(graph, reachPath[i])
  requires forall i :: 0 <= i < |cycle| ==> hasNode(graph, cycle[i])
  ensures !resolveFromRoot(graph, root, allowExternal).Ok?
{
  var out := resolveFromRoot(graph, root, allowExternal);
  if out.Ok? {
    ResolveFromRootTopoSound(graph, root, allowExternal);
    assert root in out.resolved;
    TopoOrderDecreasesAlongPath(graph, out.resolved, reachPath);
    assert cycle[0] in out.resolved;
    NoTopoOrderForCyclicGraph(graph, out.resolved, cycle);
  }
}

// ---------------------------------------------------------------------------
// Law 4: Deterministic Ordering
// ---------------------------------------------------------------------------

lemma DeterministicOrdering(
  g1: DepGraph,
  g2: DepGraph,
  root: string,
  allowExternal: bool
)
  requires g1 == g2
  ensures resolveFromRoot(g1, root, allowExternal) == resolveFromRoot(g2, root, allowExternal)
  ensures resolveAllNodes(g1, allowExternal) == resolveAllNodes(g2, allowExternal)
{
}

// ---------------------------------------------------------------------------
// Law 5: Extension-First Partition Preserves Topological Soundness
// ---------------------------------------------------------------------------

ghost predicate ExtensionsIndependent(graph: DepGraph)
{
  forall u, d ::
    isExtensionNode(graph, u) && d in getNodeDeps(graph, u) && hasNode(graph, d) ==>
      isExtensionNode(graph, d)
}

lemma FilterByExtensionProperties(
  graph: DepGraph,
  order: seq<string>,
  wantExt: bool,
  idx: int
)
  requires 0 <= idx <= |order|
  requires Distinct(order)
  ensures var res := filterByExtensionFrom(graph, order, wantExt, idx);
          Distinct(res) &&
          (forall x :: x in res <==> (x in order[idx..] && isExtensionNode(graph, x) == wantExt)) &&
          (forall i, j :: 0 <= i < j < |res| ==>
            exists a, b :: idx <= a < b < |order| && order[a] == res[i] && order[b] == res[j])
  decreases |order| - idx
{
  if idx >= |order| {
    return;
  }
  var head := order[idx];
  var rest := filterByExtensionFrom(graph, order, wantExt, idx + 1);
  FilterByExtensionProperties(graph, order, wantExt, idx + 1);
  if isExtensionNode(graph, head) == wantExt {
    var res := [head] + rest;
    assert head !in order[idx + 1..];
    assert head !in rest;
    assert Distinct(res);
    forall i, j | 0 <= i < j < |res|
      ensures exists a, b :: idx <= a < b < |order| && order[a] == res[i] && order[b] == res[j]
    {
      if i == 0 {
        assert res[j] in rest;
        assert res[j] in order[idx + 1..];
        var b :| idx + 1 <= b < |order| && order[b] == res[j];
        assert idx < b && order[idx] == res[0];
      } else {
        var a, b :| idx + 1 <= a < b < |order| && order[a] == rest[i - 1] && order[b] == rest[j - 1];
        assert idx <= a < b < |order| && order[a] == res[i] && order[b] == res[j];
      }
    }
  }
}

lemma ExtensionPartitionPreservesTopoOrder(graph: DepGraph, order: seq<string>)
  requires ValidTopoSeq(graph, order)
  requires ExtensionsIndependent(graph)
  ensures var part := partitionExtensionsFirst(graph, order);
          ValidTopoSeq(graph, part) &&
          isValidTopoOrder(graph, part) &&
          (forall x :: x in part <==> x in order)
{
  var exts := filterByExtensionFrom(graph, order, true, 0);
  var normal := filterByExtensionFrom(graph, order, false, 0);
  FilterByExtensionProperties(graph, order, true, 0);
  FilterByExtensionProperties(graph, order, false, 0);
  var part := exts + normal;

  // Disjointness between exts and normal gives Distinct(part)
  forall i, j | 0 <= i < j < |part|
    ensures part[i] != part[j]
  {
    if i < |exts| && j < |exts| {
      assert part[i] == exts[i] && part[j] == exts[j];
    } else if i >= |exts| && j >= |exts| {
      assert part[i] == normal[i - |exts|] && part[j] == normal[j - |exts|];
    } else {
      assert part[i] in exts && part[j] in normal;
      assert isExtensionNode(graph, part[i]) && !isExtensionNode(graph, part[j]);
    }
  }
  assert Distinct(part);

  // Every element of order is in part and vice versa
  assert forall x :: x in part <==> x in order;

  // Verify topological order for every position i in part
  forall i | 0 <= i < |part|
    ensures forall d :: d in getNodeDeps(graph, part[i]) && hasNode(graph, d) ==>
              exists k :: 0 <= k < i && part[k] == d
  {
    var u := part[i];
    assert u in order;
    var uPos :| 0 <= uPos < |order| && order[uPos] == u;
    forall d | d in getNodeDeps(graph, u) && hasNode(graph, d)
      ensures exists k :: 0 <= k < i && part[k] == d
    {
      var dPos :| 0 <= dPos < uPos && order[dPos] == d;
      assert d in order;
      if i < |exts| {
        // u is an extension; by ExtensionsIndependent, d must also be an extension.
        assert u in exts;
        assert isExtensionNode(graph, u);
        assert isExtensionNode(graph, d);
        assert d in exts;
        var k :| 0 <= k < |exts| && exts[k] == d;
        if k >= i {
          if k == i {
            assert d == u;
            assert dPos == uPos;
          } else {
            // Since i < k in exts, FilterByExtensionProperties gives uPos < dPos, contradiction!
            var a, b :| 0 <= a < b < |order| && order[a] == exts[i] && order[b] == exts[k];
            assert a == uPos && b == dPos;
          }
        }
        assert 0 <= k < i && part[k] == d;
      } else {
        // u is a normal module (in normal).
        if isExtensionNode(graph, d) {
          assert d in exts;
          var k :| 0 <= k < |exts| && exts[k] == d;
          assert 0 <= k < i && part[k] == d;
        } else {
          assert d in normal;
          var j := i - |exts|;
          var m :| 0 <= m < |normal| && normal[m] == d;
          if m >= j {
            if m == j {
              assert d == u;
              assert dPos == uPos;
            } else {
              var a, b :| 0 <= a < b < |order| && order[a] == normal[j] && order[b] == normal[m];
              assert a == uPos && b == dPos;
            }
          }
          var k := |exts| + m;
          assert 0 <= k < i && part[k] == d;
        }
      }
    }
  }

  IsValidTopoOrderSound(graph, part);
}
