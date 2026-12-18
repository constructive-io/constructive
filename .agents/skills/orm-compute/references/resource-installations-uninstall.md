# resourceInstallationsUninstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the resourceInstallationsUninstall mutation

## Usage

```typescript
db.mutation.resourceInstallationsUninstall({ input: { targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run resourceInstallationsUninstall

```typescript
const result = await db.mutation.resourceInstallationsUninstall({ input: { targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
