# databaseFunctionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Answers people give to graph nodes parked waiting on a human; each insert settles the node on its approved or rejected port

## Usage

```typescript
useDatabaseFunctionGraphExecutionNodeAnswersQuery({ selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } } })
useDatabaseFunctionGraphExecutionNodeAnswerQuery({ id: '<UUID>', selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } } })
useCreateDatabaseFunctionGraphExecutionNodeAnswerMutation({ selection: { fields: { id: true } } })
useUpdateDatabaseFunctionGraphExecutionNodeAnswerMutation({ selection: { fields: { id: true } } })
useDeleteDatabaseFunctionGraphExecutionNodeAnswerMutation({})
```

## Examples

### List all databaseFunctionGraphExecutionNodeAnswers

```typescript
const { data, isLoading } = useDatabaseFunctionGraphExecutionNodeAnswersQuery({
  selection: { fields: { actorId: true, approved: true, createdAt: true, executionId: true, feedback: true, id: true, nodeName: true } },
});
```

### Create a databaseFunctionGraphExecutionNodeAnswer

```typescript
const { mutate } = useCreateDatabaseFunctionGraphExecutionNodeAnswerMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' });
```
