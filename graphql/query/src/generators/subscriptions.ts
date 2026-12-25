/**
 * Subscription generators for PostGraphile DataRealtime (`on<Table>Changed`)
 * Uses AST-based approach for all subscription document generation.
 */
import * as t from 'gql-ast';
import type { FieldNode } from 'graphql';
import { OperationTypeNode, print } from 'graphql';

import { TypedDocumentString } from '../client/typed-document';
import type { Table } from '../types/schema';
import {
  toRealtimeSubscriptionName,
  toTableFieldName,
} from './naming-helpers';

/**
 * Options for building a PostGraphile DataRealtime subscription document.
 */
export interface RealtimeSubscriptionOptions {
  /** Override the GraphQL operation name (defaults to `<subscriptionField>Subscription`). */
  operationName?: string;
  /**
   * Override the subscription root field (e.g. from `_meta`
   * `MetaRealtime.subscriptionFieldName`). Defaults to `on<Type>Changed`.
   */
  subscriptionField?: string;
  /**
   * Fields to select on the payload's record field.
   * Defaults to `['__typename']` for wakeup-only subscriptions so row data is
   * not transmitted over the notification channel unless explicitly requested.
   */
  rowFields?: readonly string[];
  /** Include the payload `event` field (defaults to true). */
  includeEvent?: boolean;
}

/**
 * Build a PostGraphile DataRealtime subscription document via AST:
 * `subscription <Operation> { <onTableChanged> { event <tableField> { __typename } } }`
 */
export function buildRealtimeSubscription(
  table: Table,
  options: RealtimeSubscriptionOptions = {},
): TypedDocumentString<Record<string, unknown>, Record<string, never>> {
  const subscriptionField =
    options.subscriptionField ?? toRealtimeSubscriptionName(table.name, table);
  const recordField = toTableFieldName(table.name, table);
  const rowFields =
    options.rowFields && options.rowFields.length > 0
      ? options.rowFields
      : ['__typename'];

  const payloadSelections: FieldNode[] = [];
  if (options.includeEvent !== false) {
    payloadSelections.push(t.field({ name: 'event' }));
  }
  payloadSelections.push(
    t.field({
      name: recordField,
      selectionSet: t.selectionSet({
        selections: rowFields.map((name) => t.field({ name })),
      }),
    }),
  );

  const ast = t.document({
    definitions: [
      t.operationDefinition({
        operation: OperationTypeNode.SUBSCRIPTION,
        name: options.operationName ?? `${subscriptionField}Subscription`,
        selectionSet: t.selectionSet({
          selections: [
            t.field({
              name: subscriptionField,
              selectionSet: t.selectionSet({
                selections: payloadSelections,
              }),
            }),
          ],
        }),
      }),
    ],
  });

  const queryString = print(ast);

  return new TypedDocumentString(queryString, {
    __ast: ast,
  }) as TypedDocumentString<Record<string, unknown>, Record<string, never>>;
}
