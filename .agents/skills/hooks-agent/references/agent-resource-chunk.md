# agentResourceChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for AgentResourceChunk data operations

## Usage

```typescript
useAgentResourceChunksQuery({ selection: { fields: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } } })
useAgentResourceChunkQuery({ id: '<UUID>', selection: { fields: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } } })
useCreateAgentResourceChunkMutation({ selection: { fields: { id: true } } })
useUpdateAgentResourceChunkMutation({ selection: { fields: { id: true } } })
useDeleteAgentResourceChunkMutation({})
```

## Examples

### List all agentResourceChunks

```typescript
const { data, isLoading } = useAgentResourceChunksQuery({
  selection: { fields: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});
```

### Create a agentResourceChunk

```typescript
const { mutate } = useCreateAgentResourceChunkMutation({
  selection: { fields: { id: true } },
});
mutate({ agentResourceId: '<UUID>', body: '<String>', chunkIndex: '<Int>', databaseId: '<UUID>', embedding: '<Vector>', langCode: '<String>', metadata: '<JSON>' });
```
