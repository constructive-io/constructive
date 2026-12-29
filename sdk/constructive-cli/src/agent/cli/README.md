# csdk CLI

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```bash
# Create a context pointing at your GraphQL endpoint
csdk context create production --endpoint <graphql-endpoint>

# Set the active context
csdk context use production

# Authenticate
csdk auth set-token <your-token>
```

## Commands

| Command | Description |
|---------|-------------|
| `context` | Manage API contexts (endpoints) |
| `auth` | Manage authentication tokens |
| `config` | Manage config key-value store (per-context) |
| `agent` | agent CRUD operations |
| `agent-event` | agentEvent CRUD operations |
| `agent-message` | agentMessage CRUD operations |
| `agent-persona` | agentPersona CRUD operations |
| `agent-persona-resource` | agentPersonaResource CRUD operations |
| `agent-plan` | agentPlan CRUD operations |
| `agent-prompt` | agentPrompt CRUD operations |
| `agent-resource-chunk` | agentResourceChunk CRUD operations |
| `agent-resource` | agentResource CRUD operations |
| `agent-resource-file` | agentResourceFile CRUD operations |
| `agent-resource-repository` | agentResourceRepository CRUD operations |
| `agent-run` | agentRun CRUD operations |
| `agent-run-workspace` | agentRunWorkspace CRUD operations |
| `agent-task` | agentTask CRUD operations |
| `agent-thread` | agentThread CRUD operations |
| `agent-thread-participant` | agentThreadParticipant CRUD operations |
| `agent-thread-read` | agentThreadRead CRUD operations |
| `org-agent` | orgAgent CRUD operations |
| `org-agent-event` | orgAgentEvent CRUD operations |
| `org-agent-message` | orgAgentMessage CRUD operations |
| `org-agent-persona` | orgAgentPersona CRUD operations |
| `org-agent-persona-resource` | orgAgentPersonaResource CRUD operations |
| `org-agent-plan` | orgAgentPlan CRUD operations |
| `org-agent-prompt` | orgAgentPrompt CRUD operations |
| `org-agent-resource-chunk` | orgAgentResourceChunk CRUD operations |
| `org-agent-resource` | orgAgentResource CRUD operations |
| `org-agent-run` | orgAgentRun CRUD operations |
| `org-agent-run-workspace` | orgAgentRunWorkspace CRUD operations |
| `org-agent-task` | orgAgentTask CRUD operations |
| `org-agent-thread` | orgAgentThread CRUD operations |
| `org-agent-thread-read` | orgAgentThreadRead CRUD operations |
| `platform-agent` | platformAgent CRUD operations |
| `platform-agent-event` | platformAgentEvent CRUD operations |
| `platform-agent-message` | platformAgentMessage CRUD operations |
| `platform-agent-persona` | platformAgentPersona CRUD operations |
| `platform-agent-persona-resource` | platformAgentPersonaResource CRUD operations |
| `platform-agent-plan` | platformAgentPlan CRUD operations |
| `platform-agent-prompt` | platformAgentPrompt CRUD operations |
| `platform-agent-resource-chunk` | platformAgentResourceChunk CRUD operations |
| `platform-agent-resource` | platformAgentResource CRUD operations |
| `platform-agent-resource-file` | platformAgentResourceFile CRUD operations |
| `platform-agent-resource-repository` | platformAgentResourceRepository CRUD operations |
| `platform-agent-run` | platformAgentRun CRUD operations |
| `platform-agent-run-workspace` | platformAgentRunWorkspace CRUD operations |
| `platform-agent-task` | platformAgentTask CRUD operations |
| `platform-agent-thread` | platformAgentThread CRUD operations |
| `platform-agent-thread-read` | platformAgentThreadRead CRUD operations |
| `embed-text` | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `rag-query` | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `agent-event-append` | agentEventAppend |
| `agent-thread-mark-read` | agentThreadMarkRead |
| `org-agent-event-append` | orgAgentEventAppend |
| `org-agent-thread-mark-read` | orgAgentThreadMarkRead |
| `platform-agent-event-append` | platformAgentEventAppend |
| `platform-agent-thread-mark-read` | platformAgentThreadMarkRead |
| `provision-bucket` | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |

## Infrastructure Commands

### `context`

Manage named API contexts (kubectl-style).

| Subcommand | Description |
|------------|-------------|
| `create <name> --endpoint <url>` | Create a new context |
| `list` | List all contexts |
| `use <name>` | Set the active context |
| `current` | Show current context |
| `delete <name>` | Delete a context |

Configuration is stored at `~/.csdk/config/`.

### `auth`

Manage authentication tokens per context.

| Subcommand | Description |
|------------|-------------|
| `set-token <token>` | Store bearer token for current context |
| `status` | Show auth status across all contexts |
| `logout` | Remove credentials for current context |

### `config`

Manage per-context key-value configuration variables.

| Subcommand | Description |
|------------|-------------|
| `get <key>` | Get a config value |
| `set <key> <value>` | Set a config value |
| `list` | List all config values |
| `delete <key>` | Delete a config value |

Variables are scoped to the active context and stored at `~/.csdk/config/`.

## Table Commands

### `agent`

CRUD operations for Agent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agent records |
| `find-first` | Find first matching agent record |
| `get` | Get a agent by id |
| `create` | Create a new agent |
| `update` | Update an existing agent |
| `delete` | Delete a agent |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `id` | UUID |
| `isEphemeral` | Boolean |
| `name` | String |
| `ownerId` | UUID |
| `parentId` | UUID |
| `personaId` | UUID |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `status` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |

**Required create fields:** `databaseId`, `name`
**Optional create fields (backend defaults):** `config`, `isEphemeral`, `ownerId`, `parentId`, `personaId`, `profilePicture`, `status`, `systemPrompt`

### `agent-event`

CRUD operations for AgentEvent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentEvent records |
| `find-first` | Find first matching agentEvent record |
| `get` | Get a agentEvent by id |
| `create` | Create a new agentEvent |
| `update` | Update an existing agentEvent |
| `delete` | Delete a agentEvent |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `appendKey` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `entry` | JSON |
| `id` | UUID |
| `recordedAt` | Datetime |
| `runId` | UUID |
| `seq` | Int |
| `transcriptFormat` | String |
| `transcriptVersion` | Int |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `databaseId`, `entry`, `recordedAt`, `runId`, `seq`, `transcriptVersion`, `visibility`
**Optional create fields (backend defaults):** `appendKey`, `transcriptFormat`

### `agent-message`

