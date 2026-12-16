# platformResourceInstallationsUpgrade

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformResourceInstallationsUpgrade mutation

## Usage

```typescript
db.mutation.platformResourceInstallationsUpgrade({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformResourceInstallationsUpgrade

```typescript
const result = await db.mutation.platformResourceInstallationsUpgrade({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
