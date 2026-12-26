# filesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language

## Usage

```typescript
useFilesArtifactsQuery({ selection: { fields: { actorId: true, content: true, createdAt: true, data: true, databaseId: true, error: true, filesId: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } } })
useFilesArtifactQuery({ id: '<UUID>', selection: { fields: { actorId: true, content: true, createdAt: true, data: true, databaseId: true, error: true, filesId: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } } })
useUpdateFilesArtifactMutation({ selection: { fields: { id: true } } })
useDeleteFilesArtifactMutation({})
```

## Examples

### List all filesArtifacts

```typescript
const { data, isLoading } = useFilesArtifactsQuery({
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, databaseId: true, error: true, filesId: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});
```
