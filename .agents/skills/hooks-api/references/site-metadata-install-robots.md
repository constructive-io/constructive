# siteMetadataInstallRobots

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for siteMetadataInstallRobots

## Usage

```typescript
const { mutate } = useSiteMetadataInstallRobotsMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } });
```

## Examples

### Use useSiteMetadataInstallRobotsMutation

```typescript
const { mutate, isPending } = useSiteMetadataInstallRobotsMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } });
```
