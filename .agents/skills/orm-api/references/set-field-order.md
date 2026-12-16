# setFieldOrder

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the setFieldOrder mutation

## Usage

```typescript
db.mutation.setFieldOrder({ input: { fieldIds: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run setFieldOrder

```typescript
const result = await db.mutation.setFieldOrder({ input: { fieldIds: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
