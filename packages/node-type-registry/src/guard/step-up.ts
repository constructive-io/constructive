import { conditionDefs, conditionProperties } from '../conditions';
import type { NodeTypeDefinition } from '../types';

export const GuardStepUp: NodeTypeDefinition = {
  name: 'GuardStepUp',
  slug: 'guard_step_up',
  category: 'guard',
  display_name: 'Guard Step-Up',
  description:
    'Requires recent strong verification (password, MFA, or identity-provider assertion) for selected writes. Requires the sessions module with authentication settings; its verification window defaults to 30 minutes. Conditions and watched fields can limit which writes require verification.',
  parameter_schema: {
    type: 'object',
    $defs: conditionDefs,
    properties: {
      step_up_type: {
        type: 'string',
        pattern: '^[a-z][a-z0-9_]*$',
        description:
          'The attribute a recent proof must carry, such as mfa or fresh_auth, ' +
          'named as a lowercase identifier. Verification fails if the attribute is not configured for the database.',
        default: 'fresh_auth',
      },
      events: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['INSERT', 'UPDATE', 'DELETE'],
        },
        description: 'Which DML events require step-up verification',
        default: ['UPDATE', 'DELETE'],
      },
      ...conditionProperties,
    },
    required: [],
  },
  tags: ['guard', 'triggers', 'auth', 'step-up', 'mfa', 'security'],
};
