# agentModule

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for AgentModule data operations

## Usage

```typescript
useAgentModulesQuery({ selection: { fields: { agentTableId: true, agentTableName: true, apiName: true, databaseId: true, defaultCapabilities: true, defaultVisibility: true, entityField: true, entityTableId: true, eventTableId: true, eventTableName: true, hasAgents: true, hasAttachments: true, hasDelegation: true, hasMachinePlacement: true, hasParticipants: true, hasPlans: true, hasRepositoryResources: true, hasResources: true, hasRuns: true, id: true, maxHandoffs: true, messageTableId: true, messageTableName: true, participantTableId: true, participantTableName: true, personaTableId: true, personaTableName: true, planTableId: true, planTableName: true, policies: true, prefix: true, privateApiName: true, privateSchemaId: true, privateSchemaName: true, promptsTableId: true, promptsTableName: true, provisions: true, publicSchemaName: true, resourceRepositoryTableId: true, resourceRepositoryTableName: true, resourceTableId: true, resourceTableName: true, resources: true, runTableId: true, runTableName: true, schemaId: true, scope: true, settleRunCostFunctionName: true, taskTableId: true, taskTableName: true, threadLinkTableId: true, threadLinkTableName: true, threadTableId: true, threadTableName: true, workspaceTableId: true, workspaceTableName: true } } })
useAgentModuleQuery({ id: '<UUID>', selection: { fields: { agentTableId: true, agentTableName: true, apiName: true, databaseId: true, defaultCapabilities: true, defaultVisibility: true, entityField: true, entityTableId: true, eventTableId: true, eventTableName: true, hasAgents: true, hasAttachments: true, hasDelegation: true, hasMachinePlacement: true, hasParticipants: true, hasPlans: true, hasRepositoryResources: true, hasResources: true, hasRuns: true, id: true, maxHandoffs: true, messageTableId: true, messageTableName: true, participantTableId: true, participantTableName: true, personaTableId: true, personaTableName: true, planTableId: true, planTableName: true, policies: true, prefix: true, privateApiName: true, privateSchemaId: true, privateSchemaName: true, promptsTableId: true, promptsTableName: true, provisions: true, publicSchemaName: true, resourceRepositoryTableId: true, resourceRepositoryTableName: true, resourceTableId: true, resourceTableName: true, resources: true, runTableId: true, runTableName: true, schemaId: true, scope: true, settleRunCostFunctionName: true, taskTableId: true, taskTableName: true, threadLinkTableId: true, threadLinkTableName: true, threadTableId: true, threadTableName: true, workspaceTableId: true, workspaceTableName: true } } })
useCreateAgentModuleMutation({ selection: { fields: { id: true } } })
useUpdateAgentModuleMutation({ selection: { fields: { id: true } } })
useDeleteAgentModuleMutation({})
```

## Examples

### List all agentModules

```typescript
const { data, isLoading } = useAgentModulesQuery({
  selection: { fields: { agentTableId: true, agentTableName: true, apiName: true, databaseId: true, defaultCapabilities: true, defaultVisibility: true, entityField: true, entityTableId: true, eventTableId: true, eventTableName: true, hasAgents: true, hasAttachments: true, hasDelegation: true, hasMachinePlacement: true, hasParticipants: true, hasPlans: true, hasRepositoryResources: true, hasResources: true, hasRuns: true, id: true, maxHandoffs: true, messageTableId: true, messageTableName: true, participantTableId: true, participantTableName: true, personaTableId: true, personaTableName: true, planTableId: true, planTableName: true, policies: true, prefix: true, privateApiName: true, privateSchemaId: true, privateSchemaName: true, promptsTableId: true, promptsTableName: true, provisions: true, publicSchemaName: true, resourceRepositoryTableId: true, resourceRepositoryTableName: true, resourceTableId: true, resourceTableName: true, resources: true, runTableId: true, runTableName: true, schemaId: true, scope: true, settleRunCostFunctionName: true, taskTableId: true, taskTableName: true, threadLinkTableId: true, threadLinkTableName: true, threadTableId: true, threadTableName: true, workspaceTableId: true, workspaceTableName: true } },
});
```

### Create a agentModule

```typescript
const { mutate } = useCreateAgentModuleMutation({
  selection: { fields: { id: true } },
});
mutate({ agentTableId: '<UUID>', agentTableName: '<String>', apiName: '<String>', databaseId: '<UUID>', defaultCapabilities: '<String>', defaultVisibility: '<String>', entityField: '<String>', entityTableId: '<UUID>', eventTableId: '<UUID>', eventTableName: '<String>', hasAgents: '<Boolean>', hasAttachments: '<Boolean>', hasDelegation: '<Boolean>', hasMachinePlacement: '<Boolean>', hasParticipants: '<Boolean>', hasPlans: '<Boolean>', hasRepositoryResources: '<Boolean>', hasResources: '<Boolean>', hasRuns: '<Boolean>', maxHandoffs: '<Int>', messageTableId: '<UUID>', messageTableName: '<String>', participantTableId: '<UUID>', participantTableName: '<String>', personaTableId: '<UUID>', personaTableName: '<String>', planTableId: '<UUID>', planTableName: '<String>', policies: '<JSON>', prefix: '<String>', privateApiName: '<String>', privateSchemaId: '<UUID>', privateSchemaName: '<String>', promptsTableId: '<UUID>', promptsTableName: '<String>', provisions: '<JSON>', publicSchemaName: '<String>', resourceRepositoryTableId: '<UUID>', resourceRepositoryTableName: '<String>', resourceTableId: '<UUID>', resourceTableName: '<String>', resources: '<JSON>', runTableId: '<UUID>', runTableName: '<String>', schemaId: '<UUID>', scope: '<String>', settleRunCostFunctionName: '<String>', taskTableId: '<UUID>', taskTableName: '<String>', threadLinkTableId: '<UUID>', threadLinkTableName: '<String>', threadTableId: '<UUID>', threadTableName: '<String>', workspaceTableId: '<UUID>', workspaceTableName: '<String>' });
```
