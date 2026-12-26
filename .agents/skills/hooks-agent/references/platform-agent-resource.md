# platformAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Unified skills and knowledge resources for agent retrieval

## Usage

```typescript
usePlatformAgentResourcesQuery({ selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
usePlatformAgentResourceQuery({ id: '<UUID>', selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreatePlatformAgentResourceMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentResourceMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentResourceMutation({})
```

## Examples

### List all platformAgentResources

```typescript
const { data, isLoading } = usePlatformAgentResourcesQuery({
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a platformAgentResource

```typescript
const { mutate } = useCreatePlatformAgentResourceMutation({
  selection: { fields: { id: true } },
});
mutate({ allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```
