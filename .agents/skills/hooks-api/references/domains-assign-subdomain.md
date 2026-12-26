# domainsAssignSubdomain

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for domainsAssignSubdomain

## Usage

```typescript
const { mutate } = useDomainsAssignSubdomainMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } });
```

## Examples

### Use useDomainsAssignSubdomainMutation

```typescript
const { mutate, isPending } = useDomainsAssignSubdomainMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } });
```
