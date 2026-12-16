# importDefinitions

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for importDefinitions

## Usage

```typescript
const { mutate } = useImportDefinitionsMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } });
```

## Examples

### Use useImportDefinitionsMutation

```typescript
const { mutate, isPending } = useImportDefinitionsMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { contexts: '<String>', graphId: '<UUID>', sourceCommitId: '<UUID>', sourceScopeId: '<UUID>' } });
```
