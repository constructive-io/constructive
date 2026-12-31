# orgAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Unified skills and knowledge resources for agent retrieval

## Usage

```typescript
useOrgAgentResourcesQuery({ selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useOrgAgentResourceQuery({ id: '<UUID>', selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateOrgAgentResourceMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentResourceMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentResourceMutation({})
```

## Examples

### List all orgAgentResources

```typescript
const { data, isLoading } = useOrgAgentResourcesQuery({
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a orgAgentResource

```typescript
const { mutate } = useCreateOrgAgentResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```
