# sitesInstallContentPreset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sitesInstallContentPreset

## Usage

```typescript
const { mutate } = useSitesInstallContentPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', presetKind: '<String>', presetSlug: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use useSitesInstallContentPresetMutation

```typescript
const { mutate, isPending } = useSitesInstallContentPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', presetKind: '<String>', presetSlug: '<String>', siteId: '<UUID>' } });
```
