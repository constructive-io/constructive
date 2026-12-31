# machinesEnroll

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for machinesEnroll

## Usage

```typescript
const { mutate } = useMachinesEnrollMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', isShared: '<Boolean>', label: '<String>', relayUrl: '<String>', tokenHash: '<String>' } });
```

## Examples

### Use useMachinesEnrollMutation

```typescript
const { mutate, isPending } = useMachinesEnrollMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', isShared: '<Boolean>', label: '<String>', relayUrl: '<String>', tokenHash: '<String>' } });
```
