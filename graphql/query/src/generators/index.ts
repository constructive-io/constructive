/**
 * Generators barrel export
 *
 * Re-exports all query/mutation generation functions and naming helpers.
 */

// SELECT, FindOne, Count query generators
export {
  buildCount,
  buildFindOne,
  buildSelect,
  cleanTableToMetaObject,
  createASTQueryBuilder,
  generateIntrospectionSchema,
} from './select';

// Mutation generators (CREATE, UPDATE, DELETE, APPEND)
export {
  type AppendMutationOptions,
  buildAppendMutation,
  buildPostGraphileCreate,
  buildPostGraphileDelete,
  buildPostGraphileUpdate,
} from './mutations';

// Subscription generators (DataRealtime)
export {
  buildRealtimeSubscription,
  type RealtimeSubscriptionOptions,
} from './subscriptions';

// Field selection utilities
export {
  convertToSelectionOptions,
  getAvailableRelations,
  isRelationalField,
  validateFieldSelection,
} from './field-selector';

// Naming helpers (server-aware inflection)
export {
  normalizeInflectionValue,
  toAppendInputTypeName,
  toAppendMutationName,
  toCamelCasePlural,
  toCreateInputTypeName,
  toCreateMutationName,
  toDeleteInputTypeName,
  toDeleteMutationName,
  toFilterTypeName,
  toFindOneQueryName,
  toOrderByEnumValue,
  toOrderByTypeName,
  toPatchFieldName,
  toRealtimeSubscriptionName,
  toTableFieldName,
  toUpdateInputTypeName,
  toUpdateMutationName,
} from './naming-helpers';