CRUD operations for AgentMessage records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentMessage records |
| `find-first` | Find first matching agentMessage record |
| `get` | Get a agentMessage by id |
| `create` | Create a new agentMessage |
| `update` | Update an existing agentMessage |
| `delete` | Delete a agentMessage |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `agentId` | UUID |
| `attachments` | Upload |
| `attachmentsUrl` | String |
| `attachmentsVersions` | FileVersion |
| `authorRole` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `deliveredRunId` | UUID |
| `id` | UUID |
| `kind` | String |
| `model` | String |
| `parts` | JSON |
| `threadId` | UUID |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `authorRole`, `databaseId`, `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `agentId`, `attachments`, `deliveredRunId`, `kind`, `model`, `parts`

### `agent-persona`

CRUD operations for AgentPersona records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentPersona records |
| `find-first` | Find first matching agentPersona record |
| `get` | Get a agentPersona by id |
| `create` | Create a new agentPersona |
| `update` | Update an existing agentPersona |
| `delete` | Delete a agentPersona |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `description` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `name` | String |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `slug` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `databaseId`, `name`, `slug`
**Optional create fields (backend defaults):** `config`, `createdBy`, `createdByPrincipal`, `description`, `isActive`, `profilePicture`, `systemPrompt`, `updatedBy`, `updatedByPrincipal`

### `agent-persona-resource`

CRUD operations for AgentPersonaResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentPersonaResource records |
| `find-first` | Find first matching agentPersonaResource record |
| `get` | Get a agentPersonaResource by id |
| `create` | Create a new agentPersonaResource |
| `update` | Update an existing agentPersonaResource |
| `delete` | Delete a agentPersonaResource |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `id` | UUID |
| `personaId` | UUID |
| `position` | Int |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `databaseId`, `personaId`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `position`, `updatedBy`, `updatedByPrincipal`

### `agent-plan`

CRUD operations for AgentPlan records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentPlan records |
| `find-first` | Find first matching agentPlan record |
| `get` | Get a agentPlan by id |
| `create` | Create a new agentPlan |
| `update` | Update an existing agentPlan |
| `delete` | Delete a agentPlan |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `description` | String |
| `id` | UUID |
| `ownerId` | UUID |
| `status` | String |
| `threadId` | UUID |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `databaseId`, `threadId`, `title`, `visibility`
**Optional create fields (backend defaults):** `description`, `ownerId`, `status`

### `agent-prompt`

CRUD operations for AgentPrompt records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentPrompt records |
| `find-first` | Find first matching agentPrompt record |
| `get` | Get a agentPrompt by id |
| `create` | Create a new agentPrompt |
| `update` | Update an existing agentPrompt |
| `delete` | Delete a agentPrompt |

**Fields:**

| Field | Type |
|-------|------|
| `content` | String |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `description` | String |
| `id` | UUID |
| `isDefault` | Boolean |
| `metadata` | JSON |
| `name` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `content`, `databaseId`, `name`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `description`, `isDefault`, `metadata`, `updatedBy`, `updatedByPrincipal`

### `agent-resource-chunk`

CRUD operations for AgentResourceChunk records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentResourceChunk records |
| `find-first` | Find first matching agentResourceChunk record |
| `search <query>` | Search agentResourceChunk records |
| `get` | Get a agentResourceChunk by id |
| `create` | Create a new agentResourceChunk |
| `update` | Update an existing agentResourceChunk |
| `delete` | Delete a agentResourceChunk |

**Fields:**

| Field | Type |
|-------|------|
| `agentResourceId` | UUID |
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `chunkIndex` | Int |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `embedding` | Vector |
| `embeddingVectorDistance` | Float |
| `id` | UUID |
| `langCode` | String |
| `langCodeTrgmSimilarity` | Float |
| `metadata` | JSON |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `updatedAt` | Datetime |

**Required create fields:** `agentResourceId`, `body`
**Optional create fields (backend defaults):** `chunkIndex`, `databaseId`, `embedding`, `langCode`, `metadata`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `bodyTrgmSimilarity`, `langCodeTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk agent-resource-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select body,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk agent-resource-chunk search "semantic query" --auto-embed --select body,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk agent-resource-chunk list --where.embedding.vector "semantic query" --auto-embed --select body,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk agent-resource-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk agent-resource-chunk update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk agent-resource-chunk list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select body,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLangCode`):*
```bash
csdk agent-resource-chunk list --where.trgmLangCode.value "approximate query" --where.trgmLangCode.threshold 0.3 --select body,langCodeTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk agent-resource-chunk list --where.search "search query" --select body,searchTsvRank
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk agent-resource-chunk list --where.unifiedSearch "search query" --select body,bodyTrgmSimilarity,langCodeTrgmSimilarity,searchTsvRank,searchScore
```

*Search with pagination and field projection:*
```bash
csdk agent-resource-chunk list --where.unifiedSearch "query" --limit 10 --select id,body,searchScore
csdk agent-resource-chunk search "query" --limit 10 --select id,body,searchScore
```


### `agent-resource`

CRUD operations for AgentResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentResource records |
| `find-first` | Find first matching agentResource record |
| `search <query>` | Search agentResource records |
| `get` | Get a agentResource by id |
| `create` | Create a new agentResource |
| `update` | Update an existing agentResource |
| `delete` | Delete a agentResource |

**Fields:**

| Field | Type |
|-------|------|
| `allowedTools` | String |
| `allowedToolsTrgmSimilarity` | Float |
| `alwaysOn` | Boolean |
| `archivedAt` | Datetime |
| `argumentHint` | String |
| `argumentHintTrgmSimilarity` | Float |
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `compatibility` | String |
| `compatibilityTrgmSimilarity` | Float |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `description` | String |
| `descriptionTrgmSimilarity` | Float |
| `disableModelInvocation` | Boolean |
| `embedding` | Vector |
| `embeddingModel` | String |
| `embeddingModelTrgmSimilarity` | Float |
| `embeddingUpdatedAt` | Datetime |
| `embeddingVectorDistance` | Float |
| `id` | UUID |
| `isActive` | Boolean |
| `isArchived` | Boolean |
| `keywords` | String |
| `kind` | String |
| `kindTrgmSimilarity` | Float |
| `license` | String |
| `licenseTrgmSimilarity` | Float |
| `metadata` | JSON |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `slug` | String |
| `title` | String |
| `titleTrgmSimilarity` | Float |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `body`, `databaseId`, `slug`, `title`
**Optional create fields (backend defaults):** `allowedTools`, `alwaysOn`, `archivedAt`, `argumentHint`, `compatibility`, `createdBy`, `createdByPrincipal`, `description`, `disableModelInvocation`, `embedding`, `isActive`, `isArchived`, `keywords`, `kind`, `license`, `metadata`, `updatedBy`, `updatedByPrincipal`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `allowedToolsTrgmSimilarity`, `argumentHintTrgmSimilarity`, `bodyTrgmSimilarity`, `compatibilityTrgmSimilarity`, `descriptionTrgmSimilarity`, `embeddingModelTrgmSimilarity`, `kindTrgmSimilarity`, `licenseTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`, `titleTrgmSimilarity`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk agent-resource list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select title,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk agent-resource search "semantic query" --auto-embed --select title,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk agent-resource list --where.embedding.vector "semantic query" --auto-embed --select title,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk agent-resource create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk agent-resource update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmAllowedTools`):*
```bash
csdk agent-resource list --where.trgmAllowedTools.value "approximate query" --where.trgmAllowedTools.threshold 0.3 --select title,allowedToolsTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmArgumentHint`):*
```bash
csdk agent-resource list --where.trgmArgumentHint.value "approximate query" --where.trgmArgumentHint.threshold 0.3 --select title,argumentHintTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk agent-resource list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select title,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmCompatibility`):*
```bash
csdk agent-resource list --where.trgmCompatibility.value "approximate query" --where.trgmCompatibility.threshold 0.3 --select title,compatibilityTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmDescription`):*
```bash
csdk agent-resource list --where.trgmDescription.value "approximate query" --where.trgmDescription.threshold 0.3 --select title,descriptionTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmEmbeddingModel`):*
```bash
csdk agent-resource list --where.trgmEmbeddingModel.value "approximate query" --where.trgmEmbeddingModel.threshold 0.3 --select title,embeddingModelTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmKind`):*
```bash
csdk agent-resource list --where.trgmKind.value "approximate query" --where.trgmKind.threshold 0.3 --select title,kindTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLicense`):*
```bash
csdk agent-resource list --where.trgmLicense.value "approximate query" --where.trgmLicense.threshold 0.3 --select title,licenseTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk agent-resource list --where.search "search query" --select title,searchTsvRank
```

