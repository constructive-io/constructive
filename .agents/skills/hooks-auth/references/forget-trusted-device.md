# forgetTrustedDevice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for forgetTrustedDevice

## Usage

```typescript
const { mutate } = useForgetTrustedDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { deviceId: '<UUID>' } });
```

## Examples

### Use useForgetTrustedDeviceMutation

```typescript
const { mutate, isPending } = useForgetTrustedDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { deviceId: '<UUID>' } });
```
