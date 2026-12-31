# platformProvisionSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformProvisionSitePreview

## Usage

```typescript
const { mutate } = usePlatformProvisionSitePreviewMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformProvisionSitePreviewMutation

```typescript
const { mutate, isPending } = usePlatformProvisionSitePreviewMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } });
```
