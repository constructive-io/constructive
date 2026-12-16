# approveDevice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the approveDevice mutation

## Usage

```typescript
db.mutation.approveDevice({ input: { approvalToken: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run approveDevice

```typescript
const result = await db.mutation.approveDevice({ input: { approvalToken: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
