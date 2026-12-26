# platformAgentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Attaches an agent resource to a repository it applies to

## Usage

```typescript
db.platformAgentResourceRepository.findMany({ select: { id: true } }).execute()
db.platformAgentResourceRepository.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentResourceRepository.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentResourceRepository.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentResourceRepository.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentResourceRepository records

```typescript
const items = await db.platformAgentResourceRepository.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a platformAgentResourceRepository

```typescript
const item = await db.platformAgentResourceRepository.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', priority: '<Int>', repositoryId: '<UUID>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
