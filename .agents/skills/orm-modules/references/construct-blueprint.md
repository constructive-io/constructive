# constructBlueprint

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Requests a build of a blueprint: snapshots its definition into a pending blueprint_construction row, enqueues the blueprint:construct job that runs metaschema_private.construct_blueprint_run on it, and returns the construction id immediately. Poll the row: pending -> constructing -> constructed (table_map populated) or failed (error holds the coded error). schema_id is the default schema for tables without an explicit schema_name.

## Usage

```typescript
db.mutation.constructBlueprint({ input: { blueprintId: '<UUID>', schemaId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run constructBlueprint

```typescript
const result = await db.mutation.constructBlueprint({ input: { blueprintId: '<UUID>', schemaId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
