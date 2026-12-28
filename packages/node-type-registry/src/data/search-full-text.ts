import type { NodeTypeDefinition } from '../types';

export const SearchFullText: NodeTypeDefinition = {
  name: 'SearchFullText',
  slug: 'search_full_text',
  category: 'search',
  display_name: 'Full-Text Search',
  description: 'Enables full-text search over the selected fields with configurable weights and language settings. An indexed tsvector column stays up to date as the source fields change.',
  parameter_schema: {
    type: 'object',
    properties: {
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the tsvector column',
        default: 'search'
      },
      source_fields: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            field: {
              type: 'string',
              format: 'column-ref',
              description: 'Name of the source column'
            },
            weight: {
              type: 'string',
              enum: [
                'A',
                'B',
                'C',
                'D'
              ],
              description: 'tsvector weight class (A=highest, D=lowest)',
              default: 'D'
            },
            lang: {
              type: 'string',
              description: 'PostgreSQL text search configuration',
              default: 'english'
            }
          },
          required: [
            'field'
          ]
        },
        description: 'Source columns that feed the tsvector. Each has a field name, weight (A-D), and language config.'
      },
      lang_column: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column name whose value determines the text search configuration per row. ' +
          'Set this to choose the stemming language per row instead of using the source fields\' fixed language settings.'
      },
      search_score_weight: {
        type: 'number',
        description: 'Weight for this algorithm in composite searchScore',
        default: 1
      }
    },
    required: [
      'source_fields'
    ]
  },
  tags: [
    'search',
    'fts',
    'tsvector',
    'schema'
  ]
};
