import type { NodeTypeDefinition } from '../types';

export const DataSlug: NodeTypeDefinition = {
  name: 'DataSlug',
  slug: 'data_slug',
  category: 'data',
  display_name: 'Slug',
  description: 'Keeps a URL-friendly slug in sync with the selected source value when a row is created or updated.',
  parameter_schema: {
    type: 'object',
    properties: {
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the field to slugify',
        default: 'slug'
      },
      source_field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Optional source field name (defaults to field_name)'
      }
    },
    required: []
  },
  tags: [
    'transform',
    'behavior'
  ]
};
