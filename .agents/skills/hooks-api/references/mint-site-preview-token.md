# mintSitePreviewToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for mintSitePreviewToken

## Usage

```typescript
const { mutate } = useMintSitePreviewTokenMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { siteId: '<UUID>', target: '<String>', targetKind: '<String>', ttlSeconds: '<Int>' } });
```

## Examples

### Use useMintSitePreviewTokenMutation

```typescript
const { mutate, isPending } = useMintSitePreviewTokenMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { siteId: '<UUID>', target: '<String>', targetKind: '<String>', ttlSeconds: '<Int>' } });
```
