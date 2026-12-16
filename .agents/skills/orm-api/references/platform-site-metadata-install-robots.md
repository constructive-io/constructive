# platformSiteMetadataInstallRobots

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformSiteMetadataInstallRobots mutation

## Usage

```typescript
db.mutation.platformSiteMetadataInstallRobots({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformSiteMetadataInstallRobots

```typescript
const result = await db.mutation.platformSiteMetadataInstallRobots({ input: { entityId: '<UUID>', robotsPreset: '<String>', siteId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
