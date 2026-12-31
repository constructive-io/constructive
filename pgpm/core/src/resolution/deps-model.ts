/**
 * PGPM Dependency Resolution Formal Model — Verified with LemmaScript + Dafny
 *
 * Pure, deterministic model of the DFS post-order dependency resolver in
 * `pgpm/core/src/resolution/deps.ts` (`createDependencyResolver`,
 * `resolveExtensionDependencies`, and `resolveDependencies`'s extension-first
 * partition).
 *
 * Written in LemmaScript's pure functional TypeScript subset so `lsc` compiles
 * every function directly to a Dafny `function` (usable in lemmas and
 * inductive proofs in `proofs/deps-laws.dfy`).
 */

export type DepNode = {
  id: string;
  deps: string[];
  isExtension: boolean;
};

export type DepGraph = {
  nodes: DepNode[];
};

export type ResolveOutcome =
  | { tag: 'Ok'; resolved: string[]; external: string[] }
  | { tag: 'Cycle'; module: string; dependency: string }
  | { tag: 'Missing'; name: string };

// ---------------------------------------------------------------------------
// Basic Sequence & Graph Helpers (Pure Recursive for Dafny Functions)
// ---------------------------------------------------------------------------

//@ verify
//@ requires start >= 0 && start <= arr.length
//@ decreases arr.length - start
export function indexOfStrFrom(
  arr: string[],
  target: string,
  start: number
): number {
  if (start >= arr.length) {
    return -1;
  }
  if (arr[start] === target) {
    return start;
  }
  return indexOfStrFrom(arr, target, start + 1);
}

//@ verify
export function indexOfStr(arr: string[], target: string): number {
  return indexOfStrFrom(arr, target, 0);
}

//@ verify
//@ ensures \result === (indexOfStr(arr, target) >= 0)
export function containsStr(arr: string[], target: string): boolean {
  return indexOfStr(arr, target) >= 0;
}

//@ verify
//@ requires start >= 0 && start <= nodes.length
//@ decreases nodes.length - start
export function findNodeIndexFrom(
  nodes: DepNode[],
  id: string,
  start: number
): number {
  if (start >= nodes.length) {
    return -1;
  }
  if (nodes[start].id === id) {
    return start;
  }
  return findNodeIndexFrom(nodes, id, start + 1);
}

//@ verify
export function findNodeIndex(nodes: DepNode[], id: string): number {
  return findNodeIndexFrom(nodes, id, 0);
}

//@ verify
//@ ensures \result === (findNodeIndex(graph.nodes, id) >= 0)
export function hasNode(graph: DepGraph, id: string): boolean {
  return findNodeIndex(graph.nodes, id) >= 0;
}

//@ verify
export function getNodeDeps(graph: DepGraph, id: string): string[] {
  const idx = findNodeIndex(graph.nodes, id);
  if (idx < 0 || idx >= graph.nodes.length) {
    return [];
  }
  return graph.nodes[idx].deps;
}

//@ verify
export function isExtensionNode(graph: DepGraph, id: string): boolean {
  const idx = findNodeIndex(graph.nodes, id);
  if (idx < 0 || idx >= graph.nodes.length) {
    return false;
  }
  return graph.nodes[idx].isExtension;
}

//@ verify
//@ requires start >= 0 && start <= arr.length
//@ decreases arr.length - start
export function hasNoDuplicatesFrom(arr: string[], start: number): boolean {
  if (start >= arr.length) {
    return true;
  }
  if (indexOfStrFrom(arr, arr[start], start + 1) >= 0) {
    return false;
  }
  return hasNoDuplicatesFrom(arr, start + 1);
}

//@ verify
export function hasNoDuplicates(arr: string[]): boolean {
  return hasNoDuplicatesFrom(arr, 0);
}

//@ verify
//@ requires edgeIdx >= 0 && edgeIdx <= edges.length
//@ requires nodePos >= 0 && nodePos < order.length
//@ decreases edges.length - edgeIdx
export function allDepsPreceding(
  graph: DepGraph,
  order: string[],
  nodePos: number,
  edges: string[],
  edgeIdx: number
): boolean {
  if (edgeIdx >= edges.length) {
    return true;
  }
  const d = edges[edgeIdx];
  if (hasNode(graph, d)) {
    const dIdx = indexOfStr(order, d);
    if (dIdx < 0 || dIdx >= nodePos) {
      return false;
    }
  }
  return allDepsPreceding(graph, order, nodePos, edges, edgeIdx + 1);
}

