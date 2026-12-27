# trustDevice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for trustDevice

## Usage

```typescript
const { mutate } = useTrustDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { deviceToken: '<String>' } });
```

## Examples

### Use useTrustDeviceMutation

```typescript
const { mutate, isPending } = useTrustDeviceMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { deviceToken: '<String>' } });
```
