# agentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Attaches an agent resource to a repository it applies to

## Usage

```typescript
db.agentResourceRepository.findMany({ select: { id: true } }).execute()
db.agentResourceRepository.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentResourceRepository.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.agentResourceRepository.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.agentResourceRepository.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentResourceRepository records

```typescript
const items = await db.agentResourceRepository.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a agentResourceRepository

```typescript
const item = await db.agentResourceRepository.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
