# platformFilesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language

## Usage

```typescript
usePlatformFilesArtifactsQuery({ selection: { fields: { actorId: true, content: true, createdAt: true, data: true, error: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, platformFilesId: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } } })
usePlatformFilesArtifactQuery({ id: '<UUID>', selection: { fields: { actorId: true, content: true, createdAt: true, data: true, error: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, platformFilesId: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } } })
useUpdatePlatformFilesArtifactMutation({ selection: { fields: { id: true } } })
useDeletePlatformFilesArtifactMutation({})
```

## Examples

### List all platformFilesArtifacts

```typescript
const { data, isLoading } = usePlatformFilesArtifactsQuery({
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, error: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, platformFilesId: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});
```
