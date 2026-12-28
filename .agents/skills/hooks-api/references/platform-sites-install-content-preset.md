# platformSitesInstallContentPreset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSitesInstallContentPreset

## Usage

```typescript
const { mutate } = usePlatformSitesInstallContentPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', presetKind: '<String>', presetSlug: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformSitesInstallContentPresetMutation

```typescript
const { mutate, isPending } = usePlatformSitesInstallContentPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', presetKind: '<String>', presetSlug: '<String>', siteId: '<UUID>' } });
```
