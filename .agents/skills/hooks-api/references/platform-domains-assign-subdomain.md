# platformDomainsAssignSubdomain

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformDomainsAssignSubdomain

## Usage

```typescript
const { mutate } = usePlatformDomainsAssignSubdomainMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } });
```

## Examples

### Use usePlatformDomainsAssignSubdomainMutation

```typescript
const { mutate, isPending } = usePlatformDomainsAssignSubdomainMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } });
```
