# requestCrossOriginToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for requestCrossOriginToken

## Usage

```typescript
const { mutate } = useRequestCrossOriginTokenMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { email: '<String>', origin: '<Origin>', password: '<String>', rememberMe: '<Boolean>' } });
```

## Examples

### Use useRequestCrossOriginTokenMutation

```typescript
const { mutate, isPending } = useRequestCrossOriginTokenMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { email: '<String>', origin: '<Origin>', password: '<String>', rememberMe: '<Boolean>' } });
```
