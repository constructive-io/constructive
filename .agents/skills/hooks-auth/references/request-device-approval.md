# requestDeviceApproval

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for requestDeviceApproval

## Usage

```typescript
const { mutate } = useRequestDeviceApprovalMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { deviceToken: '<String>', next: '<String>', userId: '<UUID>' } });
```

## Examples

### Use useRequestDeviceApprovalMutation

```typescript
const { mutate, isPending } = useRequestDeviceApprovalMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { deviceToken: '<String>', next: '<String>', userId: '<UUID>' } });
```
