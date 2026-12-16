# functionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Answers people give to graph nodes parked waiting on a human; each insert settles the node on its approved or rejected port

## Usage

```typescript
useFunctionGraphExecutionNodeAnswersQuery({ selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } } })
useFunctionGraphExecutionNodeAnswerQuery({ id: '<UUID>', selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } } })
useCreateFunctionGraphExecutionNodeAnswerMutation({ selection: { fields: { id: true } } })
useUpdateFunctionGraphExecutionNodeAnswerMutation({ selection: { fields: { id: true } } })
useDeleteFunctionGraphExecutionNodeAnswerMutation({})
```

## Examples

### List all functionGraphExecutionNodeAnswers

```typescript
const { data, isLoading } = useFunctionGraphExecutionNodeAnswersQuery({
  selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } },
});
```

### Create a functionGraphExecutionNodeAnswer

```typescript
const { mutate } = useCreateFunctionGraphExecutionNodeAnswerMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' });
```
