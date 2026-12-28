# orgAgentPersona

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent persona templates (role, system prompt, default skills/knowledge)

## Usage

```typescript
useOrgAgentPersonasQuery({ selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, resources: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useOrgAgentPersonaQuery({ id: '<UUID>', selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, resources: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateOrgAgentPersonaMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentPersonaMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentPersonaMutation({})
```

## Examples

### List all orgAgentPersonas

```typescript
const { data, isLoading } = useOrgAgentPersonasQuery({
  selection: { fields: { config: true, createdAt: true, createdBy: true, createdByPrincipal: true, description: true, entityId: true, id: true, isActive: true, name: true, profilePicture: true, resources: true, slug: true, systemPrompt: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a orgAgentPersona

```typescript
const { mutate } = useCreateOrgAgentPersonaMutation({
  selection: { fields: { id: true } },
});
mutate({ config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', resources: '<String>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```
