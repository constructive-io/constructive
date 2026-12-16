# databaseGraphSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseGraphSetDataAtPath mutation

## Usage

```typescript
db.mutation.databaseGraphSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run databaseGraphSetDataAtPath

```typescript
const result = await db.mutation.databaseGraphSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
