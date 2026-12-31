# sendMfaChallengeCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sendMfaChallengeCode

## Usage

```typescript
const { mutate } = useSendMfaChallengeCodeMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { mfaChallengeToken: '<String>', mfaMethod: '<String>', userId: '<UUID>' } });
```

## Examples

### Use useSendMfaChallengeCodeMutation

```typescript
const { mutate, isPending } = useSendMfaChallengeCodeMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { mfaChallengeToken: '<String>', mfaMethod: '<String>', userId: '<UUID>' } });
```
