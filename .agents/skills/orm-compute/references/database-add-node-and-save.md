# databaseAddNodeAndSave

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseAddNodeAndSave mutation

## Usage

```typescript
db.mutation.databaseAddNodeAndSave({ input: '<DatabaseAddNodeAndSaveInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run databaseAddNodeAndSave

```typescript
const result = await db.mutation.databaseAddNodeAndSave({ input: '<DatabaseAddNodeAndSaveInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```