//@ verify
//@ requires pos >= 0 && pos <= order.length
//@ decreases order.length - pos
export function isValidTopoOrderFrom(
  graph: DepGraph,
  order: string[],
  pos: number
): boolean {
  if (pos >= order.length) {
    return true;
  }
  const u = order[pos];
  const edges = getNodeDeps(graph, u);
  if (!allDepsPreceding(graph, order, pos, edges, 0)) {
    return false;
  }
  return isValidTopoOrderFrom(graph, order, pos + 1);
}

/**
 * Checks whether `order` is a valid topological ordering of its nodes with
 * respect to `graph`: no duplicates, and for every internal dependency `d` of
 * every node `u` in `order`, `d` also appears in `order` strictly before `u`.
 */
//@ verify
export function isValidTopoOrder(graph: DepGraph, order: string[]): boolean {
  if (!hasNoDuplicates(order)) {
    return false;
  }
  return isValidTopoOrderFrom(graph, order, 0);
}

// ---------------------------------------------------------------------------
// DFS Post-Order Dependency Resolver (mirrors createDependencyResolver)
// ---------------------------------------------------------------------------

//@ verify
export function appendStr(arr: string[], item: string): string[] {
  return [...arr, item];
}

//@ verify
export function appendUniqueStr(arr: string[], item: string): string[] {
  if (containsStr(arr, item)) {
    return arr;
  }
  return [...arr, item];
}

//@ verify
//@ requires start >= 0 && start <= nodes.length
//@ decreases nodes.length - start
export function maxOutDegreeFrom(nodes: DepNode[], start: number): number {
  if (start >= nodes.length) {
    return 0;
  }
  const rest = maxOutDegreeFrom(nodes, start + 1);
  const cur = nodes[start].deps.length;
  return cur > rest ? cur : rest;
}

//@ verify
export function maxOutDegree(graph: DepGraph): number {
  return maxOutDegreeFrom(graph.nodes, 0);
}

/**
 * Resolves the edge list `edges[edgeIdx..]` for `parentId` in order, threading
 * `resolved` and `external` through each recursive DFS call.
 */
//@ verify
//@ requires fuel >= 0 && maxDeg >= 0
//@ requires edgeIdx >= 0 && edgeIdx <= edges.length && edges.length <= maxDeg
//@ decreases fuel * (maxDeg + 2) + (edges.length - edgeIdx)
export function resolveEdgesDfs(
  graph: DepGraph,
  parentId: string,
  edges: string[],
  edgeIdx: number,
  resolved: string[],
  external: string[],
  visiting: string[],
  allowExternal: boolean,
  fuel: number,
  maxDeg: number
): ResolveOutcome {
  if (edgeIdx >= edges.length) {
    return { tag: 'Ok', resolved, external };
  }
  const dep = edges[edgeIdx];
  if (containsStr(resolved, dep)) {
    return resolveEdgesDfs(
      graph,
      parentId,
      edges,
      edgeIdx + 1,
      resolved,
      external,
      visiting,
      allowExternal,
      fuel,
      maxDeg
    );
  }
  if (containsStr(visiting, dep)) {
    return { tag: 'Cycle', module: parentId, dependency: dep };
  }
  if (fuel <= 0) {
    return { tag: 'Cycle', module: parentId, dependency: dep };
  }
  const step = resolveNodeDfs(
    graph,
    dep,
    resolved,
    external,
    visiting,
    allowExternal,
    fuel - 1,
    maxDeg
  );
  if (step.tag !== 'Ok') {
    return step;
  }
  return resolveEdgesDfs(
    graph,
    parentId,
    edges,
    edgeIdx + 1,
    step.resolved,
    step.external,
    visiting,
    allowExternal,
    fuel,
    maxDeg
  );
}

/**
 * Bounded recursive DFS step matching `createDependencyResolver` in `deps.ts`.
 * `fuel` bounds recursion depth (`graph.nodes.length + 1` suffices for any
 * finite DAG, since each active call pushes a distinct node onto `visiting`).
 */
