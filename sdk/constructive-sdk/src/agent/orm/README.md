# ORM Client

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { createClient } from './orm';

const db = createClient({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});
```

## Models

| Model | Operations |
|-------|------------|
| `agent` | findMany, findOne, create, update, delete |
| `agentEvent` | findMany, findOne, create, update, delete |
| `agentMessage` | findMany, findOne, create, update, delete |
| `agentPersona` | findMany, findOne, create, update, delete |
| `agentPersonaResource` | findMany, findOne, create, update, delete |
| `agentPlan` | findMany, findOne, create, update, delete |
| `agentPrompt` | findMany, findOne, create, update, delete |
| `agentResourceChunk` | findMany, findOne, create, update, delete |
| `agentResource` | findMany, findOne, create, update, delete |
| `agentResourceFile` | findMany, findOne, create, update, delete |
| `agentResourceRepository` | findMany, findOne, create, update, delete |
| `agentRun` | findMany, findOne, create, update, delete |
| `agentRunWorkspace` | findMany, findOne, create, update, delete |
| `agentTask` | findMany, findOne, create, update, delete |
| `agentThread` | findMany, findOne, create, update, delete |
| `agentThreadParticipant` | findMany, findOne, create, update, delete |
| `agentThreadRead` | findMany, findOne, create, update, delete |
| `orgAgent` | findMany, findOne, create, update, delete |
| `orgAgentEvent` | findMany, findOne, create, update, delete |
| `orgAgentMessage` | findMany, findOne, create, update, delete |
| `orgAgentPersona` | findMany, findOne, create, update, delete |
| `orgAgentPersonaResource` | findMany, findOne, create, update, delete |
| `orgAgentPlan` | findMany, findOne, create, update, delete |
| `orgAgentPrompt` | findMany, findOne, create, update, delete |
| `orgAgentResourceChunk` | findMany, findOne, create, update, delete |
| `orgAgentResource` | findMany, findOne, create, update, delete |
| `orgAgentRun` | findMany, findOne, create, update, delete |
| `orgAgentRunWorkspace` | findMany, findOne, create, update, delete |
| `orgAgentTask` | findMany, findOne, create, update, delete |
| `orgAgentThread` | findMany, findOne, create, update, delete |
| `orgAgentThreadRead` | findMany, findOne, create, update, delete |
| `platformAgent` | findMany, findOne, create, update, delete |
| `platformAgentEvent` | findMany, findOne, create, update, delete |
| `platformAgentMessage` | findMany, findOne, create, update, delete |
| `platformAgentPersona` | findMany, findOne, create, update, delete |
| `platformAgentPersonaResource` | findMany, findOne, create, update, delete |
| `platformAgentPlan` | findMany, findOne, create, update, delete |
| `platformAgentPrompt` | findMany, findOne, create, update, delete |
| `platformAgentResourceChunk` | findMany, findOne, create, update, delete |
| `platformAgentResource` | findMany, findOne, create, update, delete |
| `platformAgentResourceFile` | findMany, findOne, create, update, delete |
| `platformAgentResourceRepository` | findMany, findOne, create, update, delete |
| `platformAgentRun` | findMany, findOne, create, update, delete |
| `platformAgentRunWorkspace` | findMany, findOne, create, update, delete |
| `platformAgentTask` | findMany, findOne, create, update, delete |
| `platformAgentThread` | findMany, findOne, create, update, delete |
| `platformAgentThreadRead` | findMany, findOne, create, update, delete |

## Table Operations

### `db.agent`

CRUD operations for Agent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `isEphemeral` | Boolean | Yes |
| `name` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentId` | UUID | Yes |
| `personaId` | UUID | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `status` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all agent records
const items = await db.agent.findMany({ select: { config: true, createdAt: true, databaseId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.agent.findOne({ id: '<UUID>', select: { config: true, createdAt: true, databaseId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Create
const created = await db.agent.create({ data: { config: '<JSON>', databaseId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agent.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentEvent`

CRUD operations for AgentEvent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `appendKey` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `entry` | JSON | Yes |
| `id` | UUID | No |
| `recordedAt` | Datetime | Yes |
| `runId` | UUID | Yes |
| `seq` | Int | Yes |
| `transcriptFormat` | String | Yes |
| `transcriptVersion` | Int | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentEvent records
const items = await db.agentEvent.findMany({ select: { actorId: true, appendKey: true, createdAt: true, databaseId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentEvent.findOne({ id: '<UUID>', select: { actorId: true, appendKey: true, createdAt: true, databaseId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentEvent.create({ data: { actorId: '<UUID>', appendKey: '<String>', databaseId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentEvent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentMessage`

CRUD operations for AgentMessage records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `agentId` | UUID | Yes |
| `attachments` | ConstructiveInternalTypeUpload | Yes |
| `attachmentsUrl` | String | No |
| `attachmentsVersions` | FileVersion | No |
| `authorRole` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `deliveredRunId` | UUID | Yes |
| `id` | UUID | No |
| `kind` | String | Yes |
| `model` | String | Yes |
| `parts` | JSON | Yes |
| `threadId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentMessage records
const items = await db.agentMessage.findMany({ select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentMessage.findOne({ id: '<UUID>', select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, databaseId: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentMessage.create({ data: { actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', databaseId: '<UUID>', deliveredRunId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentMessage.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentMessage.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentPersona`

CRUD operations for AgentPersona records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `name` | String | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `slug` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentPersona records
const items = await db.agentPersona.findMany({ select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentPersona.findOne({ id: '<UUID>', select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentPersona.create({ data: { config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentPersona.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentPersona.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentPersonaResource`

CRUD operations for AgentPersonaResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `personaId` | UUID | Yes |
| `position` | Int | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentPersonaResource records
const items = await db.agentPersonaResource.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentPersonaResource.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentPersonaResource.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentPlan`

CRUD operations for AgentPlan records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `id` | UUID | No |
| `ownerId` | UUID | Yes |
| `status` | String | Yes |
| `threadId` | UUID | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentPlan records
const items = await db.agentPlan.findMany({ select: { createdAt: true, databaseId: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentPlan.findOne({ id: '<UUID>', select: { createdAt: true, databaseId: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentPlan.create({ data: { databaseId: '<UUID>', description: '<String>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentPlan.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentPlan.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentPrompt`

CRUD operations for AgentPrompt records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `content` | String | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `id` | UUID | No |
| `isDefault` | Boolean | Yes |
| `metadata` | JSON | Yes |
| `name` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentPrompt records
const items = await db.agentPrompt.findMany({ select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentPrompt.findOne({ id: '<UUID>', select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentPrompt.create({ data: { content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentPrompt.update({ where: { id: '<UUID>' }, data: { content: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentPrompt.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentResourceChunk`

CRUD operations for AgentResourceChunk records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `agentResourceId` | UUID | Yes |
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `chunkIndex` | Int | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `embedding` | Vector | Yes |
| `embeddingVectorDistance` | Float | No |
| `id` | UUID | No |
| `langCode` | String | Yes |
| `langCodeTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all agentResourceChunk records
const items = await db.agentResourceChunk.findMany({ select: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.agentResourceChunk.findOne({ id: '<UUID>', select: { agentResourceId: true, body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Create
const created = await db.agentResourceChunk.create({ data: { agentResourceId: '<UUID>', body: '<String>', chunkIndex: '<Int>', databaseId: '<UUID>', embedding: '<Vector>', langCode: '<String>', metadata: '<JSON>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentResourceChunk.update({ where: { id: '<UUID>' }, data: { agentResourceId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentResourceChunk.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.agentResource`

CRUD operations for AgentResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `allowedTools` | String | Yes |
| `allowedToolsTrgmSimilarity` | Float | No |
| `alwaysOn` | Boolean | Yes |
| `archivedAt` | Datetime | Yes |
| `argumentHint` | String | Yes |
| `argumentHintTrgmSimilarity` | Float | No |
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `compatibility` | String | Yes |
| `compatibilityTrgmSimilarity` | Float | No |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `descriptionTrgmSimilarity` | Float | No |
| `disableModelInvocation` | Boolean | Yes |
| `embedding` | Vector | Yes |
| `embeddingModel` | String | No |
| `embeddingModelTrgmSimilarity` | Float | No |
| `embeddingUpdatedAt` | Datetime | No |
| `embeddingVectorDistance` | Float | No |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `isArchived` | Boolean | Yes |
| `keywords` | String | Yes |
| `kind` | String | Yes |
| `kindTrgmSimilarity` | Float | No |
| `license` | String | Yes |
| `licenseTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `slug` | String | Yes |
| `title` | String | Yes |
| `titleTrgmSimilarity` | Float | No |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentResource records
const items = await db.agentResource.findMany({ select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentResource.findOne({ id: '<UUID>', select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentResource.create({ data: { allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentResource.update({ where: { id: '<UUID>' }, data: { allowedTools: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentResource.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.agentResourceFile`

CRUD operations for AgentResourceFile records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `file` | ConstructiveInternalTypeUpload | Yes |
| `fileUrl` | String | No |
| `fileVersions` | FileVersion | No |
| `id` | UUID | No |
| `path` | String | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentResourceFile records
const items = await db.agentResourceFile.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentResourceFile.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentResourceFile.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentResourceFile.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentResourceFile.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentResourceRepository`

CRUD operations for AgentResourceRepository records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `priority` | Int | Yes |
| `repositoryId` | UUID | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all agentResourceRepository records
const items = await db.agentResourceRepository.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.agentResourceRepository.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, databaseId: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.agentResourceRepository.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentResourceRepository.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentResourceRepository.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentRun`

CRUD operations for AgentRun records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `attempt` | Int | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `deadlineAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `error` | String | Yes |
| `executionId` | UUID | Yes |
| `finishedAt` | Datetime | Yes |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastEventSeq` | Int | Yes |
| `parentRunId` | UUID | Yes |
| `placement` | String | Yes |
| `principalId` | UUID | Yes |
| `repoUrl` | String | Yes |
| `startedAt` | Datetime | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `threadId` | UUID | Yes |
| `tokenUsage` | JSON | Yes |
| `totalCost` | BigFloat | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentRun records
const items = await db.agentRun.findMany({ select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentRun.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentRun.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', databaseId: '<UUID>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentRun.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentRun.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentRunWorkspace`

CRUD operations for AgentRunWorkspace records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `baseBranch` | String | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `clonedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastUsedAt` | Datetime | Yes |
| `ordinal` | Int | Yes |
| `provider` | String | Yes |
| `publication` | String | Yes |
| `repo` | String | Yes |
| `repositoryId` | UUID | Yes |
| `runId` | UUID | Yes |
| `state` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentRunWorkspace records
const items = await db.agentRunWorkspace.findMany({ select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, databaseId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentRunWorkspace.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, databaseId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentRunWorkspace.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', databaseId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', repositoryId: '<UUID>', runId: '<UUID>', state: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentRunWorkspace.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentRunWorkspace.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentTask`

CRUD operations for AgentTask records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `approvalFeedback` | String | Yes |
| `approvalStatus` | String | Yes |
| `approvedAt` | Datetime | Yes |
| `approvedBy` | UUID | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `error` | String | Yes |
| `id` | UUID | No |
| `orderIndex` | Int | Yes |
| `planId` | UUID | Yes |
| `requiresApproval` | Boolean | Yes |
| `source` | String | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentTask records
const items = await db.agentTask.findMany({ select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, databaseId: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentTask.findOne({ id: '<UUID>', select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, databaseId: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentTask.create({ data: { actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', databaseId: '<UUID>', description: '<String>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentTask.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentTask.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentThread`

CRUD operations for AgentThread records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `agentId` | UUID | Yes |
| `agentMode` | String | Yes |
| `archivedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `isArchived` | Boolean | Yes |
| `machineId` | UUID | Yes |
| `maxHandoffs` | Int | Yes |
| `mode` | String | Yes |
| `model` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentThreadId` | UUID | Yes |
| `permissionMode` | String | Yes |
| `promptTemplateId` | UUID | Yes |
| `refs` | JSON | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `systemPrompt` | String | Yes |
| `tags` | String | Yes |
| `thinkingLevel` | String | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentThread records
const items = await db.agentThread.findMany({ select: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentThread.findOne({ id: '<UUID>', select: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentThread.create({ data: { agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', databaseId: '<UUID>', isArchived: '<Boolean>', machineId: '<UUID>', maxHandoffs: '<Int>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentThread.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentThread.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentThreadParticipant`

CRUD operations for AgentThreadParticipant records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `agentId` | UUID | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `ownerId` | UUID | Yes |
| `threadId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentThreadParticipant records
const items = await db.agentThreadParticipant.findMany({ select: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentThreadParticipant.findOne({ id: '<UUID>', select: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.agentThreadParticipant.create({ data: { agentId: '<UUID>', databaseId: '<UUID>', ownerId: '<UUID>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentThreadParticipant.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentThreadParticipant.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.agentThreadRead`

CRUD operations for AgentThreadRead records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `seenAt` | Datetime | Yes |
| `threadId` | UUID | Yes |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all agentThreadRead records
const items = await db.agentThreadRead.findMany({ select: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Get one by id
const item = await db.agentThreadRead.findOne({ id: '<UUID>', select: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Create
const created = await db.agentThreadRead.create({ data: { actorId: '<UUID>', databaseId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.agentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.agentThreadRead.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgent`

CRUD operations for OrgAgent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `isEphemeral` | Boolean | Yes |
| `name` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentId` | UUID | Yes |
| `personaId` | UUID | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `status` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all orgAgent records
const items = await db.orgAgent.findMany({ select: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.orgAgent.findOne({ id: '<UUID>', select: { config: true, createdAt: true, entityId: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Create
const created = await db.orgAgent.create({ data: { config: '<JSON>', entityId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgent.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentEvent`

CRUD operations for OrgAgentEvent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `appendKey` | String | Yes |
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `entry` | JSON | Yes |
| `id` | UUID | No |
| `recordedAt` | Datetime | Yes |
| `runId` | UUID | Yes |
| `seq` | Int | Yes |
| `transcriptFormat` | String | Yes |
| `transcriptVersion` | Int | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentEvent records
const items = await db.orgAgentEvent.findMany({ select: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentEvent.findOne({ id: '<UUID>', select: { actorId: true, appendKey: true, createdAt: true, entityId: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentEvent.create({ data: { actorId: '<UUID>', appendKey: '<String>', entityId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentEvent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentMessage`

CRUD operations for OrgAgentMessage records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `agentId` | UUID | Yes |
| `attachments` | ConstructiveInternalTypeUpload | Yes |
| `attachmentsUrl` | String | No |
| `attachmentsVersions` | FileVersion | No |
| `authorRole` | String | Yes |
| `createdAt` | Datetime | No |
| `deliveredRunId` | UUID | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `kind` | String | Yes |
| `model` | String | Yes |
| `parts` | JSON | Yes |
| `threadId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentMessage records
const items = await db.orgAgentMessage.findMany({ select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentMessage.findOne({ id: '<UUID>', select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, entityId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentMessage.create({ data: { actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', entityId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentMessage.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentMessage.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentPersona`

CRUD operations for OrgAgentPersona records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `name` | String | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `slug` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all orgAgentPersona records
const items = await db.orgAgentPersona.findMany({ select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.orgAgentPersona.findOne({ id: '<UUID>', select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.orgAgentPersona.create({ data: { config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentPersona.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentPersona.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentPersonaResource`

CRUD operations for OrgAgentPersonaResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `personaId` | UUID | Yes |
| `position` | Int | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all orgAgentPersonaResource records
const items = await db.orgAgentPersonaResource.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.orgAgentPersonaResource.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, entityId: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.orgAgentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', entityId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentPersonaResource.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentPlan`

CRUD operations for OrgAgentPlan records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `ownerId` | UUID | Yes |
| `status` | String | Yes |
| `threadId` | UUID | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentPlan records
const items = await db.orgAgentPlan.findMany({ select: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentPlan.findOne({ id: '<UUID>', select: { createdAt: true, description: true, entityId: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentPlan.create({ data: { description: '<String>', entityId: '<UUID>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentPlan.update({ where: { id: '<UUID>' }, data: { description: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentPlan.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentPrompt`

CRUD operations for OrgAgentPrompt records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `content` | String | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `isDefault` | Boolean | Yes |
| `metadata` | JSON | Yes |
| `name` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all orgAgentPrompt records
const items = await db.orgAgentPrompt.findMany({ select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.orgAgentPrompt.findOne({ id: '<UUID>', select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.orgAgentPrompt.create({ data: { content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentPrompt.update({ where: { id: '<UUID>' }, data: { content: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentPrompt.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentResourceChunk`

CRUD operations for OrgAgentResourceChunk records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `chunkIndex` | Int | Yes |
| `createdAt` | Datetime | No |
| `embedding` | Vector | Yes |
| `embeddingVectorDistance` | Float | No |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `langCode` | String | Yes |
| `langCodeTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `orgAgentResourceId` | UUID | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all orgAgentResourceChunk records
const items = await db.orgAgentResourceChunk.findMany({ select: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, orgAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.orgAgentResourceChunk.findOne({ id: '<UUID>', select: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, entityId: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, orgAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Create
const created = await db.orgAgentResourceChunk.create({ data: { body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', entityId: '<UUID>', langCode: '<String>', metadata: '<JSON>', orgAgentResourceId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentResourceChunk.update({ where: { id: '<UUID>' }, data: { body: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentResourceChunk.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.orgAgentResource`

CRUD operations for OrgAgentResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `allowedTools` | String | Yes |
| `allowedToolsTrgmSimilarity` | Float | No |
| `alwaysOn` | Boolean | Yes |
| `archivedAt` | Datetime | Yes |
| `argumentHint` | String | Yes |
| `argumentHintTrgmSimilarity` | Float | No |
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `compatibility` | String | Yes |
| `compatibilityTrgmSimilarity` | Float | No |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `descriptionTrgmSimilarity` | Float | No |
| `disableModelInvocation` | Boolean | Yes |
| `embedding` | Vector | Yes |
| `embeddingModel` | String | No |
| `embeddingModelTrgmSimilarity` | Float | No |
| `embeddingUpdatedAt` | Datetime | No |
| `embeddingVectorDistance` | Float | No |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `isArchived` | Boolean | Yes |
| `keywords` | String | Yes |
| `kind` | String | Yes |
| `kindTrgmSimilarity` | Float | No |
| `license` | String | Yes |
| `licenseTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `slug` | String | Yes |
| `title` | String | Yes |
| `titleTrgmSimilarity` | Float | No |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all orgAgentResource records
const items = await db.orgAgentResource.findMany({ select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.orgAgentResource.findOne({ id: '<UUID>', select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, entityId: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.orgAgentResource.create({ data: { allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentResource.update({ where: { id: '<UUID>' }, data: { allowedTools: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentResource.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.orgAgentRun`

CRUD operations for OrgAgentRun records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `attempt` | Int | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `createdAt` | Datetime | No |
| `deadlineAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `error` | String | Yes |
| `executionId` | UUID | Yes |
| `finishedAt` | Datetime | Yes |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastEventSeq` | Int | Yes |
| `parentRunId` | UUID | Yes |
| `placement` | String | Yes |
| `principalId` | UUID | Yes |
| `repoUrl` | String | Yes |
| `startedAt` | Datetime | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `threadId` | UUID | Yes |
| `tokenUsage` | JSON | Yes |
| `totalCost` | BigFloat | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentRun records
const items = await db.orgAgentRun.findMany({ select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentRun.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentRun.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentRun.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentRun.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentRunWorkspace`

CRUD operations for OrgAgentRunWorkspace records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `baseBranch` | String | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `clonedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastUsedAt` | Datetime | Yes |
| `ordinal` | Int | Yes |
| `provider` | String | Yes |
| `publication` | String | Yes |
| `repo` | String | Yes |
| `runId` | UUID | Yes |
| `state` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentRunWorkspace records
const items = await db.orgAgentRunWorkspace.findMany({ select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentRunWorkspace.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentRunWorkspace.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', entityId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', runId: '<UUID>', state: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentRunWorkspace.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentRunWorkspace.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentTask`

CRUD operations for OrgAgentTask records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `approvalFeedback` | String | Yes |
| `approvalStatus` | String | Yes |
| `approvedAt` | Datetime | Yes |
| `approvedBy` | UUID | Yes |
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `entityId` | UUID | Yes |
| `error` | String | Yes |
| `id` | UUID | No |
| `orderIndex` | Int | Yes |
| `planId` | UUID | Yes |
| `requiresApproval` | Boolean | Yes |
| `source` | String | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentTask records
const items = await db.orgAgentTask.findMany({ select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentTask.findOne({ id: '<UUID>', select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, entityId: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentTask.create({ data: { actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', entityId: '<UUID>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentTask.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentTask.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentThread`

CRUD operations for OrgAgentThread records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `agentId` | UUID | Yes |
| `archivedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `isArchived` | Boolean | Yes |
| `mode` | String | Yes |
| `model` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentThreadId` | UUID | Yes |
| `permissionMode` | String | Yes |
| `promptTemplateId` | UUID | Yes |
| `refs` | JSON | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `systemPrompt` | String | Yes |
| `tags` | String | Yes |
| `thinkingLevel` | String | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentThread records
const items = await db.orgAgentThread.findMany({ select: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentThread.findOne({ id: '<UUID>', select: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentThread.create({ data: { agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentThread.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentThread.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgAgentThreadRead`

CRUD operations for OrgAgentThreadRead records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `seenAt` | Datetime | Yes |
| `threadId` | UUID | Yes |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all orgAgentThreadRead records
const items = await db.orgAgentThreadRead.findMany({ select: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Get one by id
const item = await db.orgAgentThreadRead.findOne({ id: '<UUID>', select: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Create
const created = await db.orgAgentThreadRead.create({ data: { actorId: '<UUID>', entityId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgAgentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgAgentThreadRead.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgent`

CRUD operations for PlatformAgent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `id` | UUID | No |
| `isEphemeral` | Boolean | Yes |
| `name` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentId` | UUID | Yes |
| `personaId` | UUID | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `status` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all platformAgent records
const items = await db.platformAgent.findMany({ select: { config: true, createdAt: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.platformAgent.findOne({ id: '<UUID>', select: { config: true, createdAt: true, id: true, isEphemeral: true, name: true, ownerId: true, parentId: true, personaId: true, profilePicture: true, status: true, systemPrompt: true, updatedAt: true } }).execute();

// Create
const created = await db.platformAgent.create({ data: { config: '<JSON>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgent.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentEvent`

CRUD operations for PlatformAgentEvent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `appendKey` | String | Yes |
| `createdAt` | Datetime | No |
| `entry` | JSON | Yes |
| `id` | UUID | No |
| `recordedAt` | Datetime | Yes |
| `runId` | UUID | Yes |
| `seq` | Int | Yes |
| `transcriptFormat` | String | Yes |
| `transcriptVersion` | Int | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentEvent records
const items = await db.platformAgentEvent.findMany({ select: { actorId: true, appendKey: true, createdAt: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentEvent.findOne({ id: '<UUID>', select: { actorId: true, appendKey: true, createdAt: true, entry: true, id: true, recordedAt: true, runId: true, seq: true, transcriptFormat: true, transcriptVersion: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentEvent.create({ data: { actorId: '<UUID>', appendKey: '<String>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentEvent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentMessage`

CRUD operations for PlatformAgentMessage records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `agentId` | UUID | Yes |
| `attachments` | ConstructiveInternalTypeUpload | Yes |
| `attachmentsUrl` | String | No |
| `attachmentsVersions` | FileVersion | No |
| `authorRole` | String | Yes |
| `createdAt` | Datetime | No |
| `deliveredRunId` | UUID | Yes |
| `id` | UUID | No |
| `kind` | String | Yes |
| `model` | String | Yes |
| `parts` | JSON | Yes |
| `threadId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentMessage records
const items = await db.platformAgentMessage.findMany({ select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentMessage.findOne({ id: '<UUID>', select: { actorId: true, agentId: true, attachments: true, authorRole: true, createdAt: true, deliveredRunId: true, id: true, kind: true, model: true, parts: true, threadId: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentMessage.create({ data: { actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentMessage.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentMessage.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentPersona`

CRUD operations for PlatformAgentPersona records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `config` | JSON | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `name` | String | Yes |
| `profilePicture` | ConstructiveInternalTypeImage | Yes |
| `profilePictureUrl` | String | No |
| `profilePictureVersions` | FileVersion | No |
| `slug` | String | Yes |
| `systemPrompt` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentPersona records
const items = await db.platformAgentPersona.findMany({ select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentPersona.findOne({ id: '<UUID>', select: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isActive: true, name: true, profilePicture: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentPersona.create({ data: { config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentPersona.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentPersona.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentPersonaResource`

CRUD operations for PlatformAgentPersonaResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `id` | UUID | No |
| `personaId` | UUID | Yes |
| `position` | Int | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentPersonaResource records
const items = await db.platformAgentPersonaResource.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentPersonaResource.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, personaId: true, position: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentPersonaResource.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentPlan`

CRUD operations for PlatformAgentPlan records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `id` | UUID | No |
| `ownerId` | UUID | Yes |
| `status` | String | Yes |
| `threadId` | UUID | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentPlan records
const items = await db.platformAgentPlan.findMany({ select: { createdAt: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentPlan.findOne({ id: '<UUID>', select: { createdAt: true, description: true, id: true, ownerId: true, status: true, threadId: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentPlan.create({ data: { description: '<String>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentPlan.update({ where: { id: '<UUID>' }, data: { description: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentPlan.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentPrompt`

CRUD operations for PlatformAgentPrompt records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `content` | String | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `id` | UUID | No |
| `isDefault` | Boolean | Yes |
| `metadata` | JSON | Yes |
| `name` | String | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentPrompt records
const items = await db.platformAgentPrompt.findMany({ select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentPrompt.findOne({ id: '<UUID>', select: { content: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, id: true, isDefault: true, metadata: true, name: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentPrompt.create({ data: { content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentPrompt.update({ where: { id: '<UUID>' }, data: { content: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentPrompt.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentResourceChunk`

CRUD operations for PlatformAgentResourceChunk records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `chunkIndex` | Int | Yes |
| `createdAt` | Datetime | No |
| `embedding` | Vector | Yes |
| `embeddingVectorDistance` | Float | No |
| `id` | UUID | No |
| `langCode` | String | Yes |
| `langCodeTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `platformAgentResourceId` | UUID | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all platformAgentResourceChunk records
const items = await db.platformAgentResourceChunk.findMany({ select: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, platformAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.platformAgentResourceChunk.findOne({ id: '<UUID>', select: { body: true, bodyTrgmSimilarity: true, chunkIndex: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, langCode: true, langCodeTrgmSimilarity: true, metadata: true, platformAgentResourceId: true, search: true, searchScore: true, searchTsvRank: true, updatedAt: true } }).execute();

// Create
const created = await db.platformAgentResourceChunk.create({ data: { body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', langCode: '<String>', metadata: '<JSON>', platformAgentResourceId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentResourceChunk.update({ where: { id: '<UUID>' }, data: { body: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentResourceChunk.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.platformAgentResource`

CRUD operations for PlatformAgentResource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `allowedTools` | String | Yes |
| `allowedToolsTrgmSimilarity` | Float | No |
| `alwaysOn` | Boolean | Yes |
| `archivedAt` | Datetime | Yes |
| `argumentHint` | String | Yes |
| `argumentHintTrgmSimilarity` | Float | No |
| `body` | String | Yes |
| `bodyTrgmSimilarity` | Float | No |
| `compatibility` | String | Yes |
| `compatibilityTrgmSimilarity` | Float | No |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `description` | String | Yes |
| `descriptionTrgmSimilarity` | Float | No |
| `disableModelInvocation` | Boolean | Yes |
| `embedding` | Vector | Yes |
| `embeddingModel` | String | No |
| `embeddingModelTrgmSimilarity` | Float | No |
| `embeddingUpdatedAt` | Datetime | No |
| `embeddingVectorDistance` | Float | No |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `isArchived` | Boolean | Yes |
| `keywords` | String | Yes |
| `kind` | String | Yes |
| `kindTrgmSimilarity` | Float | No |
| `license` | String | Yes |
| `licenseTrgmSimilarity` | Float | No |
| `metadata` | JSON | Yes |
| `search` | FullText | No |
| `searchScore` | Float | No |
| `searchTsvRank` | Float | No |
| `slug` | String | Yes |
| `title` | String | Yes |
| `titleTrgmSimilarity` | Float | No |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentResource records
const items = await db.platformAgentResource.findMany({ select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentResource.findOne({ id: '<UUID>', select: { allowedTools: true, allowedToolsTrgmSimilarity: true, alwaysOn: true, archivedAt: true, argumentHint: true, argumentHintTrgmSimilarity: true, body: true, bodyTrgmSimilarity: true, compatibility: true, compatibilityTrgmSimilarity: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, descriptionTrgmSimilarity: true, disableModelInvocation: true, embedding: true, embeddingModel: true, embeddingModelTrgmSimilarity: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, id: true, isActive: true, isArchived: true, keywords: true, kind: true, kindTrgmSimilarity: true, license: true, licenseTrgmSimilarity: true, metadata: true, search: true, searchScore: true, searchTsvRank: true, slug: true, title: true, titleTrgmSimilarity: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentResource.create({ data: { allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentResource.update({ where: { id: '<UUID>' }, data: { allowedTools: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentResource.delete({ where: { id: '<UUID>' } }).execute();
```

> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

> **Unified Search API fields:** `search`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

### `db.platformAgentResourceFile`

CRUD operations for PlatformAgentResourceFile records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `file` | ConstructiveInternalTypeUpload | Yes |
| `fileUrl` | String | No |
| `fileVersions` | FileVersion | No |
| `id` | UUID | No |
| `path` | String | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentResourceFile records
const items = await db.platformAgentResourceFile.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentResourceFile.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, file: true, id: true, path: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentResourceFile.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentResourceFile.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentResourceFile.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentResourceRepository`

CRUD operations for PlatformAgentResourceRepository records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `createdByPrincipal` | UUID | Yes |
| `id` | UUID | No |
| `priority` | Int | Yes |
| `repositoryId` | UUID | Yes |
| `resourceId` | UUID | Yes |
| `updatedAt` | Datetime | No |
| `updatedBy` | UUID | Yes |
| `updatedByPrincipal` | UUID | Yes |

**Operations:**

```typescript
// List all platformAgentResourceRepository records
const items = await db.platformAgentResourceRepository.findMany({ select: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Get one by id
const item = await db.platformAgentResourceRepository.findOne({ id: '<UUID>', select: { createdAt: true, createdBy: true, createdByPrincipal: true, id: true, priority: true, repositoryId: true, resourceId: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } }).execute();

// Create
const created = await db.platformAgentResourceRepository.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentResourceRepository.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentResourceRepository.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentRun`

CRUD operations for PlatformAgentRun records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `attempt` | Int | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `deadlineAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `error` | String | Yes |
| `executionId` | UUID | Yes |
| `finishedAt` | Datetime | Yes |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastEventSeq` | Int | Yes |
| `parentRunId` | UUID | Yes |
| `placement` | String | Yes |
| `principalId` | UUID | Yes |
| `repoUrl` | String | Yes |
| `startedAt` | Datetime | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `threadId` | UUID | Yes |
| `tokenUsage` | JSON | Yes |
| `totalCost` | BigFloat | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentRun records
const items = await db.platformAgentRun.findMany({ select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentRun.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, databaseId: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentRun.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', databaseId: '<UUID>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentRun.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentRun.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentRunWorkspace`

CRUD operations for PlatformAgentRunWorkspace records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `artifacts` | JSON | Yes |
| `baseBranch` | String | Yes |
| `baseCommit` | String | Yes |
| `branch` | String | Yes |
| `clonedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `headCommit` | String | Yes |
| `id` | UUID | No |
| `lastUsedAt` | Datetime | Yes |
| `ordinal` | Int | Yes |
| `provider` | String | Yes |
| `publication` | String | Yes |
| `repo` | String | Yes |
| `repositoryId` | UUID | Yes |
| `runId` | UUID | Yes |
| `state` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentRunWorkspace records
const items = await db.platformAgentRunWorkspace.findMany({ select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentRunWorkspace.findOne({ id: '<UUID>', select: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, repositoryId: true, runId: true, state: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentRunWorkspace.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', repositoryId: '<UUID>', runId: '<UUID>', state: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentRunWorkspace.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentRunWorkspace.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentTask`

CRUD operations for PlatformAgentTask records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `approvalFeedback` | String | Yes |
| `approvalStatus` | String | Yes |
| `approvedAt` | Datetime | Yes |
| `approvedBy` | UUID | Yes |
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `error` | String | Yes |
| `id` | UUID | No |
| `orderIndex` | Int | Yes |
| `planId` | UUID | Yes |
| `requiresApproval` | Boolean | Yes |
| `source` | String | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentTask records
const items = await db.platformAgentTask.findMany({ select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentTask.findOne({ id: '<UUID>', select: { actorId: true, approvalFeedback: true, approvalStatus: true, approvedAt: true, approvedBy: true, createdAt: true, description: true, error: true, id: true, orderIndex: true, planId: true, requiresApproval: true, source: true, status: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentTask.create({ data: { actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentTask.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentTask.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentThread`

CRUD operations for PlatformAgentThread records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `agentId` | UUID | Yes |
| `agentMode` | String | Yes |
| `archivedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `id` | UUID | No |
| `isArchived` | Boolean | Yes |
| `machineId` | UUID | Yes |
| `mode` | String | Yes |
| `model` | String | Yes |
| `ownerId` | UUID | Yes |
| `parentThreadId` | UUID | Yes |
| `permissionMode` | String | Yes |
| `promptTemplateId` | UUID | Yes |
| `refs` | JSON | Yes |
| `status` | String | Yes |
| `statusChangedAt` | Datetime | Yes |
| `statusNote` | String | Yes |
| `statusReason` | String | Yes |
| `systemPrompt` | String | Yes |
| `tags` | String | Yes |
| `thinkingLevel` | String | Yes |
| `title` | String | Yes |
| `updatedAt` | Datetime | No |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentThread records
const items = await db.platformAgentThread.findMany({ select: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentThread.findOne({ id: '<UUID>', select: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentThread.create({ data: { agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', isArchived: '<Boolean>', machineId: '<UUID>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentThread.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentThread.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformAgentThreadRead`

CRUD operations for PlatformAgentThreadRead records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `id` | UUID | No |
| `seenAt` | Datetime | Yes |
| `threadId` | UUID | Yes |
| `visibility` | String | Yes |

**Operations:**

```typescript
// List all platformAgentThreadRead records
const items = await db.platformAgentThreadRead.findMany({ select: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Get one by id
const item = await db.platformAgentThreadRead.findOne({ id: '<UUID>', select: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } }).execute();

// Create
const created = await db.platformAgentThreadRead.create({ data: { actorId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformAgentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformAgentThreadRead.delete({ where: { id: '<UUID>' } }).execute();
```

## Custom Operations

### `db.query.embedText`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

```typescript
const result = await db.query.embedText({ text: '<String>' }).execute();
```

### `db.query.ragQuery`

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

```typescript
const result = await db.query.ragQuery({ contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }).execute();
```

### `db.mutation.agentEventAppend`

agentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | AgentEventAppendInput (required) |

```typescript
const result = await db.mutation.agentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

### `db.mutation.agentThreadMarkRead`

agentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | AgentThreadMarkReadInput (required) |

```typescript
const result = await db.mutation.agentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

### `db.mutation.orgAgentEventAppend`

orgAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | OrgAgentEventAppendInput (required) |

```typescript
const result = await db.mutation.orgAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

### `db.mutation.orgAgentThreadMarkRead`

orgAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | OrgAgentThreadMarkReadInput (required) |

```typescript
const result = await db.mutation.orgAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

### `db.mutation.platformAgentEventAppend`

platformAgentEventAppend

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformAgentEventAppendInput (required) |

```typescript
const result = await db.mutation.platformAgentEventAppend({ input: { events: '<JSON>', targetRunId: '<UUID>' } }).execute();
```

### `db.mutation.platformAgentThreadMarkRead`

platformAgentThreadMarkRead

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformAgentThreadMarkReadInput (required) |

```typescript
const result = await db.mutation.platformAgentThreadMarkRead({ input: { pSeenThrough: '<Datetime>', pThreadId: '<UUID>' } }).execute();
```

### `db.mutation.provisionBucket`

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

```typescript
const result = await db.mutation.provisionBucket({ input: { bucketKey: '<String>', ownerId: '<UUID>' } }).execute();
```
