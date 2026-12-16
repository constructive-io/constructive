# databaseGraphInitEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseGraphInitEmptyRepo mutation

## Usage

```typescript
db.mutation.databaseGraphInitEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run databaseGraphInitEmptyRepo

```typescript
const result = await db.mutation.databaseGraphInitEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
