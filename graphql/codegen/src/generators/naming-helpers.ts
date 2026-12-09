/**
 * Re-export naming helpers from @constructive-io/graphql-query.
 *
 * Server-aware inflection naming functions now live in graphql-query.
 */
export {
  normalizeInflectionValue,
  toCreateInputTypeName,
  toCreateMutationName,
  toDeleteInputTypeName,
  toDeleteMutationName,
  toFilterTypeName,
  toFindOneQueryName,
  toOrderByEnumValue,
  toPatchFieldName,
  toTableFieldName,
  toUpdateInputTypeName,
  toUpdateMutationName,
} from '@constructive-io/graphql-query';
