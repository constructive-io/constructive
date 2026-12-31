import type { NodeTypeDefinition } from '../types';

export const CheckPresence: NodeTypeDefinition = {
  name: 'CheckPresence',
  slug: 'check_presence',
  category: 'check',
  display_name: 'Check Presence',
  description:
    'Adds a CHECK constraint on how many of a set of nullable columns are set: at_least_one, exactly_one, at_most_one, or all_or_none. Use it for a row that must point at one of several parents (client OR job OR workflow) through real foreign keys. Compiled to num_nonnulls(...) via AST helpers.',
  parameter_schema: {
    type: 'object',
    properties: {
      columns: {
        type: 'array',
        items: { type: 'string', format: 'column-ref' },
        description: 'Nullable columns the rule counts',
        minItems: 2,
      },
      arity: {
        type: 'string',
        enum: ['at_least_one', 'exactly_one', 'at_most_one', 'all_or_none'],
        description: 'How many of the columns a row must set',
      },
    },
    required: ['columns', 'arity'],
  },
  tags: ['check', 'constraint', 'validation', 'presence', 'arity'],
};
