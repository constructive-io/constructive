import type { PgCodec, RelatedTableMeta, TableMeta } from './types';

interface DerivedFromTag {
  kind: string;
  table: string;
  schema: string;
}

/**
 * Read a companion table's `@derivedFrom` smart tag.
 *
 * constructive-db stamps it from `metaschema_public.derives`, the record of
 * which table a companion (history, translations, chunks, realtime
 * subscribers) belongs to, as `{ kind, table, schema }`. A table without the
 * tag is a primary table.
 */
function readDerivedFromTag(codec: PgCodec): DerivedFromTag | null {
  const raw = (codec as any).extensions?.tags?.derivedFrom;
  if (raw == null) return null;

  let parsed: any = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  const { kind, table, schema } = parsed ?? {};
  if (typeof kind !== 'string' || typeof table !== 'string' || typeof schema !== 'string') {
    throw new Error(
      `@derivedFrom tag on codec "${codec.name}" must be {kind, table, schema}, got ${JSON.stringify(raw)}`
    );
  }
  return { kind, table, schema };
}

function relatedTable(kind: string, meta: TableMeta): RelatedTableMeta {
  return { kind, name: meta.name, tableName: meta.tableName, schemaName: meta.schemaName };
}

/**
 * Link every companion to the table it derives from: `derivedFrom` on the
 * companion, and the inverse `companions` on the source, so the link is read
 * once and reported from both sides. A link to a table this API does not
 * expose is left out.
 */
export function linkCompanionTables(built: { codec: PgCodec; meta: TableMeta }[]): void {
  const sqlKey = (schema: string, table: string) => JSON.stringify([schema, table]);
  const bySqlName = new Map<string, TableMeta>();
  for (const { meta } of built) {
    bySqlName.set(sqlKey(meta.schemaName, meta.tableName), meta);
  }

  for (const { codec, meta } of built) {
    const tag = readDerivedFromTag(codec);
    if (!tag) continue;
    const source = bySqlName.get(sqlKey(tag.schema, tag.table));
    if (!source) continue;
    meta.derivedFrom = relatedTable(tag.kind, source);
    source.companions.push(relatedTable(tag.kind, meta));
  }
}
