# platformSiteMetadataInstallRobots

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSiteMetadataInstallRobots

## Usage

```typescript
const { mutate } = usePlatformSiteMetadataInstallRobotsMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use usePlatformSiteMetadataInstallRobotsMutation

```typescript
const { mutate, isPending } = usePlatformSiteMetadataInstallRobotsMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } });
```
