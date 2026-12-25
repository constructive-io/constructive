# orgAgentResourceChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for OrgAgentResourceChunk data operations

## Usage

```typescript
useOrgAgentResourceChunksQuery({ selection: { fields: { body: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, metadata: true, orgAgentResourceId: true, searchScore: true, updatedAt: true } } })
useOrgAgentResourceChunkQuery({ id: '<UUID>', selection: { fields: { body: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, metadata: true, orgAgentResourceId: true, searchScore: true, updatedAt: true } } })
useCreateOrgAgentResourceChunkMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentResourceChunkMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentResourceChunkMutation({})
```

## Examples

### List all orgAgentResourceChunks

```typescript
const { data, isLoading } = useOrgAgentResourceChunksQuery({
  selection: { fields: { body: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, metadata: true, orgAgentResourceId: true, searchScore: true, updatedAt: true } },
});
```

### Create a orgAgentResourceChunk

```typescript
const { mutate } = useCreateOrgAgentResourceChunkMutation({
  selection: { fields: { id: true } },
});
mutate({ body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', entityId: '<UUID>', langCode: '<String>', metadata: '<JSON>', orgAgentResourceId: '<UUID>' });
```
