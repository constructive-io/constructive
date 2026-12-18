# databaseImportDefinitions

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseImportDefinitions mutation

## Usage

```typescript
db.mutation.databaseImportDefinitions({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run databaseImportDefinitions

```typescript
const result = await db.mutation.databaseImportDefinitions({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } }, { select: { clientMutationId: true } }).execute();
```
