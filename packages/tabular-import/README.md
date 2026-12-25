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

Call `planNormalizedImport` with named `{ name, csv }` sheets and
`SheetTableMapping` entries. Use `foreignKeys` on each mapping or supply
global `ForeignKeyEdge` entries. Stages are returned parents first. The planner
checks references against valid planned parents and an optional
`existingKeys` map (table → column → set of values).

For a denormalized sheet, supply `extractions` with a source sheet, target
table, natural-key columns and a destination-column-to-source-header mapping.
Provide extraction-only table metadata in `tables` for typed coercion;
otherwise all projected fields use text. Repeated keys can keep the first
row, keep the last, or report differing values as an error (the default).
Review `issues` and `ready` before writing any stage. Planning does not
create tables, write rows, or generate and substitute parent IDs.
