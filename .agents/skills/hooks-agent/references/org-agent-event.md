# orgAgentEvent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Append-only transcript of an agent run: one agent session entry per row, stored verbatim

## Usage

```typescript
useOrgAgentEventsQuery({ selection: { fields: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } } })
useOrgAgentEventQuery({ id: '<UUID>', selection: { fields: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentEventMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentEventMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentEventMutation({})
```

## Examples

### List all orgAgentEvents

```typescript
const { data, isLoading } = useOrgAgentEventsQuery({
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentEvent

```typescript
const { mutate } = useCreateOrgAgentEventMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', appendKey: '<String>', entityId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' });
```
