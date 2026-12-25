# refreshAccessToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for refreshAccessToken

## Usage

```typescript
const { mutate } = useRefreshAccessTokenMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { token: '<String>' } });
```

## Examples

### Use useRefreshAccessTokenMutation

```typescript
const { mutate, isPending } = useRefreshAccessTokenMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { token: '<String>' } });
```
