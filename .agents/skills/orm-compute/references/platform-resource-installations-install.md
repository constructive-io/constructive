# platformResourceInstallationsInstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformResourceInstallationsInstall mutation

## Usage

```typescript
db.mutation.platformResourceInstallationsInstall({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformResourceInstallationsInstall

```typescript
const result = await db.mutation.platformResourceInstallationsInstall({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
