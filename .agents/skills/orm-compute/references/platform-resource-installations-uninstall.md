# platformResourceInstallationsUninstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformResourceInstallationsUninstall mutation

## Usage

```typescript
db.mutation.platformResourceInstallationsUninstall({ input: { targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformResourceInstallationsUninstall

```typescript
const result = await db.mutation.platformResourceInstallationsUninstall({ input: { targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
