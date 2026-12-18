# databaseGraphSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseGraphSetManyAndCommit mutation

## Usage

```typescript
db.mutation.databaseGraphSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run databaseGraphSetManyAndCommit

```typescript
const result = await db.mutation.databaseGraphSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
