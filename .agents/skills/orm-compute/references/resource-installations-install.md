# resourceInstallationsInstall

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the resourceInstallationsInstall mutation

## Usage

```typescript
db.mutation.resourceInstallationsInstall({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run resourceInstallationsInstall

```typescript
const result = await db.mutation.resourceInstallationsInstall({ input: { definitionIds: '<UUID>', name: '<String>', namespaceId: '<UUID>', newParams: '<JSON>', slug: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
