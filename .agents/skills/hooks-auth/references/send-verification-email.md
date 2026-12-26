# sendVerificationEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sendVerificationEmail

## Usage

```typescript
const { mutate } = useSendVerificationEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { email: '<Email>' } });
```

## Examples

### Use useSendVerificationEmailMutation

```typescript
const { mutate, isPending } = useSendVerificationEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { email: '<Email>' } });
```
