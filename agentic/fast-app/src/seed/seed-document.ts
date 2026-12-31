import {
  type FieldNode,
  getOperationAST,
  Kind,
  type OperationDefinitionNode,
  type OperationTypeNode,
  parse,
  print,
} from 'graphql';

export function rootOperation(document: { toString(): string }): { operation: OperationDefinitionNode; field: FieldNode } {
  const operation = getOperationAST(parse(String(document)));
  const field = operation?.selectionSet.selections[0];
  if (!operation || operation.selectionSet.selections.length !== 1 || field?.kind !== Kind.FIELD) {
    throw new Error('Expected a document with one root field');
  }
  return { operation, field };
}

export function seedDocument(
  name: string,
  operation: OperationTypeNode,
  selections: readonly FieldNode[],
  variableDefinitions: OperationDefinitionNode['variableDefinitions'] = [],
): string {
  const definition: OperationDefinitionNode = {
    kind: Kind.OPERATION_DEFINITION,
    name: { kind: Kind.NAME, value: name },
    operation,
    variableDefinitions,
    selectionSet: { kind: Kind.SELECTION_SET, selections },
  };
  return print(definition);
}