*Fuzzy search via trigram similarity (`trgmTitle`):*
```bash
csdk agent-resource list --where.trgmTitle.value "approximate query" --where.trgmTitle.threshold 0.3 --select title,titleTrgmSimilarity
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk agent-resource list --where.unifiedSearch "search query" --select title,allowedToolsTrgmSimilarity,argumentHintTrgmSimilarity,bodyTrgmSimilarity,compatibilityTrgmSimilarity,descriptionTrgmSimilarity,embeddingModelTrgmSimilarity,kindTrgmSimilarity,licenseTrgmSimilarity,searchTsvRank,searchScore,titleTrgmSimilarity
```

*Search with pagination and field projection:*
```bash
csdk agent-resource list --where.unifiedSearch "query" --limit 10 --select id,title,searchScore
csdk agent-resource search "query" --limit 10 --select id,title,searchScore
```


### `agent-resource-file`

CRUD operations for AgentResourceFile records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentResourceFile records |
| `find-first` | Find first matching agentResourceFile record |
| `get` | Get a agentResourceFile by id |
| `create` | Create a new agentResourceFile |
| `update` | Update an existing agentResourceFile |
| `delete` | Delete a agentResourceFile |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `file` | Upload |
| `fileUrl` | String |
| `fileVersions` | FileVersion |
| `id` | UUID |
| `path` | String |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `databaseId`, `file`, `path`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `updatedBy`, `updatedByPrincipal`

### `agent-resource-repository`

CRUD operations for AgentResourceRepository records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentResourceRepository records |
| `find-first` | Find first matching agentResourceRepository record |
| `get` | Get a agentResourceRepository by id |
| `create` | Create a new agentResourceRepository |
| `update` | Update an existing agentResourceRepository |
| `delete` | Delete a agentResourceRepository |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `databaseId` | UUID |
| `id` | UUID |
| `priority` | Int |
| `repositoryId` | UUID |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `databaseId`, `repositoryId`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `priority`, `updatedBy`, `updatedByPrincipal`

### `agent-run`

CRUD operations for AgentRun records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentRun records |
| `find-first` | Find first matching agentRun record |
| `get` | Get a agentRun by id |
| `create` | Create a new agentRun |
| `update` | Update an existing agentRun |
| `delete` | Delete a agentRun |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `attempt` | Int |
| `baseCommit` | String |
| `branch` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `deadlineAt` | Datetime |
| `entityId` | UUID |
| `error` | String |
| `executionId` | UUID |
| `finishedAt` | Datetime |
| `headCommit` | String |
| `id` | UUID |
| `lastEventSeq` | Int |
| `parentRunId` | UUID |
| `placement` | String |
| `principalId` | UUID |
| `repoUrl` | String |
| `startedAt` | Datetime |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `threadId` | UUID |
| `tokenUsage` | JSON |
| `totalCost` | BigFloat |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `databaseId`, `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `artifacts`, `attempt`, `baseCommit`, `branch`, `deadlineAt`, `entityId`, `error`, `executionId`, `finishedAt`, `headCommit`, `lastEventSeq`, `parentRunId`, `placement`, `principalId`, `repoUrl`, `startedAt`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `tokenUsage`, `totalCost`

### `agent-run-workspace`

CRUD operations for AgentRunWorkspace records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentRunWorkspace records |
| `find-first` | Find first matching agentRunWorkspace record |
| `get` | Get a agentRunWorkspace by id |
| `create` | Create a new agentRunWorkspace |
| `update` | Update an existing agentRunWorkspace |
| `delete` | Delete a agentRunWorkspace |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `baseBranch` | String |
| `baseCommit` | String |
| `branch` | String |
| `clonedAt` | Datetime |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `headCommit` | String |
| `id` | UUID |
| `lastUsedAt` | Datetime |
| `ordinal` | Int |
| `provider` | String |
| `publication` | String |
| `repo` | String |
| `repositoryId` | UUID |
| `runId` | UUID |
| `state` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `baseBranch`, `branch`, `databaseId`, `provider`, `repo`, `runId`, `visibility`
**Optional create fields (backend defaults):** `artifacts`, `baseCommit`, `clonedAt`, `headCommit`, `lastUsedAt`, `ordinal`, `publication`, `repositoryId`, `state`

### `agent-task`

CRUD operations for AgentTask records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentTask records |
| `find-first` | Find first matching agentTask record |
| `get` | Get a agentTask by id |
| `create` | Create a new agentTask |
| `update` | Update an existing agentTask |
| `delete` | Delete a agentTask |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `approvalFeedback` | String |
| `approvalStatus` | String |
| `approvedAt` | Datetime |
| `approvedBy` | UUID |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `description` | String |
| `error` | String |
| `id` | UUID |
| `orderIndex` | Int |
| `planId` | UUID |
| `requiresApproval` | Boolean |
| `source` | String |
| `status` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `databaseId`, `description`, `planId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `approvalFeedback`, `approvalStatus`, `approvedAt`, `approvedBy`, `error`, `orderIndex`, `requiresApproval`, `source`, `status`

### `agent-thread`

CRUD operations for AgentThread records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentThread records |
| `find-first` | Find first matching agentThread record |
| `get` | Get a agentThread by id |
| `create` | Create a new agentThread |
| `update` | Update an existing agentThread |
| `delete` | Delete a agentThread |

**Fields:**

| Field | Type |
|-------|------|
| `agentId` | UUID |
| `agentMode` | String |
| `archivedAt` | Datetime |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `id` | UUID |
| `isArchived` | Boolean |
| `machineId` | UUID |
| `maxHandoffs` | Int |
| `mode` | String |
| `model` | String |
| `ownerId` | UUID |
| `parentThreadId` | UUID |
| `permissionMode` | String |
| `promptTemplateId` | UUID |
| `refs` | JSON |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `systemPrompt` | String |
| `tags` | String |
| `thinkingLevel` | String |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `databaseId`
**Optional create fields (backend defaults):** `agentId`, `agentMode`, `archivedAt`, `isArchived`, `machineId`, `maxHandoffs`, `mode`, `model`, `ownerId`, `parentThreadId`, `permissionMode`, `promptTemplateId`, `refs`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `systemPrompt`, `tags`, `thinkingLevel`, `title`, `visibility`

### `agent-thread-participant`

CRUD operations for AgentThreadParticipant records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentThreadParticipant records |
| `find-first` | Find first matching agentThreadParticipant record |
| `get` | Get a agentThreadParticipant by id |
| `create` | Create a new agentThreadParticipant |
| `update` | Update an existing agentThreadParticipant |
| `delete` | Delete a agentThreadParticipant |

**Fields:**

| Field | Type |
|-------|------|
| `agentId` | UUID |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `id` | UUID |
| `ownerId` | UUID |
| `threadId` | UUID |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `agentId`, `databaseId`, `ownerId`, `threadId`, `visibility`

### `agent-thread-read`

CRUD operations for AgentThreadRead records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all agentThreadRead records |
| `find-first` | Find first matching agentThreadRead record |
| `get` | Get a agentThreadRead by id |
| `create` | Create a new agentThreadRead |
| `update` | Update an existing agentThreadRead |
| `delete` | Delete a agentThreadRead |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `databaseId` | UUID |
| `id` | UUID |
| `seenAt` | Datetime |
| `threadId` | UUID |
| `visibility` | String |

