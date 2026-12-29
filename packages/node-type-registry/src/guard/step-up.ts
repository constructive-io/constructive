import { conditionDefs, conditionProperties } from '../conditions';
import type { NodeTypeDefinition } from '../types';

export const GuardStepUp: NodeTypeDefinition = {
  name: 'GuardStepUp',
  slug: 'guard_step_up',
  category: 'guard',
  display_name: 'Guard Step-Up',
  description:
    'Attaches a BEFORE trigger that calls require_step_up() to enforce recent ' +
    'strong verification (password, MFA, or identity-provider assertion) before ' +
    'allowing mutations. Requires a ' +
    'provisioned sessions_module (with app_settings_auth) for the target database. ' +
    'The step_up_window is read from app_settings_auth at runtime (default 30 minutes). ' +
    'Supports compound conditions (AND/OR/NOT), watch_fields (fire only when specific ' +
    'fields change), and simple condition_field/condition_value leaf conditions.',
  parameter_schema: {
    type: 'object',
    $defs: conditionDefs,
    properties: {
      step_up_type: {
        type: 'string',
        pattern: '^[a-z][a-z0-9_]*$',
        description:
          'The attribute a recent proof must carry, such as mfa or fresh_auth, ' +
          'named as a lowercase identifier. Each attribute is a row of ' +
          'step_up_attributes in the target database, and require_step_up ' +
          'refuses a name that has no row when the guard runs.',
        default: 'fresh_auth',
      },
      methods: {
        type: 'array',
        items: { type: 'string', pattern: '^[a-z][a-z0-9_]*$' },
        minItems: 1,
        description:
          'The proof methods this guard takes, such as totp or webauthn_uv. A proof ' +
          'counts only when its method carries the attribute in step_up_methods and ' +
          'is named here, so the list narrows what the attribute admits and never adds to it.',
      },
      accepts_shortcuts: {
        type: 'boolean',
        description:
          'Set false to make this guard refuse the two shortcuts the attribute would ' +
          'take: an API key minted with MFA and a principal with bypass_step_up. ' +
          'True adds nothing to an attribute whose row refuses them.',
      },
      max_age: {
        type: 'string',
        description:
          'Interval string such as 5 minutes. The proof must be newer than this. ' +
          'The window used is the shorter of it and the step_up_window setting.',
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
