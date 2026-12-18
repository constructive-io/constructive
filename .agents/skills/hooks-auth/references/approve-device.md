# approveDevice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for approveDevice

## Usage

```typescript
const { mutate } = useApproveDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { approvalToken: '<String>' } });
```

## Examples

### Use useApproveDeviceMutation

```typescript
const { mutate, isPending } = useApproveDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { approvalToken: '<String>' } });
```
