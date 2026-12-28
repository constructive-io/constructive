# databaseImportDefinitions

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseImportDefinitions

## Usage

```typescript
const { mutate } = useDatabaseImportDefinitionsMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } });
```

## Examples

### Use useDatabaseImportDefinitionsMutation

```typescript
const { mutate, isPending } = useDatabaseImportDefinitionsMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } });
```
