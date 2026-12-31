---
name: graphile-bulk-mutations
description: "Opt tables into bulk GraphQL mutations (`bulkCreate*`, `bulkUpsert*`, `bulkUpdate*`, `bulkDelete*`) and handle duplicate/conflict modes (`onConflict: IGNORE` to keep existing, `bulkUpsert*` with `constraint` + `updateColumns` to overwrite mapped fields) via `graphile-bulk-mutations` and `DataBulk`. Use when enabling bulk imports, choosing match keys / conflict resolution, or debugging missing bulk mutations or column-grant errors."
compatibility: PostGraphile v5, graphile-bulk-mutations, constructive-db DataBulk
metadata:
  author: constructive-io
  version: "1.0.0"
---

# Bulk mutations (`graphile-bulk-mutations`)

For Constructive API work, follow the [endpoint discovery, storage, and CORS rules](../constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

Source: `graphile/graphile-bulk-mutations/src/` (`BulkMutationPreset`).

## Opt-in requirements (off by default)

Bulk mutations are disabled unless **both** are set:

1. **Database setting:** `enableBulk: true` in `database_settings` (when creating a new `database_settings` row, also pass `enableLlm: true`).
2. **Table behavior:** attach the `DataBulk` blueprint node (dispatched by `metaschema_generators.data_bulk`) or add table smart tags (`@behavior +bulkInsert +bulkUpsert +bulkUpdate +bulkDelete`).
   - `DataBulk` defaults to `{ insert: true, upsert: false, update: false, delete: false }`.
   - `DataBulk` is add-only and preserves existing behaviors; revoke with `deleteTableBehavior`.

## Generated mutations (call via generated SDK / CLI)

Call bulk mutations through the generated SDK, React hooks or CLI, never hand-written GraphQL. For dynamic schemas see [`constructive-api-access`](../constructive-api-access/SKILL.md); for file imports see [`tabular-import`](../tabular-import/SKILL.md).

The constraint enum values are derived from table and column names (`<TABLE>_PKEY`, `<TABLE>_<COLUMNS>_KEY`), not from the PostgreSQL constraint names.

| Behavior tag | Generated mutation | Purpose |
|---|---|---|
| `+bulkInsert` | `bulkCreate<Plural>` | Insert batch; optional `onConflict: { constraint, action: IGNORE }` to **keep existing** (skip duplicates) |
| `+bulkUpsert` | `bulkUpsert<Plural>` | Insert or update on conflict (`INSERT ... ON CONFLICT (<constraint>) DO UPDATE SET ...`) |
| `+bulkUpdate` | `bulkUpdate<Plural>` | Update rows matching a `where` filter with a `patch` |
| `+bulkDelete` | `bulkDelete<Plural>` | Delete rows matching a `where` filter |

## Match keys & duplicate handling

For every primary key and unique constraint on a table (e.g. `id`, unique `email`, composite uniques), the plugin generates `<Table>UniqueConstraint` and `<Table>Column` enums:

- **Fail on duplicates:** `bulkCreate<Plural>` without `onConflict`.
- **Keep existing (skip duplicates):** `bulkCreate<Plural>` with `onConflict: { constraint: <UNIQUE_CONSTRAINT>, action: IGNORE }`.
- **Overwrite mapped columns:** `bulkUpsert<Plural>` with `onConflict: { constraint: <UNIQUE_CONSTRAINT>, updateColumns: [...] }`.
  - Pass `updateColumns` explicitly when importing a subset of columns so unmapped columns keep their existing values.
  - If `updateColumns` is omitted, each conflicting row updates only the updatable non-key columns it provides.

## Column-level grants & limits

- Row inputs include only columns matching `attribute:insert`; `<Table>Column` includes only columns matching `attribute:update`.
- `INSERT` target lists name only columns present in at least one row so omitted ungranted columns do not fail with `permission denied`.
- `returning` uses `RETURNING <pk>` plus a follow-up `SELECT` filtered to columns the request role may `SELECT`.
- Default max batch size is `bulkMaxRows = 1000` rows per call (further split internally to stay under PostgreSQL's 65,535 bind-parameter limit).