**Required create fields:** `actorId`, `databaseId`, `seenAt`, `threadId`, `visibility`

### `org-agent`

CRUD operations for OrgAgent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgent records |
| `find-first` | Find first matching orgAgent record |
| `get` | Get a orgAgent by id |
| `create` | Create a new orgAgent |
| `update` | Update an existing orgAgent |
| `delete` | Delete a orgAgent |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `entityId` | UUID |
| `id` | UUID |
| `isEphemeral` | Boolean |
| `name` | String |
| `ownerId` | UUID |
| `parentId` | UUID |
| `personaId` | UUID |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `status` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |

**Required create fields:** `entityId`, `name`
**Optional create fields (backend defaults):** `config`, `isEphemeral`, `ownerId`, `parentId`, `personaId`, `profilePicture`, `status`, `systemPrompt`

### `org-agent-event`

CRUD operations for OrgAgentEvent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentEvent records |
| `find-first` | Find first matching orgAgentEvent record |
| `get` | Get a orgAgentEvent by id |
| `create` | Create a new orgAgentEvent |
| `update` | Update an existing orgAgentEvent |
| `delete` | Delete a orgAgentEvent |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `appendKey` | String |
| `createdAt` | Datetime |
| `entityId` | UUID |
| `entry` | JSON |
| `id` | UUID |
| `recordedAt` | Datetime |
| `runId` | UUID |
| `seq` | Int |
| `transcriptFormat` | String |
| `transcriptVersion` | Int |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `entityId`, `entry`, `recordedAt`, `runId`, `seq`, `transcriptVersion`, `visibility`
**Optional create fields (backend defaults):** `appendKey`, `transcriptFormat`

### `org-agent-message`

CRUD operations for OrgAgentMessage records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentMessage records |
| `find-first` | Find first matching orgAgentMessage record |
| `get` | Get a orgAgentMessage by id |
| `create` | Create a new orgAgentMessage |
| `update` | Update an existing orgAgentMessage |
| `delete` | Delete a orgAgentMessage |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `agentId` | UUID |
| `attachments` | Upload |
| `attachmentsUrl` | String |
| `attachmentsVersions` | FileVersion |
| `authorRole` | String |
| `createdAt` | Datetime |
| `deliveredRunId` | UUID |
| `entityId` | UUID |
| `id` | UUID |
| `kind` | String |
| `model` | String |
| `parts` | JSON |
| `threadId` | UUID |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `authorRole`, `entityId`, `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `agentId`, `attachments`, `deliveredRunId`, `kind`, `model`, `parts`

### `org-agent-persona`

CRUD operations for OrgAgentPersona records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentPersona records |
| `find-first` | Find first matching orgAgentPersona record |
| `get` | Get a orgAgentPersona by id |
| `create` | Create a new orgAgentPersona |
| `update` | Update an existing orgAgentPersona |
| `delete` | Delete a orgAgentPersona |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `entityId` | UUID |
| `id` | UUID |
| `isActive` | Boolean |
| `name` | String |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `slug` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `entityId`, `name`, `slug`
**Optional create fields (backend defaults):** `config`, `createdBy`, `createdByPrincipal`, `description`, `isActive`, `profilePicture`, `systemPrompt`, `updatedBy`, `updatedByPrincipal`

### `org-agent-persona-resource`

CRUD operations for OrgAgentPersonaResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentPersonaResource records |
| `find-first` | Find first matching orgAgentPersonaResource record |
| `get` | Get a orgAgentPersonaResource by id |
| `create` | Create a new orgAgentPersonaResource |
| `update` | Update an existing orgAgentPersonaResource |
| `delete` | Delete a orgAgentPersonaResource |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `entityId` | UUID |
| `id` | UUID |
| `personaId` | UUID |
| `position` | Int |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `entityId`, `personaId`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `position`, `updatedBy`, `updatedByPrincipal`

### `org-agent-plan`

CRUD operations for OrgAgentPlan records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentPlan records |
| `find-first` | Find first matching orgAgentPlan record |
| `get` | Get a orgAgentPlan by id |
| `create` | Create a new orgAgentPlan |
| `update` | Update an existing orgAgentPlan |
| `delete` | Delete a orgAgentPlan |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `description` | String |
| `entityId` | UUID |
| `id` | UUID |
| `ownerId` | UUID |
| `status` | String |
| `threadId` | UUID |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `entityId`, `threadId`, `title`, `visibility`
**Optional create fields (backend defaults):** `description`, `ownerId`, `status`

### `org-agent-prompt`

CRUD operations for OrgAgentPrompt records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentPrompt records |
| `find-first` | Find first matching orgAgentPrompt record |
| `get` | Get a orgAgentPrompt by id |
| `create` | Create a new orgAgentPrompt |
| `update` | Update an existing orgAgentPrompt |
| `delete` | Delete a orgAgentPrompt |

**Fields:**

| Field | Type |
|-------|------|
| `content` | String |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `entityId` | UUID |
| `id` | UUID |
| `isDefault` | Boolean |
| `metadata` | JSON |
| `name` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `content`, `entityId`, `name`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `description`, `isDefault`, `metadata`, `updatedBy`, `updatedByPrincipal`

### `org-agent-resource-chunk`

CRUD operations for OrgAgentResourceChunk records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentResourceChunk records |
| `find-first` | Find first matching orgAgentResourceChunk record |
| `search <query>` | Search orgAgentResourceChunk records |
| `get` | Get a orgAgentResourceChunk by id |
| `create` | Create a new orgAgentResourceChunk |
| `update` | Update an existing orgAgentResourceChunk |
| `delete` | Delete a orgAgentResourceChunk |

**Fields:**

| Field | Type |
|-------|------|
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `chunkIndex` | Int |
| `createdAt` | Datetime |
| `embedding` | Vector |
| `embeddingVectorDistance` | Float |
| `entityId` | UUID |
| `id` | UUID |
| `langCode` | String |
| `langCodeTrgmSimilarity` | Float |
| `metadata` | JSON |
| `orgAgentResourceId` | UUID |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `updatedAt` | Datetime |

**Required create fields:** `body`, `orgAgentResourceId`
**Optional create fields (backend defaults):** `chunkIndex`, `embedding`, `entityId`, `langCode`, `metadata`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `bodyTrgmSimilarity`, `langCodeTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk org-agent-resource-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select body,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk search "semantic query" --auto-embed --select body,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk list --where.embedding.vector "semantic query" --auto-embed --select body,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk org-agent-resource-chunk list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select body,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLangCode`):*
```bash
csdk org-agent-resource-chunk list --where.trgmLangCode.value "approximate query" --where.trgmLangCode.threshold 0.3 --select body,langCodeTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk org-agent-resource-chunk list --where.search "search query" --select body,searchTsvRank
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk org-agent-resource-chunk list --where.unifiedSearch "search query" --select body,bodyTrgmSimilarity,langCodeTrgmSimilarity,searchTsvRank,searchScore
```

*Search with pagination and field projection:*
```bash
csdk org-agent-resource-chunk list --where.unifiedSearch "query" --limit 10 --select id,body,searchScore
csdk org-agent-resource-chunk search "query" --limit 10 --select id,body,searchScore
```


### `org-agent-resource`

CRUD operations for OrgAgentResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentResource records |
| `find-first` | Find first matching orgAgentResource record |
| `search <query>` | Search orgAgentResource records |
| `get` | Get a orgAgentResource by id |
| `create` | Create a new orgAgentResource |
| `update` | Update an existing orgAgentResource |
| `delete` | Delete a orgAgentResource |

**Fields:**

| Field | Type |
|-------|------|
| `allowedTools` | String |
| `allowedToolsTrgmSimilarity` | Float |
| `alwaysOn` | Boolean |
| `archivedAt` | Datetime |
| `argumentHint` | String |
| `argumentHintTrgmSimilarity` | Float |
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `compatibility` | String |
| `compatibilityTrgmSimilarity` | Float |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `descriptionTrgmSimilarity` | Float |
| `disableModelInvocation` | Boolean |
| `embedding` | Vector |
| `embeddingModel` | String |
| `embeddingModelTrgmSimilarity` | Float |
| `embeddingUpdatedAt` | Datetime |
| `embeddingVectorDistance` | Float |
| `entityId` | UUID |
| `id` | UUID |
| `isActive` | Boolean |
| `isArchived` | Boolean |
| `keywords` | String |
| `kind` | String |
| `kindTrgmSimilarity` | Float |
| `license` | String |
| `licenseTrgmSimilarity` | Float |
| `metadata` | JSON |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `slug` | String |
| `title` | String |
| `titleTrgmSimilarity` | Float |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `body`, `entityId`, `slug`, `title`
**Optional create fields (backend defaults):** `allowedTools`, `alwaysOn`, `archivedAt`, `argumentHint`, `compatibility`, `createdBy`, `createdByPrincipal`, `description`, `disableModelInvocation`, `embedding`, `isActive`, `isArchived`, `keywords`, `kind`, `license`, `metadata`, `updatedBy`, `updatedByPrincipal`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `allowedToolsTrgmSimilarity`, `argumentHintTrgmSimilarity`, `bodyTrgmSimilarity`, `compatibilityTrgmSimilarity`, `descriptionTrgmSimilarity`, `embeddingModelTrgmSimilarity`, `kindTrgmSimilarity`, `licenseTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`, `titleTrgmSimilarity`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk org-agent-resource list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select title,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk org-agent-resource search "semantic query" --auto-embed --select title,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk org-agent-resource list --where.embedding.vector "semantic query" --auto-embed --select title,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk org-agent-resource create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk org-agent-resource update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmAllowedTools`):*
```bash
csdk org-agent-resource list --where.trgmAllowedTools.value "approximate query" --where.trgmAllowedTools.threshold 0.3 --select title,allowedToolsTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmArgumentHint`):*
```bash
csdk org-agent-resource list --where.trgmArgumentHint.value "approximate query" --where.trgmArgumentHint.threshold 0.3 --select title,argumentHintTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk org-agent-resource list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select title,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmCompatibility`):*
```bash
csdk org-agent-resource list --where.trgmCompatibility.value "approximate query" --where.trgmCompatibility.threshold 0.3 --select title,compatibilityTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmDescription`):*
```bash
csdk org-agent-resource list --where.trgmDescription.value "approximate query" --where.trgmDescription.threshold 0.3 --select title,descriptionTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmEmbeddingModel`):*
```bash
csdk org-agent-resource list --where.trgmEmbeddingModel.value "approximate query" --where.trgmEmbeddingModel.threshold 0.3 --select title,embeddingModelTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmKind`):*
```bash
csdk org-agent-resource list --where.trgmKind.value "approximate query" --where.trgmKind.threshold 0.3 --select title,kindTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLicense`):*
```bash
csdk org-agent-resource list --where.trgmLicense.value "approximate query" --where.trgmLicense.threshold 0.3 --select title,licenseTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk org-agent-resource list --where.search "search query" --select title,searchTsvRank
```

