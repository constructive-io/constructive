# siteMetadataInstallRobots

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the siteMetadataInstallRobots mutation

## Usage

```typescript
db.mutation.siteMetadataInstallRobots({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run siteMetadataInstallRobots

```typescript
const result = await db.mutation.siteMetadataInstallRobots({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
