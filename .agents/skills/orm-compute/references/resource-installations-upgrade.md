# resourceInstallationsUpgrade

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the resourceInstallationsUpgrade mutation

## Usage

```typescript
db.mutation.resourceInstallationsUpgrade({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run resourceInstallationsUpgrade

```typescript
const result = await db.mutation.resourceInstallationsUpgrade({ input: { newParams: '<JSON>', targetInstallationId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