*Fuzzy search via trigram similarity (`trgmTitle`):*
```bash
csdk org-agent-resource list --where.trgmTitle.value "approximate query" --where.trgmTitle.threshold 0.3 --select title,titleTrgmSimilarity
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk org-agent-resource list --where.unifiedSearch "search query" --select title,allowedToolsTrgmSimilarity,argumentHintTrgmSimilarity,bodyTrgmSimilarity,compatibilityTrgmSimilarity,descriptionTrgmSimilarity,embeddingModelTrgmSimilarity,kindTrgmSimilarity,licenseTrgmSimilarity,searchTsvRank,searchScore,titleTrgmSimilarity
```

*Search with pagination and field projection:*
```bash
csdk org-agent-resource list --where.unifiedSearch "query" --limit 10 --select id,title,searchScore
csdk org-agent-resource search "query" --limit 10 --select id,title,searchScore
```


### `org-agent-run`

CRUD operations for OrgAgentRun records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentRun records |
| `find-first` | Find first matching orgAgentRun record |
| `get` | Get a orgAgentRun by id |
| `create` | Create a new orgAgentRun |
| `update` | Update an existing orgAgentRun |
| `delete` | Delete a orgAgentRun |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `attempt` | Int |
| `baseCommit` | String |
| `branch` | String |
| `createdAt` | Datetime |
| `deadlineAt` | Datetime |
| `entityId` | UUID |
| `error` | String |
| `executionId` | UUID |
| `finishedAt` | Datetime |
| `headCommit` | String |
| `id` | UUID |
| `lastEventSeq` | Int |
| `parentRunId` | UUID |
| `placement` | String |
| `principalId` | UUID |
| `repoUrl` | String |
| `startedAt` | Datetime |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `threadId` | UUID |
| `tokenUsage` | JSON |
| `totalCost` | BigFloat |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `entityId`, `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `artifacts`, `attempt`, `baseCommit`, `branch`, `deadlineAt`, `error`, `executionId`, `finishedAt`, `headCommit`, `lastEventSeq`, `parentRunId`, `placement`, `principalId`, `repoUrl`, `startedAt`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `tokenUsage`, `totalCost`

### `org-agent-run-workspace`

CRUD operations for OrgAgentRunWorkspace records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentRunWorkspace records |
| `find-first` | Find first matching orgAgentRunWorkspace record |
| `get` | Get a orgAgentRunWorkspace by id |
| `create` | Create a new orgAgentRunWorkspace |
| `update` | Update an existing orgAgentRunWorkspace |
| `delete` | Delete a orgAgentRunWorkspace |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `baseBranch` | String |
| `baseCommit` | String |
| `branch` | String |
| `clonedAt` | Datetime |
| `createdAt` | Datetime |
| `entityId` | UUID |
| `headCommit` | String |
| `id` | UUID |
| `lastUsedAt` | Datetime |
| `ordinal` | Int |
| `provider` | String |
| `publication` | String |
| `repo` | String |
| `runId` | UUID |
| `state` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `baseBranch`, `branch`, `entityId`, `provider`, `repo`, `runId`, `visibility`
**Optional create fields (backend defaults):** `artifacts`, `baseCommit`, `clonedAt`, `headCommit`, `lastUsedAt`, `ordinal`, `publication`, `state`

### `org-agent-task`

CRUD operations for OrgAgentTask records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentTask records |
| `find-first` | Find first matching orgAgentTask record |
| `get` | Get a orgAgentTask by id |
| `create` | Create a new orgAgentTask |
| `update` | Update an existing orgAgentTask |
| `delete` | Delete a orgAgentTask |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `approvalFeedback` | String |
| `approvalStatus` | String |
| `approvedAt` | Datetime |
| `approvedBy` | UUID |
| `createdAt` | Datetime |
| `description` | String |
| `entityId` | UUID |
| `error` | String |
| `id` | UUID |
| `orderIndex` | Int |
| `planId` | UUID |
| `requiresApproval` | Boolean |
| `source` | String |
| `status` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `description`, `entityId`, `planId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `approvalFeedback`, `approvalStatus`, `approvedAt`, `approvedBy`, `error`, `orderIndex`, `requiresApproval`, `source`, `status`

