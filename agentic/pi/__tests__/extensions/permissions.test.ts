import type { PermissionEngine } from '@agentic-kit/permissions';

import { composeRun } from '../../src';

describe('composeRun with a permissions lane', () => {
  it('loads permissions before the gate, so the gate never sees a built-in it does not own', () => {
    const engine = {} as PermissionEngine;
    const run = composeRun({
      runId: 'r',
      permissions: { engine, getMode: () => 'workspace' },
      gate: { policy: { defaultDecision: 'allow' } }
    });

    expect(run.extensions).toHaveLength(2);
    expect(run.extensions[0]).toBe(run.lanes.permissions?.extension);
    expect(run.extensions[1]).toBe(run.lanes.gate?.extension);
  });
});