//@ verify
//@ requires fuel >= 0 && maxDeg >= 0
//@ decreases fuel * (maxDeg + 2) + maxDeg + 1
export function resolveNodeDfs(
  graph: DepGraph,
  nodeId: string,
  resolved: string[],
  external: string[],
  visiting: string[],
  allowExternal: boolean,
  fuel: number,
  maxDeg: number
): ResolveOutcome {
  if (containsStr(resolved, nodeId)) {
    return { tag: 'Ok', resolved, external };
  }
  const nodeIdx = findNodeIndex(graph.nodes, nodeId);
  if (nodeIdx < 0 || nodeIdx >= graph.nodes.length) {
    if (allowExternal) {
      return {
        tag: 'Ok',
        resolved: appendStr(resolved, nodeId),
        external: appendUniqueStr(external, nodeId)
      };
    }
    return { tag: 'Missing', name: nodeId };
  }
  const nextVisiting = appendStr(visiting, nodeId);
  const edges = graph.nodes[nodeIdx].deps;
  if (edges.length > maxDeg) {
    return { tag: 'Cycle', module: nodeId, dependency: nodeId };
  }
  const afterEdges = resolveEdgesDfs(
    graph,
    nodeId,
    edges,
    0,
    resolved,
    external,
    nextVisiting,
    allowExternal,
    fuel,
    maxDeg
  );
  if (afterEdges.tag !== 'Ok') {
    return afterEdges;
  }
  return {
    tag: 'Ok',
    resolved: appendStr(afterEdges.resolved, nodeId),
    external: afterEdges.external
  };
}

/**
 * Resolves a single root module and all its transitive dependencies
 * (mirrors `resolveExtensionDependencies`).
 */
//@ verify
export function resolveFromRoot(
  graph: DepGraph,
  root: string,
  allowExternal: boolean
): ResolveOutcome {
  if (!hasNode(graph, root)) {
    return { tag: 'Missing', name: root };
  }
  const deg = maxOutDegree(graph);
  const safeDeg = deg < 0 ? 0 : deg;
  return resolveNodeDfs(
    graph,
    root,
    [],
    [],
    [],
    allowExternal,
    graph.nodes.length + 1,
    safeDeg
  );
}

//@ verify
//@ requires nodeIdx >= 0 && nodeIdx <= graph.nodes.length && maxDeg >= 0
//@ decreases graph.nodes.length - nodeIdx
export function resolveAllNodesFrom(
  graph: DepGraph,
  nodeIdx: number,
  resolved: string[],
  external: string[],
  allowExternal: boolean,
  maxDeg: number
): ResolveOutcome {
  if (nodeIdx >= graph.nodes.length) {
    return { tag: 'Ok', resolved, external };
  }
  const nodeId = graph.nodes[nodeIdx].id;
  const step = resolveNodeDfs(
    graph,
    nodeId,
    resolved,
    external,
    [],
    allowExternal,
    graph.nodes.length + 1,
    maxDeg
  );
  if (step.tag !== 'Ok') {
    return step;
  }
  return resolveAllNodesFrom(
    graph,
    nodeIdx + 1,
    step.resolved,
    step.external,
    allowExternal,
    maxDeg
  );
}

/**
 * Resolves all modules in `graph` in node-list order
 * (mirrors `resolveDependencies` with synthetic root `_virtual/app`).
 */
//@ verify
export function resolveAllNodes(
  graph: DepGraph,
  allowExternal: boolean
): ResolveOutcome {
  const deg = maxOutDegree(graph);
  const safeDeg = deg < 0 ? 0 : deg;
  return resolveAllNodesFrom(graph, 0, [], [], allowExternal, safeDeg);
}

// ---------------------------------------------------------------------------
// Extension-First Partition (mirrors resolveDependencies lines 648-650)
// ---------------------------------------------------------------------------

//@ verify
//@ requires idx >= 0 && idx <= order.length
//@ decreases order.length - idx
export function filterByExtensionFrom(
  graph: DepGraph,
  order: string[],
  wantExt: boolean,
  idx: number
): string[] {
  if (idx >= order.length) {
    return [];
  }
  const head = order[idx];
  const rest = filterByExtensionFrom(graph, order, wantExt, idx + 1);
  if (isExtensionNode(graph, head) === wantExt) {
    return [head, ...rest];
  }
  return rest;
}

/**
 * Stable extension-first partitioning (mirrors `resolveDependencies` lines 648-650:
 * `extensions/*` before normal SQL modules, preserving relative order within each).
 */
//@ verify
export function partitionExtensionsFirst(
  graph: DepGraph,
  order: string[]
): string[] {
  const exts = filterByExtensionFrom(graph, order, true, 0);
  const normal = filterByExtensionFrom(graph, order, false, 0);
  return [...exts, ...normal];
}
