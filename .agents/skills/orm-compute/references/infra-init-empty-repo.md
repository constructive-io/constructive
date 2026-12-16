# infraInitEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the infraInitEmptyRepo mutation

## Usage

```typescript
db.mutation.infraInitEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run infraInitEmptyRepo

```typescript
const result = await db.mutation.infraInitEmptyRepo({ input: { sId: '<UUID>', storeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