### `org-agent-thread`

CRUD operations for OrgAgentThread records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentThread records |
| `find-first` | Find first matching orgAgentThread record |
| `get` | Get a orgAgentThread by id |
| `create` | Create a new orgAgentThread |
| `update` | Update an existing orgAgentThread |
| `delete` | Delete a orgAgentThread |

**Fields:**

| Field | Type |
|-------|------|
| `agentId` | UUID |
| `archivedAt` | Datetime |
| `createdAt` | Datetime |
| `entityId` | UUID |
| `id` | UUID |
| `isArchived` | Boolean |
| `mode` | String |
| `model` | String |
| `ownerId` | UUID |
| `parentThreadId` | UUID |
| `permissionMode` | String |
| `promptTemplateId` | UUID |
| `refs` | JSON |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `systemPrompt` | String |
| `tags` | String |
| `thinkingLevel` | String |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `entityId`
**Optional create fields (backend defaults):** `agentId`, `archivedAt`, `isArchived`, `mode`, `model`, `ownerId`, `parentThreadId`, `permissionMode`, `promptTemplateId`, `refs`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `systemPrompt`, `tags`, `thinkingLevel`, `title`, `visibility`

### `org-agent-thread-read`

CRUD operations for OrgAgentThreadRead records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgAgentThreadRead records |
| `find-first` | Find first matching orgAgentThreadRead record |
| `get` | Get a orgAgentThreadRead by id |
| `create` | Create a new orgAgentThreadRead |
| `update` | Update an existing orgAgentThreadRead |
| `delete` | Delete a orgAgentThreadRead |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `entityId` | UUID |
| `id` | UUID |
| `seenAt` | Datetime |
| `threadId` | UUID |
| `visibility` | String |

**Required create fields:** `actorId`, `entityId`, `seenAt`, `threadId`, `visibility`

### `platform-agent`

CRUD operations for PlatformAgent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgent records |
| `find-first` | Find first matching platformAgent record |
| `get` | Get a platformAgent by id |
| `create` | Create a new platformAgent |
| `update` | Update an existing platformAgent |
| `delete` | Delete a platformAgent |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `id` | UUID |
| `isEphemeral` | Boolean |
| `name` | String |
| `ownerId` | UUID |
| `parentId` | UUID |
| `personaId` | UUID |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `status` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `config`, `isEphemeral`, `ownerId`, `parentId`, `personaId`, `profilePicture`, `status`, `systemPrompt`

### `platform-agent-event`

CRUD operations for PlatformAgentEvent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentEvent records |
| `find-first` | Find first matching platformAgentEvent record |
| `get` | Get a platformAgentEvent by id |
| `create` | Create a new platformAgentEvent |
| `update` | Update an existing platformAgentEvent |
| `delete` | Delete a platformAgentEvent |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `appendKey` | String |
| `createdAt` | Datetime |
| `entry` | JSON |
| `id` | UUID |
| `recordedAt` | Datetime |
| `runId` | UUID |
| `seq` | Int |
| `transcriptFormat` | String |
| `transcriptVersion` | Int |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `entry`, `recordedAt`, `runId`, `seq`, `transcriptVersion`, `visibility`
**Optional create fields (backend defaults):** `appendKey`, `transcriptFormat`

### `platform-agent-message`

