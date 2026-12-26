# @constructive-io/tabular-import

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/tabular-import"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=packages%2Ftabular-import%2Fpackage.json"/></a>
</p>

Headless spreadsheet and CSV import engine for Postgres-backed Constructive APIs: parsing, column mapping, type coercion, multi-sheet and multi-table normalization, and batched inserts/upserts.

The package has no runtime dependencies. The host supplies parsed sheets or
delimited text, table metadata, and a write transport. It decides how to read
files, display issues, resolve links, authenticate, and execute GraphQL or other
requests.

Build the transport on a generated SDK or on `_meta` through
`@constructive-io/data`, never on hand-written GraphQL. See the
[`constructive-api-access`](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md)
and [`tabular-import`](https://github.com/constructive-io/constructive/blob/main/.agents/skills/tabular-import/SKILL.md)
skills.

## Plan a single table

```ts
import {
  mappingProblems, matchColumns, planRows, readCsv, writeRows
} from '@constructive-io/tabular-import';

const csv = readCsv(text);
const choice = {
  table: table.name,
  mapping: matchColumns(csv.header, table.fields),
  dateOrder: 'mdy' as const
};
const issues = mappingProblems(choice.mapping, table);
if (issues.length) throw new Error(issues.join('\n'));

const rows = planRows(csv, table, choice);
const result = await writeRows(transport, table, rows);
```

- `readCsv` detects CSV, TSV, semicolon and pipe formats and throws on an
  unclosed quote or no data rows. `readDelimitedTable` also accepts an explicit
  delimiter and reports an unclosed quote without throwing. Source row numbers
  count records, including blank lines, rather than the line breaks inside a
  quoted cell. Hosts can use `CSV_MAX_BYTES` and `CSV_MAX_ROWS` to enforce upload limits.
- `parseValue` returns typed values or a validation error. Decimals and bigints
  stay strings to preserve precision. `dateOrderOf` identifies dates to review;
  datetimes without an offset use the host's local time zone.
- `distinctLinkValues` supplies lookup inputs. Pass the resulting `LinkIndex`
  to `planRows` or `proposalView` to resolve link labels to keys and report
  missing or ambiguous matches.
- `proposeColumns`, `tidyNewTable`, `newTableProblem` and `newImportTable` help
  plan a new table without creating it. `writeCsv` adds a UTF-8 BOM and protects
  formula-like text by default; `errorReportCsv` uses those defaults for failed rows.

## Write batches

Implement `BulkWriteTransport.createOne` and whichever optional methods the
backend supports. Transport methods reject for errors. Supply
`classifyError` when the default HTTP, GraphQL and database error classification
does not match the transport.

- **Fail** (default) reports duplicate rows as errors. A rejected, atomic
  batch with a row error falls back to individual writes.
- **Skip** uses `bulkCreate` with `IGNORE` when a unique constraint is known.
  Return `affectedCount` in this case so inserts and skips can be distinguished.
  The row fallback skips existing matches or duplicate-key refusals.
- **Upsert** requires `matchKey.columns` and uses either `bulkUpsert` with an
  explicit or metadata-matched constraint or `findByMatchKey` plus `updateOne`.
  Only provided non-key, non-owner columns are updated. Pass `updateColumns`
  to restrict the update further. If bulk upsert reports only a total, the
  confirmed count is reported in `updated` (it may include inserts). An adapter
  that knows the split can return `addedCount` and `updatedCount`.

The writer batches by row count and estimated UTF-8 size, retries rate limits
with backoff, and stops on fatal or unconfirmed outcomes. Aborting stops new
writes, not requests already in flight. Check `failures`, `notSent` and
`stopReason` before retrying; an unconfirmed write might already have committed.

## Normalize multiple sheets or tables

Use `planWorkbookImport` to propose joins across named parsed sheets or a
series of `file:profile_table` artifact data payloads. It combines key names,
parent uniqueness and observed value overlap, then returns parent-first
stages or a cycle issue. Review the inferred joins and their match ratios.
Artifact-based plans are marked `previewOnly` because metadata, preview
rows and top values can be incomplete or shortened. Supply the original
parsed sheets before planning a write.

Call `planNormalizedImport` with named `{ name, csv }` sheets and
`SheetTableMapping` entries. Use `foreignKeys` on each mapping or supply
global `ForeignKeyEdge` entries. Stages are returned parents first. The planner
checks references against valid planned parents and an optional
`existingKeys` map (table → column → set of values). For composite references
use `compositeColumns` and supply any existing tuples in `existingRows`
(table → rows), not as independent column values.

For a denormalized sheet, `inferNormalization` proposes parent tables and
reports missing or conflicting source cells. Review its `input` before
passing it to `planNormalizedImport`, or call `planInferredNormalization`
to infer and plan in one step. To define your own extraction, supply
`extractions` with a source sheet, target
table, natural-key columns and a destination-column-to-source-header mapping.
Provide extraction-only table metadata in `tables` for typed coercion;
otherwise all projected fields use text. Repeated keys can keep the first
row, keep the last, or report differing values as an error (the default).
Review `issues` and `ready` before writing any stage. Planning does not
create tables, write rows, or generate and substitute parent IDs.

## Execute a workbook and roll it back

`executeWorkbookPlan` writes the stages of a plan parents first. Give it one
`ImportRunTransport` per table: `createOne` resolves to the new primary key,
`bulkCreate` also returns the `ids` it inserted in request order,
`findByMatchKey` looks rows up by any of the given columns, and `deleteOne`
resolves when the row is already gone. `readRow` and `updateOne` are needed to
update rows.

```ts
const run = await executeWorkbookPlan(plan, (table) => transports[table], {
  tables: { customers: { duplicateMode: 'upsert', matchKey: { columns: ['code'] } } },
  createMissingParents: ['customers'],
  parentTables: [customerTable]
});
await save(run.manifest);
// later
const undo = await rollbackImportRun(run.manifest, (table) => transports[table]);
```

- A reference is matched to this run's parent rows, then to existing rows
  through `findByMatchKey`. For a single-column key the parent's primary key
  replaces the sheet value in that column; declare such a column as a `link`
  field so the sheet can hold a natural key. A composite key keeps its values.
  Set `idColumn` on the foreign-key edge to choose the column that receives the
  primary key, which then needs no sheet column, or `null` to keep the values.
  A numeric column that cannot hold the parent's id keeps its sheet value.
- `createMissingParents` creates an absent parent from its key values. A parent
  with other required fields, or whose own row failed, is not created.
  `parentTables` describes parents that are not part of the plan.
- Failed rows are reported per table with their source sheet, and the run goes
  on. A fatal or unconfirmed write stops it. Nothing is rolled back by itself.
  Plans with cycle, mapping or extraction-conflict issues, and `previewOnly`
  plans, are refused.
- The `ImportRunManifest` is plain JSON: the created ids and the rows as they
  were before each update, per table. For one table, `executeImportRun` wraps
  `writeRows` and returns the same manifest. Tracked upserts read and update row
  by row, not through `bulkUpsert`.
- `rollbackImportRun` works children first, restoring updated columns and
  deleting created rows. If a table cannot be fully undone it leaves the parent
  tables alone; retry with `remaining`. Restoring overwrites later edits to the
  same columns. Writes counted as `unconfirmed` have no known id and must be
  checked by hand, so `complete` stays false and their parents are kept. After
  checking, set `unconfirmed` to 0 in `remaining` and retry.

## Preview duplicate handling

Pass planned `rows` or `{ csv, table, choice, links? }` to
`previewDuplicates` along with the match key, duplicate mode and an async
`lookupExisting` function. The lookup receives distinct keys and returns
one existing row or `null` per key in the same order. Return the current
values for every field you want to diff. The preview counts inserts, updates,
skips and failures; later duplicates see earlier changes in the same file.
An upsert with writable columns counts as an update even when its diff is
empty. With no writable columns it skips, like the writer. The preview
predicts an insert for a missing nullable key in fail or skip mode, assuming
the target uses ordinary SQL NULL uniqueness semantics; upsert requires
a complete key. The preview does not simulate unrelated constraints or
changes made after the lookup.
