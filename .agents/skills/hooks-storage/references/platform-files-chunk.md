# platformFilesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for PlatformFilesChunk data operations

## Usage

```typescript
usePlatformFilesChunksQuery({ selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, isPublic: true, langCode: true, metadata: true, platformFilesId: true, searchScore: true, updatedAt: true } } })
usePlatformFilesChunkQuery({ id: '<UUID>', selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, isPublic: true, langCode: true, metadata: true, platformFilesId: true, searchScore: true, updatedAt: true } } })
useUpdatePlatformFilesChunkMutation({ selection: { fields: { id: true } } })
useDeletePlatformFilesChunkMutation({})
```

## Examples

### List all platformFilesChunks

```typescript
const { data, isLoading } = usePlatformFilesChunksQuery({
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, isPublic: true, langCode: true, metadata: true, platformFilesId: true, searchScore: true, updatedAt: true } },
});
```
