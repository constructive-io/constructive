# orgAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Unified skills and knowledge resources for agent retrieval

## Usage

```typescript
useOrgAgentResourcesQuery({ selection: { fields: { archivedAt: true, body: true, bodyTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useOrgAgentResourceQuery({ id: '<UUID>', selection: { fields: { archivedAt: true, body: true, bodyTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateOrgAgentResourceMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentResourceMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentResourceMutation({})
```

## Examples

### List all orgAgentResources

```typescript
const { data, isLoading } = useOrgAgentResourcesQuery({
  selection: { fields: { archivedAt: true, body: true, bodyTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a orgAgentResource

```typescript
const { mutate } = useCreateOrgAgentResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ archivedAt: '<Datetime>', body: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```
