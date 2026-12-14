export const WORKS_FOR = 'http://schema.org/worksFor';
export const MAX_DEPTH = 4;
export const MAX_NODES = 50;
export const DIRECTIONS = ['outgoing', 'incoming', 'both'] as const;

export type Direction = typeof DIRECTIONS[number];
export type ResourceType = 'Person' | 'Organization';

export interface NeighborhoodRequest {
  root: string;
  predicate: string;
  direction: string;
  depth: number;
}

export interface NeighborhoodRow {
  iri: string;
  kind: ResourceType;
  name: string;
  works_for: string[];
  truncated: boolean;
}

export class InvalidNeighborhoodError extends Error {}

const sql = `
WITH RECURSIVE
edges AS MATERIALIZED (
  SELECT source_iri, target_iri
  FROM semantic_crm.edges
  WHERE predicate = $4
),
arcs AS (
  SELECT source_iri, target_iri FROM edges WHERE $3 IN ('outgoing', 'both')
  UNION ALL
  SELECT target_iri, source_iri FROM edges WHERE $3 IN ('incoming', 'both')
),
walk(iri, depth) AS (
  SELECT iri, 0 FROM semantic_crm.nodes WHERE iri = $1
  UNION
  SELECT a.target_iri, w.depth + 1
  FROM walk AS w
  JOIN arcs AS a ON a.source_iri = w.iri
  WHERE w.depth < $2
),
ranked AS (
  SELECT iri, min(depth) AS depth
  FROM walk
  GROUP BY iri
  ORDER BY depth, iri
  LIMIT $5 + 1
),
selected AS (
  SELECT iri, depth FROM ranked ORDER BY depth, iri LIMIT $5
)
SELECT n.iri, n.kind, n.name,
  ARRAY(
    SELECT e.target_iri FROM edges AS e
    JOIN selected AS target ON target.iri = e.target_iri
    WHERE e.source_iri = n.iri
    ORDER BY e.target_iri
  ) AS works_for,
  (SELECT count(*) > $5 FROM ranked) AS truncated
FROM selected AS hit
JOIN semantic_crm.nodes AS n ON n.iri = hit.iri
ORDER BY hit.depth, n.iri
`.trim();

export function compileNeighborhood({ root, predicate, direction, depth }: NeighborhoodRequest) {
  if (!/^[a-z][a-z0-9+.-]*:[^\s\x00-\x1f\x7f]+$/i.test(root) || root.length > 512) {
    throw new InvalidNeighborhoodError('Root must be an absolute IRI of at most 512 characters.');
  }
  if (predicate !== WORKS_FOR && predicate !== 'https://schema.org/worksFor') {
    throw new InvalidNeighborhoodError('Only schema.org/worksFor is supported.');
  }
  if (!DIRECTIONS.some(value => value === direction)) {
    throw new InvalidNeighborhoodError('Direction must be outgoing, incoming, or both.');
  }
  if (!Number.isInteger(depth) || depth < 0 || depth > MAX_DEPTH) {
    throw new InvalidNeighborhoodError(`Depth must be an integer from 0 to ${MAX_DEPTH}.`);
  }

  return { text: sql, values: [root, depth, direction, WORKS_FOR, MAX_NODES] };
}

export function toJsonLd(rows: readonly NeighborhoodRow[]) {
  return {
    '@context': {
      '@vocab': 'http://schema.org/',
      worksFor: { '@type': '@id' },
    },
    '@graph': rows.map(({ iri, kind, name, works_for }) => ({
      '@id': iri,
      '@type': kind,
      name,
      ...(works_for.length === 0 ? {} : { worksFor: works_for }),
    })),
  };
}
