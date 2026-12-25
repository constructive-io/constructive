import {
  assertMetaQuery,
  assessMetaCapabilities,
  buildMetaDocument,
  META_CAPABILITY_INTROSPECTION_DOCUMENT,
  type MetaCapabilityIntrospectionQuery,
  type MetaQuery,
  metaTablesOf
} from '@constructive-io/data';

import { send, type Target } from './target';

/** The tables of a Constructive API that have one of `rootFields`, by its `_meta`; none when it cannot say. */
export async function tablesWithRootFields(target: Target, rootFields: ReadonlySet<string>): Promise<string[]> {
  const read = (query: string) => send(target, { query }, `Reading the tables of ${target.endpoint}`, () => []);
  try {
    const { capabilities } = assessMetaCapabilities((await read(String(META_CAPABILITY_INTROSPECTION_DOCUMENT))) as MetaCapabilityIntrospectionQuery);
    const meta = (await read(String(buildMetaDocument(capabilities)))) as MetaQuery;
    assertMetaQuery(meta);
    return metaTablesOf(meta)
      .filter((table) => Object.values(table.query ?? {}).some((name) => name !== null && rootFields.has(name)))
      .flatMap((table) => (table.tableName ? [table.tableName] : []));
  } catch {
    return [];
  }
}
