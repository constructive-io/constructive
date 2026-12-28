# React Query Hooks

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure } from './hooks';

configure({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});

const queryClient = new QueryClient();

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <YourApp />
    </QueryClientProvider>
  );
}
```

## Hooks

| Hook | Type | Description |
|------|------|-------------|
| `useAgentsQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useAgentQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useCreateAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useUpdateAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useDeleteAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useAgentEventsQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useAgentEventQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useCreateAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useUpdateAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useDeleteAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useAgentMessagesQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useAgentMessageQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useCreateAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useUpdateAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useDeleteAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useAgentPersonasQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useAgentPersonaQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useCreateAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useUpdateAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useDeleteAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useAgentPersonaResourcesQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useAgentPersonaResourceQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useCreateAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useUpdateAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useDeleteAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useAgentPlansQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useAgentPlanQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useCreateAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useUpdateAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useDeleteAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useAgentPromptsQuery` | Query | Shared system prompt templates for agent conversations |
| `useAgentPromptQuery` | Query | Shared system prompt templates for agent conversations |
| `useCreateAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useUpdateAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useDeleteAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useAgentResourceChunksQuery` | Query | List all agentResourceChunks |
| `useAgentResourceChunkQuery` | Query | Get one agentResourceChunk |
| `useCreateAgentResourceChunkMutation` | Mutation | Create a agentResourceChunk |
| `useUpdateAgentResourceChunkMutation` | Mutation | Update a agentResourceChunk |
| `useDeleteAgentResourceChunkMutation` | Mutation | Delete a agentResourceChunk |
| `useAgentResourcesQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `useAgentResourceQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `useCreateAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useUpdateAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useDeleteAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useAgentResourceFilesQuery` | Query | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useAgentResourceFileQuery` | Query | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useCreateAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useUpdateAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useDeleteAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useAgentResourceRepositoriesQuery` | Query | Attaches an agent resource to a repository it applies to |
| `useAgentResourceRepositoryQuery` | Query | Attaches an agent resource to a repository it applies to |
| `useCreateAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `useUpdateAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `useDeleteAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `useAgentRunsQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useAgentRunQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useCreateAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useUpdateAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useDeleteAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useAgentRunWorkspacesQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useAgentRunWorkspaceQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useCreateAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useUpdateAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useDeleteAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useAgentTasksQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `useAgentTaskQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `useCreateAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useUpdateAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useDeleteAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useAgentThreadsQuery` | Query | Top-level AI/LLM conversation thread |
| `useAgentThreadQuery` | Query | Top-level AI/LLM conversation thread |
| `useCreateAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useUpdateAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useDeleteAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useAgentThreadParticipantsQuery` | Query | Agent that takes part in a thread besides the thread's own assistant |
| `useAgentThreadParticipantQuery` | Query | Agent that takes part in a thread besides the thread's own assistant |
| `useCreateAgentThreadParticipantMutation` | Mutation | Agent that takes part in a thread besides the thread's own assistant |
| `useUpdateAgentThreadParticipantMutation` | Mutation | Agent that takes part in a thread besides the thread's own assistant |
| `useDeleteAgentThreadParticipantMutation` | Mutation | Agent that takes part in a thread besides the thread's own assistant |
| `useAgentThreadReadsQuery` | Query | How far each actor has read a thread |
| `useAgentThreadReadQuery` | Query | How far each actor has read a thread |
| `useCreateAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useUpdateAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useDeleteAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useOrgAgentsQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useOrgAgentQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useCreateOrgAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useUpdateOrgAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useDeleteOrgAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useOrgAgentEventsQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useOrgAgentEventQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useCreateOrgAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useUpdateOrgAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useDeleteOrgAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useOrgAgentMessagesQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useOrgAgentMessageQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useCreateOrgAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useUpdateOrgAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useDeleteOrgAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useOrgAgentPersonasQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useOrgAgentPersonaQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useCreateOrgAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useUpdateOrgAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useDeleteOrgAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useOrgAgentPersonaResourcesQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useOrgAgentPersonaResourceQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useCreateOrgAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useUpdateOrgAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useDeleteOrgAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useOrgAgentPlansQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useOrgAgentPlanQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useCreateOrgAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useUpdateOrgAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useDeleteOrgAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useOrgAgentPromptsQuery` | Query | Shared system prompt templates for agent conversations |
| `useOrgAgentPromptQuery` | Query | Shared system prompt templates for agent conversations |
| `useCreateOrgAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useUpdateOrgAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useDeleteOrgAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useOrgAgentResourceChunksQuery` | Query | List all orgAgentResourceChunks |
| `useOrgAgentResourceChunkQuery` | Query | Get one orgAgentResourceChunk |
| `useCreateOrgAgentResourceChunkMutation` | Mutation | Create a orgAgentResourceChunk |
| `useUpdateOrgAgentResourceChunkMutation` | Mutation | Update a orgAgentResourceChunk |
| `useDeleteOrgAgentResourceChunkMutation` | Mutation | Delete a orgAgentResourceChunk |
| `useOrgAgentResourcesQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `useOrgAgentResourceQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `useCreateOrgAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useUpdateOrgAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useDeleteOrgAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useOrgAgentRunsQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useOrgAgentRunQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useCreateOrgAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useUpdateOrgAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useDeleteOrgAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useOrgAgentRunWorkspacesQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useOrgAgentRunWorkspaceQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useCreateOrgAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useUpdateOrgAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useDeleteOrgAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useOrgAgentTasksQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `useOrgAgentTaskQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `useCreateOrgAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useUpdateOrgAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useDeleteOrgAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useOrgAgentThreadsQuery` | Query | Top-level AI/LLM conversation thread |
| `useOrgAgentThreadQuery` | Query | Top-level AI/LLM conversation thread |
| `useCreateOrgAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useUpdateOrgAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useDeleteOrgAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useOrgAgentThreadReadsQuery` | Query | How far each actor has read a thread |
| `useOrgAgentThreadReadQuery` | Query | How far each actor has read a thread |
| `useCreateOrgAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useUpdateOrgAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useDeleteOrgAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `usePlatformAgentsQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `usePlatformAgentQuery` | Query | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useCreatePlatformAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useUpdatePlatformAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `useDeletePlatformAgentMutation` | Mutation | Agent instance registry (human-managed or ephemeral sub-agents) |
| `usePlatformAgentEventsQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `usePlatformAgentEventQuery` | Query | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useCreatePlatformAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useUpdatePlatformAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `useDeletePlatformAgentEventMutation` | Mutation | Append-only transcript of an agent run: one agent session entry per row, stored verbatim |
| `usePlatformAgentMessagesQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `usePlatformAgentMessageQuery` | Query | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useCreatePlatformAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useUpdatePlatformAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `useDeletePlatformAgentMessageMutation` | Mutation | Message within an agent thread with TextPart/ToolPart jsonb parts |
| `usePlatformAgentPersonasQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `usePlatformAgentPersonaQuery` | Query | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useCreatePlatformAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useUpdatePlatformAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `useDeletePlatformAgentPersonaMutation` | Mutation | Agent persona templates (role, system prompt, default skills/knowledge) |
| `usePlatformAgentPersonaResourcesQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `usePlatformAgentPersonaResourceQuery` | Query | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useCreatePlatformAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useUpdatePlatformAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `useDeletePlatformAgentPersonaResourceMutation` | Mutation | Resources (skills, knowledge, conventions) attached to an agent persona |
| `usePlatformAgentPlansQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `usePlatformAgentPlanQuery` | Query | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useCreatePlatformAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useUpdatePlatformAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `useDeletePlatformAgentPlanMutation` | Mutation | Workflow plan attached to an agent thread with ordered tasks and optional approval gates |
| `usePlatformAgentPromptsQuery` | Query | Shared system prompt templates for agent conversations |
| `usePlatformAgentPromptQuery` | Query | Shared system prompt templates for agent conversations |
| `useCreatePlatformAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useUpdatePlatformAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `useDeletePlatformAgentPromptMutation` | Mutation | Shared system prompt templates for agent conversations |
| `usePlatformAgentResourceChunksQuery` | Query | List all platformAgentResourceChunks |
| `usePlatformAgentResourceChunkQuery` | Query | Get one platformAgentResourceChunk |
| `useCreatePlatformAgentResourceChunkMutation` | Mutation | Create a platformAgentResourceChunk |
| `useUpdatePlatformAgentResourceChunkMutation` | Mutation | Update a platformAgentResourceChunk |
| `useDeletePlatformAgentResourceChunkMutation` | Mutation | Delete a platformAgentResourceChunk |
| `usePlatformAgentResourcesQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `usePlatformAgentResourceQuery` | Query | Unified skills and knowledge resources for agent retrieval |
| `useCreatePlatformAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useUpdatePlatformAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `useDeletePlatformAgentResourceMutation` | Mutation | Unified skills and knowledge resources for agent retrieval |
| `usePlatformAgentResourceFilesQuery` | Query | Bundled files (references, scripts, assets) belonging to an agent resource |
| `usePlatformAgentResourceFileQuery` | Query | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useCreatePlatformAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useUpdatePlatformAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `useDeletePlatformAgentResourceFileMutation` | Mutation | Bundled files (references, scripts, assets) belonging to an agent resource |
| `usePlatformAgentResourceRepositoriesQuery` | Query | Attaches an agent resource to a repository it applies to |
| `usePlatformAgentResourceRepositoryQuery` | Query | Attaches an agent resource to a repository it applies to |
| `useCreatePlatformAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `useUpdatePlatformAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `useDeletePlatformAgentResourceRepositoryMutation` | Mutation | Attaches an agent resource to a repository it applies to |
| `usePlatformAgentRunsQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `usePlatformAgentRunQuery` | Query | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useCreatePlatformAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useUpdatePlatformAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `useDeletePlatformAgentRunMutation` | Mutation | One supervised agent run of a thread: its placement, workspace, cursor and artifacts |
| `usePlatformAgentRunWorkspacesQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `usePlatformAgentRunWorkspaceQuery` | Query | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useCreatePlatformAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useUpdatePlatformAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `useDeletePlatformAgentRunWorkspaceMutation` | Mutation | One repository an agent run works in: its remote, branch, commits and how the work is published |
| `usePlatformAgentTasksQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `usePlatformAgentTaskQuery` | Query | Task within a plan, with ordering and optional approval gates |
| `useCreatePlatformAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useUpdatePlatformAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `useDeletePlatformAgentTaskMutation` | Mutation | Task within a plan, with ordering and optional approval gates |
| `usePlatformAgentThreadsQuery` | Query | Top-level AI/LLM conversation thread |
| `usePlatformAgentThreadQuery` | Query | Top-level AI/LLM conversation thread |
| `useCreatePlatformAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useUpdatePlatformAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `useDeletePlatformAgentThreadMutation` | Mutation | Top-level AI/LLM conversation thread |
| `usePlatformAgentThreadReadsQuery` | Query | How far each actor has read a thread |
| `usePlatformAgentThreadReadQuery` | Query | How far each actor has read a thread |
| `useCreatePlatformAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useUpdatePlatformAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useDeletePlatformAgentThreadReadMutation` | Mutation | How far each actor has read a thread |
| `useEmbedTextQuery` | Query | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `useRagQueryQuery` | Query | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `useAgentEventAppendMutation` | Mutation | agentEventAppend |
| `useAgentThreadMarkReadMutation` | Mutation | agentThreadMarkRead |
| `useOrgAgentEventAppendMutation` | Mutation | orgAgentEventAppend |
| `useOrgAgentThreadMarkReadMutation` | Mutation | orgAgentThreadMarkRead |
| `usePlatformAgentEventAppendMutation` | Mutation | platformAgentEventAppend |
| `usePlatformAgentThreadMarkReadMutation` | Mutation | platformAgentThreadMarkRead |
| `useProvisionBucketMutation` | Mutation | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |

## Table Hooks

### Agent

```typescript
// List all agents
const { data, isLoading } = useAgentsQuery({
  selection: { fields: { config: true, createdAt: true, databaseId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Get one agent
const { data: item } = useAgentQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, databaseId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Create a agent
const { mutate: create } = useCreateAgentMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', databaseId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' });
```

### AgentEvent

```typescript
// List all agentEvents
const { data, isLoading } = useAgentEventsQuery({
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, databaseId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Get one agentEvent
const { data: item } = useAgentEventQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, databaseId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Create a agentEvent
const { mutate: create } = useCreateAgentEventMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', appendKey: '<String>', databaseId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' });
```

### AgentMessage

```typescript
// List all agentMessages
const { data, isLoading } = useAgentMessagesQuery({
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Get one agentMessage
const { data: item } = useAgentMessageQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Create a agentMessage
const { mutate: create } = useCreateAgentMessageMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', databaseId: '<UUID>', deliveredRunId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' });
```

### AgentPersona

```typescript
// List all agentPersonas
const { data, isLoading } = useAgentPersonasQuery({
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentPersona
const { data: item } = useAgentPersonaQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentPersona
const { mutate: create } = useCreateAgentPersonaMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentPersonaResource

```typescript
// List all agentPersonaResources
const { data, isLoading } = useAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentPersonaResource
const { data: item } = useAgentPersonaResourceQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentPersonaResource
const { mutate: create } = useCreateAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentPlan

```typescript
// List all agentPlans
const { data, isLoading } = useAgentPlansQuery({
  selection: { fields: { createdAt: true, databaseId: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Get one agentPlan
const { data: item } = useAgentPlanQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, databaseId: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Create a agentPlan
const { mutate: create } = useCreateAgentPlanMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', description: '<String>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' });
```

### AgentPrompt

```typescript
// List all agentPrompts
const { data, isLoading } = useAgentPromptsQuery({
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentPrompt
const { data: item } = useAgentPromptQuery({
  id: '<UUID>',
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentPrompt
const { mutate: create } = useCreateAgentPromptMutation({
  selection: { fields: { id: true } },
});
create({ content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentResourceChunk

```typescript
// List all agentResourceChunks
const { data, isLoading } = useAgentResourceChunksQuery({
  selection: { fields: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Get one agentResourceChunk
const { data: item } = useAgentResourceChunkQuery({
  id: '<UUID>',
  selection: { fields: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Create a agentResourceChunk
const { mutate: create } = useCreateAgentResourceChunkMutation({
  selection: { fields: { id: true } },
});
create({ agentResourceId: '<UUID>', body: '<String>', chunkIndex: '<Int>', databaseId: '<UUID>', embedding: '<Vector>', langCode: '<String>', metadata: '<JSON>' });
```

### AgentResource

```typescript
// List all agentResources
const { data, isLoading } = useAgentResourcesQuery({
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentResource
const { data: item } = useAgentResourceQuery({
  id: '<UUID>',
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentResource
const { mutate: create } = useCreateAgentResourceMutation({
  selection: { fields: { id: true } },
});
create({ allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentResourceFile

```typescript
// List all agentResourceFiles
const { data, isLoading } = useAgentResourceFilesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentResourceFile
const { data: item } = useAgentResourceFileQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentResourceFile
const { mutate: create } = useCreateAgentResourceFileMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentResourceRepository

```typescript
// List all agentResourceRepositories
const { data, isLoading } = useAgentResourceRepositoriesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one agentResourceRepository
const { data: item } = useAgentResourceRepositoryQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a agentResourceRepository
const { mutate: create } = useCreateAgentResourceRepositoryMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### AgentRun

```typescript
// List all agentRuns
const { data, isLoading } = useAgentRunsQuery({
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Get one agentRun
const { data: item } = useAgentRunQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Create a agentRun
const { mutate: create } = useCreateAgentRunMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', databaseId: '<UUID>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' });
```

### AgentRunWorkspace

```typescript
// List all agentRunWorkspaces
const { data, isLoading } = useAgentRunWorkspacesQuery({
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, databaseId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Get one agentRunWorkspace
const { data: item } = useAgentRunWorkspaceQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, databaseId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Create a agentRunWorkspace
const { mutate: create } = useCreateAgentRunWorkspaceMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', databaseId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', repositoryId: '<UUID>', runId: '<UUID>', state: '<String>', visibility: '<String>' });
```

### AgentTask

```typescript
// List all agentTasks
const { data, isLoading } = useAgentTasksQuery({
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, databaseId: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Get one agentTask
const { data: item } = useAgentTaskQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, databaseId: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Create a agentTask
const { mutate: create } = useCreateAgentTaskMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', databaseId: '<UUID>', description: '<String>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' });
```

### AgentThread

```typescript
// List all agentThreads
const { data, isLoading } = useAgentThreadsQuery({
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Get one agentThread
const { data: item } = useAgentThreadQuery({
  id: '<UUID>',
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Create a agentThread
const { mutate: create } = useCreateAgentThreadMutation({
  selection: { fields: { id: true } },
});
create({ agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', databaseId: '<UUID>', isArchived: '<Boolean>', machineId: '<UUID>', maxHandoffs: '<Int>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' });
```

### AgentThreadParticipant

```typescript
// List all agentThreadParticipants
const { data, isLoading } = useAgentThreadParticipantsQuery({
  selection: { fields: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } },
});

// Get one agentThreadParticipant
const { data: item } = useAgentThreadParticipantQuery({
  id: '<UUID>',
  selection: { fields: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } },
});

// Create a agentThreadParticipant
const { mutate: create } = useCreateAgentThreadParticipantMutation({
  selection: { fields: { id: true } },
});
create({ agentId: '<UUID>', databaseId: '<UUID>', ownerId: '<UUID>', threadId: '<UUID>', visibility: '<String>' });
```

### AgentThreadRead

```typescript
// List all agentThreadReads
const { data, isLoading } = useAgentThreadReadsQuery({
  selection: { fields: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Get one agentThreadRead
const { data: item } = useAgentThreadReadQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Create a agentThreadRead
const { mutate: create } = useCreateAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', databaseId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```

### OrgAgent

```typescript
// List all orgAgents
const { data, isLoading } = useOrgAgentsQuery({
  selection: { fields: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Get one orgAgent
const { data: item } = useOrgAgentQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Create a orgAgent
const { mutate: create } = useCreateOrgAgentMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', entityId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' });
```

### OrgAgentEvent

```typescript
// List all orgAgentEvents
const { data, isLoading } = useOrgAgentEventsQuery({
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentEvent
const { data: item } = useOrgAgentEventQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentEvent
const { mutate: create } = useCreateOrgAgentEventMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', appendKey: '<String>', entityId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' });
```

### OrgAgentMessage

```typescript
// List all orgAgentMessages
const { data, isLoading } = useOrgAgentMessagesQuery({
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentMessage
const { data: item } = useOrgAgentMessageQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentMessage
const { mutate: create } = useCreateOrgAgentMessageMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', entityId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' });
```

### OrgAgentPersona

```typescript
// List all orgAgentPersonas
const { data, isLoading } = useOrgAgentPersonasQuery({
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one orgAgentPersona
const { data: item } = useOrgAgentPersonaQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a orgAgentPersona
const { mutate: create } = useCreateOrgAgentPersonaMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### OrgAgentPersonaResource

```typescript
// List all orgAgentPersonaResources
const { data, isLoading } = useOrgAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one orgAgentPersonaResource
const { data: item } = useOrgAgentPersonaResourceQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a orgAgentPersonaResource
const { mutate: create } = useCreateOrgAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', entityId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### OrgAgentPlan

```typescript
// List all orgAgentPlans
const { data, isLoading } = useOrgAgentPlansQuery({
  selection: { fields: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentPlan
const { data: item } = useOrgAgentPlanQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentPlan
const { mutate: create } = useCreateOrgAgentPlanMutation({
  selection: { fields: { id: true } },
});
create({ description: '<String>', entityId: '<UUID>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' });
```

### OrgAgentPrompt

```typescript
// List all orgAgentPrompts
const { data, isLoading } = useOrgAgentPromptsQuery({
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one orgAgentPrompt
const { data: item } = useOrgAgentPromptQuery({
  id: '<UUID>',
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a orgAgentPrompt
const { mutate: create } = useCreateOrgAgentPromptMutation({
  selection: { fields: { id: true } },
});
create({ content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### OrgAgentResourceChunk

```typescript
// List all orgAgentResourceChunks
const { data, isLoading } = useOrgAgentResourceChunksQuery({
  selection: { fields: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, orgAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Get one orgAgentResourceChunk
const { data: item } = useOrgAgentResourceChunkQuery({
  id: '<UUID>',
  selection: { fields: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, orgAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Create a orgAgentResourceChunk
const { mutate: create } = useCreateOrgAgentResourceChunkMutation({
  selection: { fields: { id: true } },
});
create({ body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', entityId: '<UUID>', langCode: '<String>', metadata: '<JSON>', orgAgentResourceId: '<UUID>' });
```

### OrgAgentResource

```typescript
// List all orgAgentResources
const { data, isLoading } = useOrgAgentResourcesQuery({
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one orgAgentResource
const { data: item } = useOrgAgentResourceQuery({
  id: '<UUID>',
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a orgAgentResource
const { mutate: create } = useCreateOrgAgentResourceMutation({
  selection: { fields: { id: true } },
});
create({ allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### OrgAgentRun

```typescript
// List all orgAgentRuns
const { data, isLoading } = useOrgAgentRunsQuery({
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentRun
const { data: item } = useOrgAgentRunQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentRun
const { mutate: create } = useCreateOrgAgentRunMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' });
```

### OrgAgentRunWorkspace

```typescript
// List all orgAgentRunWorkspaces
const { data, isLoading } = useOrgAgentRunWorkspacesQuery({
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentRunWorkspace
const { data: item } = useOrgAgentRunWorkspaceQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentRunWorkspace
const { mutate: create } = useCreateOrgAgentRunWorkspaceMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', entityId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', runId: '<UUID>', state: '<String>', visibility: '<String>' });
```

### OrgAgentTask

```typescript
// List all orgAgentTasks
const { data, isLoading } = useOrgAgentTasksQuery({
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentTask
const { data: item } = useOrgAgentTaskQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentTask
const { mutate: create } = useCreateOrgAgentTaskMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', entityId: '<UUID>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' });
```

### OrgAgentThread

```typescript
// List all orgAgentThreads
const { data, isLoading } = useOrgAgentThreadsQuery({
  selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Get one orgAgentThread
const { data: item } = useOrgAgentThreadQuery({
  id: '<UUID>',
  selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Create a orgAgentThread
const { mutate: create } = useCreateOrgAgentThreadMutation({
  selection: { fields: { id: true } },
});
create({ agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' });
```

### OrgAgentThreadRead

```typescript
// List all orgAgentThreadReads
const { data, isLoading } = useOrgAgentThreadReadsQuery({
  selection: { fields: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Get one orgAgentThreadRead
const { data: item } = useOrgAgentThreadReadQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Create a orgAgentThreadRead
const { mutate: create } = useCreateOrgAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', entityId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```

### PlatformAgent

```typescript
// List all platformAgents
const { data, isLoading } = usePlatformAgentsQuery({
  selection: { fields: { config: true, createdAt: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Get one platformAgent
const { data: item } = usePlatformAgentQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } },
});

// Create a platformAgent
const { mutate: create } = useCreatePlatformAgentMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' });
```

### PlatformAgentEvent

```typescript
// List all platformAgentEvents
const { data, isLoading } = usePlatformAgentEventsQuery({
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentEvent
const { data: item } = usePlatformAgentEventQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, appendKey: true, createdAt: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentEvent
const { mutate: create } = useCreatePlatformAgentEventMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', appendKey: '<String>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' });
```

### PlatformAgentMessage

```typescript
// List all platformAgentMessages
const { data, isLoading } = usePlatformAgentMessagesQuery({
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentMessage
const { data: item } = usePlatformAgentMessageQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentMessage
const { mutate: create } = useCreatePlatformAgentMessageMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' });
```

### PlatformAgentPersona

```typescript
// List all platformAgentPersonas
const { data, isLoading } = usePlatformAgentPersonasQuery({
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentPersona
const { data: item } = usePlatformAgentPersonaQuery({
  id: '<UUID>',
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentPersona
const { mutate: create } = useCreatePlatformAgentPersonaMutation({
  selection: { fields: { id: true } },
});
create({ config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentPersonaResource

```typescript
// List all platformAgentPersonaResources
const { data, isLoading } = usePlatformAgentPersonaResourcesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentPersonaResource
const { data: item } = usePlatformAgentPersonaResourceQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentPersonaResource
const { mutate: create } = useCreatePlatformAgentPersonaResourceMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentPlan

```typescript
// List all platformAgentPlans
const { data, isLoading } = usePlatformAgentPlansQuery({
  selection: { fields: { createdAt: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentPlan
const { data: item } = usePlatformAgentPlanQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentPlan
const { mutate: create } = useCreatePlatformAgentPlanMutation({
  selection: { fields: { id: true } },
});
create({ description: '<String>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' });
```

### PlatformAgentPrompt

```typescript
// List all platformAgentPrompts
const { data, isLoading } = usePlatformAgentPromptsQuery({
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentPrompt
const { data: item } = usePlatformAgentPromptQuery({
  id: '<UUID>',
  selection: { fields: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentPrompt
const { mutate: create } = useCreatePlatformAgentPromptMutation({
  selection: { fields: { id: true } },
});
create({ content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentResourceChunk

```typescript
// List all platformAgentResourceChunks
const { data, isLoading } = usePlatformAgentResourceChunksQuery({
  selection: { fields: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, platformAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Get one platformAgentResourceChunk
const { data: item } = usePlatformAgentResourceChunkQuery({
  id: '<UUID>',
  selection: { fields: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, platformAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } },
});

// Create a platformAgentResourceChunk
const { mutate: create } = useCreatePlatformAgentResourceChunkMutation({
  selection: { fields: { id: true } },
});
create({ body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', langCode: '<String>', metadata: '<JSON>', platformAgentResourceId: '<UUID>' });
```

### PlatformAgentResource

```typescript
// List all platformAgentResources
const { data, isLoading } = usePlatformAgentResourcesQuery({
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentResource
const { data: item } = usePlatformAgentResourceQuery({
  id: '<UUID>',
  selection: { fields: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentResource
const { mutate: create } = useCreatePlatformAgentResourceMutation({
  selection: { fields: { id: true } },
});
create({ allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentResourceFile

```typescript
// List all platformAgentResourceFiles
const { data, isLoading } = usePlatformAgentResourceFilesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentResourceFile
const { data: item } = usePlatformAgentResourceFileQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentResourceFile
const { mutate: create } = useCreatePlatformAgentResourceFileMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentResourceRepository

```typescript
// List all platformAgentResourceRepositories
const { data, isLoading } = usePlatformAgentResourceRepositoriesQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Get one platformAgentResourceRepository
const { data: item } = usePlatformAgentResourceRepositoryQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});

// Create a platformAgentResourceRepository
const { mutate: create } = useCreatePlatformAgentResourceRepositoryMutation({
  selection: { fields: { id: true } },
});
create({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

### PlatformAgentRun

```typescript
// List all platformAgentRuns
const { data, isLoading } = usePlatformAgentRunsQuery({
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentRun
const { data: item } = usePlatformAgentRunQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentRun
const { mutate: create } = useCreatePlatformAgentRunMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', databaseId: '<UUID>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' });
```

### PlatformAgentRunWorkspace

```typescript
// List all platformAgentRunWorkspaces
const { data, isLoading } = usePlatformAgentRunWorkspacesQuery({
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentRunWorkspace
const { data: item } = usePlatformAgentRunWorkspaceQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentRunWorkspace
const { mutate: create } = useCreatePlatformAgentRunWorkspaceMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', repositoryId: '<UUID>', runId: '<UUID>', state: '<String>', visibility: '<String>' });
```

### PlatformAgentTask

```typescript
// List all platformAgentTasks
const { data, isLoading } = usePlatformAgentTasksQuery({
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentTask
const { data: item } = usePlatformAgentTaskQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentTask
const { mutate: create } = useCreatePlatformAgentTaskMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' });
```

### PlatformAgentThread

```typescript
// List all platformAgentThreads
const { data, isLoading } = usePlatformAgentThreadsQuery({
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Get one platformAgentThread
const { data: item } = usePlatformAgentThreadQuery({
  id: '<UUID>',
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});

// Create a platformAgentThread
const { mutate: create } = useCreatePlatformAgentThreadMutation({
  selection: { fields: { id: true } },
});
create({ agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', isArchived: '<Boolean>', machineId: '<UUID>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' });
```

### PlatformAgentThreadRead

```typescript
// List all platformAgentThreadReads
const { data, isLoading } = usePlatformAgentThreadReadsQuery({
  selection: { fields: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Get one platformAgentThreadRead
const { data: item } = usePlatformAgentThreadReadQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});

// Create a platformAgentThreadRead
const { mutate: create } = useCreatePlatformAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```

## Custom Operation Hooks

### `useEmbedTextQuery`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

### `useRagQueryQuery`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `contextLimit` | Int |
  | `minSimilarity` | Float |
  | `prompt` | String (required) |
  | `systemPrompt` | String |

### `useAgentEventAppendMutation`

agentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | AgentEventAppendInput (required) |

### `useAgentThreadMarkReadMutation`

agentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | AgentThreadMarkReadInput (required) |

### `useOrgAgentEventAppendMutation`

orgAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | OrgAgentEventAppendInput (required) |

### `useOrgAgentThreadMarkReadMutation`

orgAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | OrgAgentThreadMarkReadInput (required) |

### `usePlatformAgentEventAppendMutation`

platformAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformAgentEventAppendInput (required) |

### `usePlatformAgentThreadMarkReadMutation`

platformAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformAgentThreadMarkReadInput (required) |

### `useProvisionBucketMutation`

Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ProvisionBucketInput (required) |
