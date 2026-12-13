import type { NodeTypeDefinition } from '../types';

export const AuthzNoPrincipal: NodeTypeDefinition = {
  name: 'AuthzNoPrincipal',
  slug: 'authz_no_principal',
  category: 'authz',
  display_name: 'Not a Principal',
  description:
    "Compares the session's principal claim to its user claim to refuse callers acting as a separate principal. It does not refuse user-bound API keys. Typically applied as a restrictive policy alongside a permissive membership policy.",
  parameter_schema: {
    type: 'object',
    properties: {},
    additionalProperties: false
  },
  tags: [
    'authz'
  ],
  summary: 'A limit: a call made with a principal identity of its own does not pass.',
  use_when: [
    'A write callers acting as a separate principal must not make, as a limit on top of the policy that grants access.'
  ],
  avoid_when: [
    'As the policy that grants access: it does not check the row.',
    'As proof that a person is present: an agent driving a person\'s own session passes.'
  ],
  risks: [
    'Used on its own as a grant, it lets every session with no principal of its own reach every row.'
  ]
};
