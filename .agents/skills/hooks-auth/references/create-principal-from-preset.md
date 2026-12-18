# createPrincipalFromPreset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for createPrincipalFromPreset

## Usage

```typescript
const { mutate } = useCreatePrincipalFromPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityIds: '<UUID>', name: '<String>', overrides: '<JSON>', slug: '<String>' } });
```

## Examples

### Use useCreatePrincipalFromPresetMutation

```typescript
const { mutate, isPending } = useCreatePrincipalFromPresetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityIds: '<UUID>', name: '<String>', overrides: '<JSON>', slug: '<String>' } });
```
