import { resolveExtensionDependencies } from '../../src/resolution/deps';
import {
  type DepGraph,
  isValidTopoOrder,
  partitionExtensionsFirst,
  resolveAllNodes,
  resolveFromRoot
} from '../../src/resolution/deps-model';

describe('PGPM dependency resolution formal model (deps-model)', () => {
  it('resolves a diamond DAG in valid, deterministic topological order', () => {
    const graph: DepGraph = {
      nodes: [
        { id: 'app', deps: ['b', 'c'], isExtension: false },
        { id: 'b', deps: ['base'], isExtension: false },
        { id: 'c', deps: ['base'], isExtension: false },
        { id: 'base', deps: [], isExtension: false }
      ]
    };

    const res1 = resolveFromRoot(graph, 'app', false);
    const res2 = resolveFromRoot(graph, 'app', false);
    expect(res1).toEqual(res2);
    expect(res1.tag).toBe('Ok');
    if (res1.tag === 'Ok') {
      expect(res1.resolved).toEqual(['base', 'b', 'c', 'app']);
      expect(isValidTopoOrder(graph, res1.resolved)).toBe(true);
    }

    const all = resolveAllNodes(graph, false);
    expect(all.tag).toBe('Ok');
    if (all.tag === 'Ok') {
      expect(isValidTopoOrder(graph, all.resolved)).toBe(true);
      expect(all.resolved).toHaveLength(4);
    }
  });

  it('detects self-loops, 2-cycles, and multi-hop cycles with zero false negatives', () => {
    const selfLoop: DepGraph = {
      nodes: [{ id: 'a', deps: ['a'], isExtension: false }]
    };
    expect(resolveFromRoot(selfLoop, 'a', false)).toEqual({
      tag: 'Cycle',
      module: 'a',
      dependency: 'a'
    });
    expect(resolveAllNodes(selfLoop, false).tag).toBe('Cycle');

    const threeCycle: DepGraph = {
      nodes: [
        { id: 'root', deps: ['a'], isExtension: false },
        { id: 'a', deps: ['b'], isExtension: false },
        { id: 'b', deps: ['c'], isExtension: false },
        { id: 'c', deps: ['a'], isExtension: false }
      ]
    };
    expect(resolveFromRoot(threeCycle, 'root', false)).toEqual({
      tag: 'Cycle',
      module: 'c',
      dependency: 'a'
    });
    expect(resolveAllNodes(threeCycle, false).tag).toBe('Cycle');
  });

  it('reports missing dependencies when allowExternal is false and records them when true', () => {
    const graph: DepGraph = {
      nodes: [
        { id: 'app', deps: ['plpgsql', 'base'], isExtension: false },
        { id: 'base', deps: ['uuid-ossp'], isExtension: false }
      ]
    };

    expect(resolveFromRoot(graph, 'app', false)).toEqual({
      tag: 'Missing',
      name: 'plpgsql'
    });

    const withExt = resolveFromRoot(graph, 'app', true);
    expect(withExt).toEqual({
      tag: 'Ok',
      resolved: ['plpgsql', 'uuid-ossp', 'base', 'app'],
      external: ['plpgsql', 'uuid-ossp']
    });
  });

  it('preserves topological soundness under extension-first partitioning when extensions are independent', () => {
    const graph: DepGraph = {
      nodes: [
        { id: 'schemas/app', deps: ['extensions/citext'], isExtension: false },
        { id: 'tables/users', deps: ['schemas/app', 'extensions/uuid'], isExtension: false },
        { id: 'extensions/uuid', deps: [], isExtension: true },
        { id: 'extensions/citext', deps: ['extensions/uuid'], isExtension: true }
      ]
    };

    const all = resolveAllNodes(graph, false);
    expect(all.tag).toBe('Ok');
    if (all.tag === 'Ok') {
      expect(isValidTopoOrder(graph, all.resolved)).toBe(true);
      const partitioned = partitionExtensionsFirst(graph, all.resolved);
      expect(partitioned.slice(0, 2)).toEqual(['extensions/uuid', 'extensions/citext']);
      expect(partitioned.slice(2)).toEqual(['schemas/app', 'tables/users']);
      expect(isValidTopoOrder(graph, partitioned)).toBe(true);
    }
  });

  it('matches production resolveExtensionDependencies on randomized DAGs, externals, and cycles', () => {
    // Deterministic PRNG (LCG) for reproducible property testing
    let seed = 0x5eed1234;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };

    // 1. 40 random DAGs with optional external dependencies
    for (let trial = 0; trial < 40; trial++) {
      const n = 3 + nextInt(8);
      const names = Array.from({ length: n }, (_, i) => `m${i}`);
      const nodes = names.map((id, idx) => {
        const deps: string[] = [];
        for (let prev = 0; prev < idx; prev++) {
          if (nextInt(3) === 0) deps.push(names[prev]);
        }
        if (nextInt(4) === 0) deps.push(`ext_${nextInt(3)}`);
        return { id, deps, isExtension: false };
      });
      const graph: DepGraph = { nodes };
      const modules: Record<string, { requires: string[] }> = {};
      for (const node of nodes) {
        modules[node.id] = { requires: [...node.deps] };
      }

      const root = names[n - 1];
      const modelOut = resolveFromRoot(graph, root, true);
      const prodOut = resolveExtensionDependencies(root, modules);

      expect(modelOut.tag).toBe('Ok');
      if (modelOut.tag === 'Ok') {
        expect(prodOut.resolved).toEqual(modelOut.resolved);
        expect(prodOut.external).toEqual(modelOut.external);
        expect(isValidTopoOrder(graph, prodOut.resolved)).toBe(true);
      }
    }

    // 2. 15 random graphs with an injected cycle reachable from root
    for (let trial = 0; trial < 15; trial++) {
      const n = 3 + nextInt(5);
      const names = Array.from({ length: n }, (_, i) => `c${i}`);
      const nodes = names.map((id, idx) => ({
        id,
        deps: [names[(idx + 1) % n]],
        isExtension: false
      }));
      const graph: DepGraph = { nodes };
      const modules: Record<string, { requires: string[] }> = {};
      for (const node of nodes) {
        modules[node.id] = { requires: [...node.deps] };
      }

      const modelOut = resolveFromRoot(graph, names[0], true);
      expect(modelOut.tag).toBe('Cycle');
      expect(() => resolveExtensionDependencies(names[0], modules)).toThrow(/circular/i);
    }
  });
});
