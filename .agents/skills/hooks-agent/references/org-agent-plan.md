# orgAgentPlan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Workflow plan attached to an agent thread with ordered tasks and optional approval gates

## Usage

```typescript
useOrgAgentPlansQuery({ selection: { fields: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } } })
useOrgAgentPlanQuery({ id: '<UUID>', selection: { fields: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentPlanMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentPlanMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentPlanMutation({})
```

## Examples

### List all orgAgentPlans

```typescript
const { data, isLoading } = useOrgAgentPlansQuery({
  selection: { fields: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentPlan

```typescript
const { mutate } = useCreateOrgAgentPlanMutation({
  selection: { fields: { id: true } },
});
mutate({ description: '<String>', entityId: '<UUID>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' });
```
