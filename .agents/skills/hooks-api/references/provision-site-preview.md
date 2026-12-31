# provisionSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for provisionSitePreview

## Usage

```typescript
const { mutate } = useProvisionSitePreviewMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use useProvisionSitePreviewMutation

```typescript
const { mutate, isPending } = useProvisionSitePreviewMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { apex: '<String>', commitId: '<UUID>', name: '<String>', siteId: '<UUID>' } });
```
