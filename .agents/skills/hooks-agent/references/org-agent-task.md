# orgAgentTask

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Task within a plan, with ordering and optional approval gates

## Usage

```typescript
useOrgAgentTasksQuery({ selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } } })
useOrgAgentTaskQuery({ id: '<UUID>', selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentTaskMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentTaskMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentTaskMutation({})
```

## Examples

### List all orgAgentTasks

```typescript
const { data, isLoading } = useOrgAgentTasksQuery({
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentTask

```typescript
const { mutate } = useCreateOrgAgentTaskMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', entityId: '<UUID>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' });
```
