# platformMintSitePreviewToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformMintSitePreviewToken

## Usage

```typescript
const { mutate } = usePlatformMintSitePreviewTokenMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { siteId: '<UUID>', target: '<String>', targetKind: '<String>', ttlSeconds: '<Int>' } });
```

## Examples

### Use usePlatformMintSitePreviewTokenMutation

```typescript
const { mutate, isPending } = usePlatformMintSitePreviewTokenMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { siteId: '<UUID>', target: '<String>', targetKind: '<String>', ttlSeconds: '<Int>' } });
```
