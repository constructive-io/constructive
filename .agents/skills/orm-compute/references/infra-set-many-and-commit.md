# infraSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the infraSetManyAndCommit mutation

## Usage

```typescript
db.mutation.infraSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run infraSetManyAndCommit

```typescript
const result = await db.mutation.infraSetManyAndCommit({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
