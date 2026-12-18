# platformInfraSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInfraSetManyAndCommit mutation

## Usage

```typescript
db.mutation.platformInfraSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformInfraSetManyAndCommit

```typescript
const result = await db.mutation.platformInfraSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