CRUD operations for PlatformAgentMessage records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentMessage records |
| `find-first` | Find first matching platformAgentMessage record |
| `get` | Get a platformAgentMessage by id |
| `create` | Create a new platformAgentMessage |
| `update` | Update an existing platformAgentMessage |
| `delete` | Delete a platformAgentMessage |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `agentId` | UUID |
| `attachments` | Upload |
| `attachmentsUrl` | String |
| `attachmentsVersions` | FileVersion |
| `authorRole` | String |
| `createdAt` | Datetime |
| `deliveredRunId` | UUID |
| `id` | UUID |
| `kind` | String |
| `model` | String |
| `parts` | JSON |
| `threadId` | UUID |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `authorRole`, `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `agentId`, `attachments`, `deliveredRunId`, `kind`, `model`, `parts`

### `platform-agent-persona`

CRUD operations for PlatformAgentPersona records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentPersona records |
| `find-first` | Find first matching platformAgentPersona record |
| `get` | Get a platformAgentPersona by id |
| `create` | Create a new platformAgentPersona |
| `update` | Update an existing platformAgentPersona |
| `delete` | Delete a platformAgentPersona |

**Fields:**

| Field | Type |
|-------|------|
| `config` | JSON |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `name` | String |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `slug` | String |
| `systemPrompt` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `name`, `slug`
**Optional create fields (backend defaults):** `config`, `createdBy`, `createdByPrincipal`, `description`, `isActive`, `profilePicture`, `systemPrompt`, `updatedBy`, `updatedByPrincipal`

### `platform-agent-persona-resource`

CRUD operations for PlatformAgentPersonaResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentPersonaResource records |
| `find-first` | Find first matching platformAgentPersonaResource record |
| `get` | Get a platformAgentPersonaResource by id |
| `create` | Create a new platformAgentPersonaResource |
| `update` | Update an existing platformAgentPersonaResource |
| `delete` | Delete a platformAgentPersonaResource |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `id` | UUID |
| `personaId` | UUID |
| `position` | Int |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `personaId`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `position`, `updatedBy`, `updatedByPrincipal`

### `platform-agent-plan`

CRUD operations for PlatformAgentPlan records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentPlan records |
| `find-first` | Find first matching platformAgentPlan record |
| `get` | Get a platformAgentPlan by id |
| `create` | Create a new platformAgentPlan |
| `update` | Update an existing platformAgentPlan |
| `delete` | Delete a platformAgentPlan |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `description` | String |
| `id` | UUID |
| `ownerId` | UUID |
| `status` | String |
| `threadId` | UUID |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `threadId`, `title`, `visibility`
**Optional create fields (backend defaults):** `description`, `ownerId`, `status`

### `platform-agent-prompt`

CRUD operations for PlatformAgentPrompt records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentPrompt records |
| `find-first` | Find first matching platformAgentPrompt record |
| `get` | Get a platformAgentPrompt by id |
| `create` | Create a new platformAgentPrompt |
| `update` | Update an existing platformAgentPrompt |
| `delete` | Delete a platformAgentPrompt |

**Fields:**

| Field | Type |
|-------|------|
| `content` | String |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `id` | UUID |
| `isDefault` | Boolean |
| `metadata` | JSON |
| `name` | String |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `content`, `name`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `description`, `isDefault`, `metadata`, `updatedBy`, `updatedByPrincipal`

### `platform-agent-resource-chunk`

CRUD operations for PlatformAgentResourceChunk records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentResourceChunk records |
| `find-first` | Find first matching platformAgentResourceChunk record |
| `search <query>` | Search platformAgentResourceChunk records |
| `get` | Get a platformAgentResourceChunk by id |
| `create` | Create a new platformAgentResourceChunk |
| `update` | Update an existing platformAgentResourceChunk |
| `delete` | Delete a platformAgentResourceChunk |

**Fields:**

| Field | Type |
|-------|------|
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `chunkIndex` | Int |
| `createdAt` | Datetime |
| `embedding` | Vector |
| `embeddingVectorDistance` | Float |
| `id` | UUID |
| `langCode` | String |
| `langCodeTrgmSimilarity` | Float |
| `metadata` | JSON |
| `platformAgentResourceId` | UUID |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `updatedAt` | Datetime |

**Required create fields:** `body`, `platformAgentResourceId`
**Optional create fields (backend defaults):** `chunkIndex`, `embedding`, `langCode`, `metadata`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `bodyTrgmSimilarity`, `langCodeTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-agent-resource-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select body,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk search "semantic query" --auto-embed --select body,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk list --where.embedding.vector "semantic query" --auto-embed --select body,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk platform-agent-resource-chunk list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select body,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLangCode`):*
```bash
csdk platform-agent-resource-chunk list --where.trgmLangCode.value "approximate query" --where.trgmLangCode.threshold 0.3 --select body,langCodeTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk platform-agent-resource-chunk list --where.search "search query" --select body,searchTsvRank
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk platform-agent-resource-chunk list --where.unifiedSearch "search query" --select body,bodyTrgmSimilarity,langCodeTrgmSimilarity,searchTsvRank,searchScore
```

*Search with pagination and field projection:*
```bash
csdk platform-agent-resource-chunk list --where.unifiedSearch "query" --limit 10 --select id,body,searchScore
csdk platform-agent-resource-chunk search "query" --limit 10 --select id,body,searchScore
```


### `platform-agent-resource`

CRUD operations for PlatformAgentResource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentResource records |
| `find-first` | Find first matching platformAgentResource record |
| `search <query>` | Search platformAgentResource records |
| `get` | Get a platformAgentResource by id |
| `create` | Create a new platformAgentResource |
| `update` | Update an existing platformAgentResource |
| `delete` | Delete a platformAgentResource |

**Fields:**

| Field | Type |
|-------|------|
| `allowedTools` | String |
| `allowedToolsTrgmSimilarity` | Float |
| `alwaysOn` | Boolean |
| `archivedAt` | Datetime |
| `argumentHint` | String |
| `argumentHintTrgmSimilarity` | Float |
| `body` | String |
| `bodyTrgmSimilarity` | Float |
| `compatibility` | String |
| `compatibilityTrgmSimilarity` | Float |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `description` | String |
| `descriptionTrgmSimilarity` | Float |
| `disableModelInvocation` | Boolean |
| `embedding` | Vector |
| `embeddingModel` | String |
| `embeddingModelTrgmSimilarity` | Float |
| `embeddingUpdatedAt` | Datetime |
| `embeddingVectorDistance` | Float |
| `id` | UUID |
| `isActive` | Boolean |
| `isArchived` | Boolean |
| `keywords` | String |
| `kind` | String |
| `kindTrgmSimilarity` | Float |
| `license` | String |
| `licenseTrgmSimilarity` | Float |
| `metadata` | JSON |
| `search` | FullText |
| `searchScore` | Float |
| `searchTsvRank` | Float |
| `slug` | String |
| `title` | String |
| `titleTrgmSimilarity` | Float |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `body`, `slug`, `title`
**Optional create fields (backend defaults):** `allowedTools`, `alwaysOn`, `archivedAt`, `argumentHint`, `compatibility`, `createdBy`, `createdByPrincipal`, `description`, `disableModelInvocation`, `embedding`, `isActive`, `isArchived`, `keywords`, `kind`, `license`, `metadata`, `updatedBy`, `updatedByPrincipal`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `allowedToolsTrgmSimilarity`, `argumentHintTrgmSimilarity`, `bodyTrgmSimilarity`, `compatibilityTrgmSimilarity`, `descriptionTrgmSimilarity`, `embeddingModelTrgmSimilarity`, `kindTrgmSimilarity`, `licenseTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`, `titleTrgmSimilarity`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-agent-resource list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select title,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource search "semantic query" --auto-embed --select title,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource list --where.embedding.vector "semantic query" --auto-embed --select title,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource update --embedding "new text to embed" --auto-embed
```

*Fuzzy search via trigram similarity (`trgmAllowedTools`):*
```bash
csdk platform-agent-resource list --where.trgmAllowedTools.value "approximate query" --where.trgmAllowedTools.threshold 0.3 --select title,allowedToolsTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmArgumentHint`):*
```bash
csdk platform-agent-resource list --where.trgmArgumentHint.value "approximate query" --where.trgmArgumentHint.threshold 0.3 --select title,argumentHintTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmBody`):*
```bash
csdk platform-agent-resource list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select title,bodyTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmCompatibility`):*
```bash
csdk platform-agent-resource list --where.trgmCompatibility.value "approximate query" --where.trgmCompatibility.threshold 0.3 --select title,compatibilityTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmDescription`):*
```bash
csdk platform-agent-resource list --where.trgmDescription.value "approximate query" --where.trgmDescription.threshold 0.3 --select title,descriptionTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmEmbeddingModel`):*
```bash
csdk platform-agent-resource list --where.trgmEmbeddingModel.value "approximate query" --where.trgmEmbeddingModel.threshold 0.3 --select title,embeddingModelTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmKind`):*
```bash
csdk platform-agent-resource list --where.trgmKind.value "approximate query" --where.trgmKind.threshold 0.3 --select title,kindTrgmSimilarity
```

*Fuzzy search via trigram similarity (`trgmLicense`):*
```bash
csdk platform-agent-resource list --where.trgmLicense.value "approximate query" --where.trgmLicense.threshold 0.3 --select title,licenseTrgmSimilarity
```

*Full-text search via tsvector (`search`):*
```bash
csdk platform-agent-resource list --where.search "search query" --select title,searchTsvRank
```

*Fuzzy search via trigram similarity (`trgmTitle`):*
```bash
csdk platform-agent-resource list --where.trgmTitle.value "approximate query" --where.trgmTitle.threshold 0.3 --select title,titleTrgmSimilarity
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk platform-agent-resource list --where.unifiedSearch "search query" --select title,allowedToolsTrgmSimilarity,argumentHintTrgmSimilarity,bodyTrgmSimilarity,compatibilityTrgmSimilarity,descriptionTrgmSimilarity,embeddingModelTrgmSimilarity,kindTrgmSimilarity,licenseTrgmSimilarity,searchTsvRank,searchScore,titleTrgmSimilarity
```

*Search with pagination and field projection:*
```bash
csdk platform-agent-resource list --where.unifiedSearch "query" --limit 10 --select id,title,searchScore
csdk platform-agent-resource search "query" --limit 10 --select id,title,searchScore
```


### `platform-agent-resource-file`

CRUD operations for PlatformAgentResourceFile records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentResourceFile records |
| `find-first` | Find first matching platformAgentResourceFile record |
| `get` | Get a platformAgentResourceFile by id |
| `create` | Create a new platformAgentResourceFile |
| `update` | Update an existing platformAgentResourceFile |
| `delete` | Delete a platformAgentResourceFile |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `file` | Upload |
| `fileUrl` | String |
| `fileVersions` | FileVersion |
| `id` | UUID |
| `path` | String |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `file`, `path`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `updatedBy`, `updatedByPrincipal`

### `platform-agent-resource-repository`

