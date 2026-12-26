---
name: tabular-import
description: "Import CSV or spreadsheet data into Constructive tables with `@constructive-io/tabular-import`: column mapping, type coercion, multi-sheet joins, normalizing a flat sheet into parent and child tables, dry-run duplicate previews, and bulk create/upsert. Use when building or debugging any import, sync or bulk-load flow. Do not write your own CSV parser, batching or retry loop."
compatibility: "@constructive-io/tabular-import, graphile-bulk-mutations"
metadata:
  author: constructive-io
  version: "1.0.0"
---

# Tabular import

For Constructive API work, follow the [endpoint discovery, storage, and CORS rules](../constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

Source and full API: [`packages/tabular-import`](../../../packages/tabular-import/README.md).

The package is headless with no runtime dependencies. It plans and batches; the
host reads files, supplies table metadata (`ImportTable`), authenticates and
sends requests through a `BulkWriteTransport`. Build that transport on one of the
two lanes in [`constructive-api-access`](../constructive-api-access/SKILL.md).

## Flow: plan, preview, write

| Step | Functions | Writes? |
|---|---|---|
| Parse | `readCsv`, `readDelimitedTable` | No |
| Map and coerce | `matchColumns`, `mappingProblems`, `planRows`, `distinctLinkValues` | No |
| Create-table proposal | `proposeColumns`, `tidyNewTable`, `newTableProblem`, `newImportTable` | No |
| Multiple sheets | `planWorkbookImport`, `planNormalizedImport` | No |
| Flat sheet to parent/child | `inferNormalization`, `planInferredNormalization` | No |
| Dry run | `previewDuplicates` | No |
| Write | `writeRows` | Yes |
| Write with undo | `executeImportRun`, `executeWorkbookPlan` | Yes |
| Undo | `rollbackImportRun` | Yes |
| Report failures | `errorReportCsv` | No |

Run the dry run and have the user (or caller) accept it before writing whenever
the duplicate mode or the inferred structure could change existing data.

## Multiple sheets and normalization

- `planWorkbookImport` proposes joins between sheets and returns parent-first
  stages or a cycle issue. Review the joins and match ratios. Plans built from
  `file:profile_table` artifacts are `previewOnly`; re-plan from the parsed
  sheets before writing.
- `planNormalizedImport` takes explicit `SheetTableMapping`s and foreign keys.
  Use `compositeColumns` and `existingRows` for composite references.
- `inferNormalization` splits a denormalized sheet into proposed parent tables
  and lists missing or conflicting cells. Review its `input` before using it.
- Check `issues` and `ready` before writing anything, then write stages in the
  returned order.
- Planning never creates tables, writes rows or substitutes generated parent
  IDs. `executeWorkbookPlan` writes the stages and resolves parent IDs; the
  host creates any new tables first.
- Keep the returned `ImportRunManifest` so `rollbackImportRun` can undo the run.
  See the README for the `ImportRunTransport` contract.

## Duplicate modes

| `duplicateMode` | Behavior | Needs |
|---|---|---|
| `fail` (default) | Duplicates are reported as errors | `createOne`; `bulkCreate` if available |
| `skip` | Keeps existing rows | `matchKey`, plus `bulkCreate` with a constraint or `findByMatchKey` |
| `upsert` | Updates provided non-key, non-owner columns | `matchKey.columns`, plus `bulkUpsert` with a constraint or `findByMatchKey` + `updateOne` |

Pass `updateColumns` to narrow an upsert. `writeRows` handles batching,
rate-limit retries, row-level fallback and aborts. Before retrying a run, check
`failures`, `notSent` and `stopReason`: an unconfirmed write may have committed.

`previewDuplicates` takes the same match key and mode plus a `lookupExisting`
function returning one row or `null` per key, in order. It does not simulate
other constraints or later changes.

## Bulk create and upsert

Tables must opt in, see
[`graphile-bulk-mutations`](../graphile-bulk-mutations/SKILL.md). The generated
ORM then has `bulkCreate` and `bulkUpsert`:

```ts
await db.contact
  .bulkUpsert({
    data: values,
    onConflict: { constraint: 'CONTACT_EMAIL_KEY', updateColumns: ['FIRST_NAME'] },
    select: { id: true }
  })
  .execute();
```

Wiring this into a transport:

- `constraint` and `updateColumns` are GraphQL enum values, not database names.
  Constraints are `<TABLE>_PKEY` or `<TABLE>_<COLUMNS>_KEY`; columns are
  CONSTANT_CASE. Pass the enum value as `matchKey.constraint`, and convert the
  field names that `writeRows` puts in `onConflict.updateColumns`.
- `skip` is `bulkCreate` with `onConflict: { constraint, action: 'IGNORE' }`.
- Return `affectedCount` from `bulkCreate` and `bulkUpsert`, and throw on errors
  (`.execute()` returns `ok: false` instead of throwing).
- The server accepts 1000 rows per call by default; `writeRows` sends 200.
- Tables without bulk mutations still import: leave the bulk methods out and
  `writeRows` falls back to single-row calls.

In the dynamic lane, `@constructive-io/data` builds single-row documents
(`buildCreateDocument`, `buildUpdateDocument`) but no bulk documents. Use the
single-row methods, or a bulk adapter your host already provides. Do not
hand-write bulk mutations.
