# filesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for FilesChunk data operations

## Usage

```typescript
useFilesChunksQuery({ selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, filesId: true, id: true, isPublic: true, langCode: true, metadata: true, searchScore: true, updatedAt: true } } })
useFilesChunkQuery({ id: '<UUID>', selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, filesId: true, id: true, isPublic: true, langCode: true, metadata: true, searchScore: true, updatedAt: true } } })
useUpdateFilesChunkMutation({ selection: { fields: { id: true } } })
useDeleteFilesChunkMutation({})
```

## Examples

### List all filesChunks

```typescript
const { data, isLoading } = useFilesChunksQuery({
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, filesId: true, id: true, isPublic: true, langCode: true, metadata: true, searchScore: true, updatedAt: true } },
});
```
