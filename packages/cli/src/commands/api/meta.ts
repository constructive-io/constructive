import { assertMetaQuery, assessMetaCapabilities, buildMetaDocument, type MetaQuery, metaTablesOf } from '@constructive-io/data';
import { Kind, parse, print, visit } from 'graphql';

import { send, type Target } from './target';

const NEEDED = ['name', 'tableName', 'query'];

// `tableName` is an optional part of `_meta`. It is taken as present rather than probed for: an app may turn
// `__type` off while still serving `_meta`.
const { capabilities } = assessMetaCapabilities({ metaTable: { name: 'MetaTable', fields: [{ name: 'tableName' }] } });

/** The shared `_meta` document, cut to what is read here, so a server that lacks another part of a table still answers. */
const TABLES_DOCUMENT = print(visit(parse(String(buildMetaDocument(capabilities))), {
  Document: (node) => ({ ...node, definitions: node.definitions.filter((definition) => definition.kind === Kind.OPERATION_DEFINITION) }),
  Field(node) {
    if (node.name.value !== 'tables') return undefined;
    const selections = node.selectionSet.selections.filter((selection) => selection.kind === Kind.FIELD && NEEDED.includes(selection.name.value));
    return { ...node, selectionSet: { ...node.selectionSet, selections } };
  }
}));

/** The tables of a Constructive API that have one of `rootFields`, by its `_meta`; none when it cannot say. */
export async function tablesWithRootFields(target: Target, rootFields: ReadonlySet<string>): Promise<string[]> {
  try {
    const meta = (await send(target, { query: TABLES_DOCUMENT }, `Reading the tables of ${target.endpoint}`, () => [])) as MetaQuery;
    assertMetaQuery(meta);
    return metaTablesOf(meta)
      .filter((table) => Object.values(table.query ?? {}).some((name) => name !== null && rootFields.has(name)))
      .flatMap((table) => (table.tableName ? [table.tableName] : []));
  } catch {
    return [];
  }
}
