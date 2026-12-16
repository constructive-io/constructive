# initEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the initEmptyRepo mutation

## Usage

```typescript
db.mutation.initEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run initEmptyRepo

```typescript
const result = await db.mutation.initEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
