# databaseAddNode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseAddNode mutation

## Usage

```typescript
db.mutation.databaseAddNode({ input: '<DatabaseAddNodeInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run databaseAddNode

```typescript
const result = await db.mutation.databaseAddNode({ input: '<DatabaseAddNodeInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```