CRUD operations for PlatformAgentResourceRepository records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentResourceRepository records |
| `find-first` | Find first matching platformAgentResourceRepository record |
| `get` | Get a platformAgentResourceRepository by id |
| `create` | Create a new platformAgentResourceRepository |
| `update` | Update an existing platformAgentResourceRepository |
| `delete` | Delete a platformAgentResourceRepository |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `createdByPrincipal` | UUID |
| `id` | UUID |
| `priority` | Int |
| `repositoryId` | UUID |
| `resourceId` | UUID |
| `updatedAt` | Datetime |
| `updatedBy` | UUID |
| `updatedByPrincipal` | UUID |

**Required create fields:** `repositoryId`, `resourceId`
**Optional create fields (backend defaults):** `createdBy`, `createdByPrincipal`, `priority`, `updatedBy`, `updatedByPrincipal`

### `platform-agent-run`

CRUD operations for PlatformAgentRun records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentRun records |
| `find-first` | Find first matching platformAgentRun record |
| `get` | Get a platformAgentRun by id |
| `create` | Create a new platformAgentRun |
| `update` | Update an existing platformAgentRun |
| `delete` | Delete a platformAgentRun |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `attempt` | Int |
| `baseCommit` | String |
| `branch` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `deadlineAt` | Datetime |
| `entityId` | UUID |
| `error` | String |
| `executionId` | UUID |
| `finishedAt` | Datetime |
| `headCommit` | String |
| `id` | UUID |
| `lastEventSeq` | Int |
| `parentRunId` | UUID |
| `placement` | String |
| `principalId` | UUID |
| `repoUrl` | String |
| `startedAt` | Datetime |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `threadId` | UUID |
| `tokenUsage` | JSON |
| `totalCost` | BigFloat |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `threadId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `artifacts`, `attempt`, `baseCommit`, `branch`, `databaseId`, `deadlineAt`, `entityId`, `error`, `executionId`, `finishedAt`, `headCommit`, `lastEventSeq`, `parentRunId`, `placement`, `principalId`, `repoUrl`, `startedAt`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `tokenUsage`, `totalCost`

### `platform-agent-run-workspace`

CRUD operations for PlatformAgentRunWorkspace records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentRunWorkspace records |
| `find-first` | Find first matching platformAgentRunWorkspace record |
| `get` | Get a platformAgentRunWorkspace by id |
| `create` | Create a new platformAgentRunWorkspace |
| `update` | Update an existing platformAgentRunWorkspace |
| `delete` | Delete a platformAgentRunWorkspace |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifacts` | JSON |
| `baseBranch` | String |
| `baseCommit` | String |
| `branch` | String |
| `clonedAt` | Datetime |
| `createdAt` | Datetime |
| `headCommit` | String |
| `id` | UUID |
| `lastUsedAt` | Datetime |
| `ordinal` | Int |
| `provider` | String |
| `publication` | String |
| `repo` | String |
| `repositoryId` | UUID |
| `runId` | UUID |
| `state` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `actorId`, `baseBranch`, `branch`, `provider`, `repo`, `runId`, `visibility`
**Optional create fields (backend defaults):** `artifacts`, `baseCommit`, `clonedAt`, `headCommit`, `lastUsedAt`, `ordinal`, `publication`, `repositoryId`, `state`

### `platform-agent-task`

CRUD operations for PlatformAgentTask records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentTask records |
| `find-first` | Find first matching platformAgentTask record |
| `get` | Get a platformAgentTask by id |
| `create` | Create a new platformAgentTask |
| `update` | Update an existing platformAgentTask |
| `delete` | Delete a platformAgentTask |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `approvalFeedback` | String |
| `approvalStatus` | String |
| `approvedAt` | Datetime |
| `approvedBy` | UUID |
| `createdAt` | Datetime |
| `description` | String |
| `error` | String |
| `id` | UUID |
| `orderIndex` | Int |
| `planId` | UUID |
| `requiresApproval` | Boolean |
| `source` | String |
| `status` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Required create fields:** `description`, `planId`, `visibility`
**Optional create fields (backend defaults):** `actorId`, `approvalFeedback`, `approvalStatus`, `approvedAt`, `approvedBy`, `error`, `orderIndex`, `requiresApproval`, `source`, `status`

### `platform-agent-thread`

CRUD operations for PlatformAgentThread records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentThread records |
| `find-first` | Find first matching platformAgentThread record |
| `get` | Get a platformAgentThread by id |
| `create` | Create a new platformAgentThread |
| `update` | Update an existing platformAgentThread |
| `delete` | Delete a platformAgentThread |

**Fields:**

| Field | Type |
|-------|------|
| `agentId` | UUID |
| `agentMode` | String |
| `archivedAt` | Datetime |
| `createdAt` | Datetime |
| `id` | UUID |
| `isArchived` | Boolean |
| `machineId` | UUID |
| `mode` | String |
| `model` | String |
| `ownerId` | UUID |
| `parentThreadId` | UUID |
| `permissionMode` | String |
| `promptTemplateId` | UUID |
| `refs` | JSON |
| `status` | String |
| `statusChangedAt` | Datetime |
| `statusNote` | String |
| `statusReason` | String |
| `systemPrompt` | String |
| `tags` | String |
| `thinkingLevel` | String |
| `title` | String |
| `updatedAt` | Datetime |
| `visibility` | String |

**Optional create fields (backend defaults):** `agentId`, `agentMode`, `archivedAt`, `isArchived`, `machineId`, `mode`, `model`, `ownerId`, `parentThreadId`, `permissionMode`, `promptTemplateId`, `refs`, `status`, `statusChangedAt`, `statusNote`, `statusReason`, `systemPrompt`, `tags`, `thinkingLevel`, `title`, `visibility`

### `platform-agent-thread-read`

CRUD operations for PlatformAgentThreadRead records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformAgentThreadRead records |
| `find-first` | Find first matching platformAgentThreadRead record |
| `get` | Get a platformAgentThreadRead by id |
| `create` | Create a new platformAgentThreadRead |
| `update` | Update an existing platformAgentThreadRead |
| `delete` | Delete a platformAgentThreadRead |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `id` | UUID |
| `seenAt` | Datetime |
| `threadId` | UUID |
| `visibility` | String |

**Required create fields:** `actorId`, `seenAt`, `threadId`, `visibility`

## Custom Operations

### `embed-text`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--text` | String (required) |

### `rag-query`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--contextLimit` | Int |
  | `--minSimilarity` | Float |
  | `--prompt` | String (required) |
  | `--systemPrompt` | String |

### `agent-event-append`

agentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.events` | JSON |
  | `--input.targetRunId` | UUID |

### `agent-thread-mark-read`

agentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.pSeenThrough` | Datetime |
  | `--input.pThreadId` | UUID |

### `org-agent-event-append`

orgAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.events` | JSON |
  | `--input.targetRunId` | UUID |

### `org-agent-thread-mark-read`

orgAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.pSeenThrough` | Datetime |
  | `--input.pThreadId` | UUID |

### `platform-agent-event-append`

platformAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.events` | JSON |
  | `--input.targetRunId` | UUID |

### `platform-agent-thread-mark-read`

platformAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.pSeenThrough` | Datetime |
  | `--input.pThreadId` | UUID |

### `provision-bucket`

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
  | `--input.bucketKey` | String (required) |
  | `--input.ownerId` | UUID |

## Output

All commands output JSON to stdout. Pipe to `jq` for formatting:

```bash
csdk car list | jq '.[]'
csdk car get --id <uuid> | jq '.'
```

## Non-Interactive Mode

Use `--no-tty` to skip all interactive prompts (useful for scripts and CI):

```bash
csdk --no-tty car create --name "Sedan" --year 2024
```
