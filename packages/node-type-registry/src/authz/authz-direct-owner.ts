import type { NodeTypeDefinition } from '../types';
import { AGENT_IDENTITY_RISK } from './plain-words';

export const AuthzDirectOwner: NodeTypeDefinition = {
  name: 'AuthzDirectOwner',
  slug: 'authz_direct_owner',
  category: 'authz',
  display_name: 'Direct Ownership',
  description: 'Direct equality comparison between a table column and the current user ID. Simplest authorization pattern with no subqueries.',
  parameter_schema: {
    type: 'object',
    properties: {
      entity_field: {
        type: 'string',
        format: 'column-ref',
        'x-column-scope': 'local',
        description: 'Column name containing the owner user ID (e.g., owner_id)'
      }
    },
    required: [
      'entity_field'
    ],
    additionalProperties: false
  },
  tags: [
    'ownership',
    'authz'
  ],
  summary: 'Only the person whose id is in the row\'s owner column gets access, with no check on team or app membership.',
  use_when: [
    'Personal account rows with no team or app membership around them, such as a person\'s own devices or settings.',
    'A private list per person in an app that lets people in as soon as they sign up: use it for read, create, update and delete. ' +
      'It does not wait for anyone to approve the person, and the person keeps access to their rows after they leave the app or are banned.'
  ],
  avoid_when: [
    'Rows that belong to a team: use AuthzMemberOwner, so a person who leaves or is banned loses access.',
    'A private list per person, or rows only their author may change, in an app that approves its members: ' +
      'use AuthzAppMemberOwner, so a person who leaves or is banned loses access.',
    'Next to a membership policy on the same table: a removed member keeps access to every row they own.'
  ],
  risks: [
    'Access does not end when the person leaves the team or the app, or is banned.',
    AGENT_IDENTITY_RISK
  ]
};
