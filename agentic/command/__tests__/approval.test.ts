import { type Approval, decideApproval } from '../src';

type Row = [dryRun: boolean, yes: boolean, interactive: boolean, destructive: boolean, forAgent: boolean, expected: Approval];

// The flags and the terminal of a run, and the consequence and the actor of the change the layer has a plan of.
const rows: Row[] = [
  [true, true, true, true, true, 'show-plan'],
  [true, false, false, false, false, 'show-plan'],
  [false, true, true, true, true, 'apply'],
  [false, true, false, false, true, 'apply'],
  [false, true, false, true, true, 'person-required'],
  [false, false, false, false, false, 'approval-required'],
  [false, false, false, true, true, 'person-required'],
  [false, false, true, false, false, 'apply'],
  [false, false, true, true, false, 'ask'],
  [false, false, true, false, true, 'ask'],
  [false, false, true, true, true, 'ask']
];

describe('decideApproval', () => {
  it.each(rows)('dry-run %s, yes %s, interactive %s, destructive %s, for an agent %s: %s', (dryRun, yes, interactive, destructive, forAgent, expected) => {
    expect(decideApproval({ dryRun, yes, interactive, destructive, forAgent })).toBe(expected);
  });

  it('hard-blocks high-severity findings non-interactively even with --yes or --approve', () => {
    expect(decideApproval({ dryRun: false, yes: true, interactive: false, destructive: false, forAgent: false, highFinding: true })).toBe('person-required');
    expect(decideApproval({ dryRun: false, yes: false, approve: 'abc123', interactive: false, destructive: false, forAgent: false, highFinding: true })).toBe('person-required');
  });

  it('asks at an interactive terminal when a non-destructive write introduces a high-severity finding', () => {
    expect(decideApproval({ dryRun: false, yes: false, interactive: true, destructive: false, forAgent: false, highFinding: true })).toBe('ask');
  });

  it('allows explicit CI break-glass when allowUnsafe is true', () => {
    expect(decideApproval({ dryRun: false, yes: true, interactive: false, destructive: true, forAgent: false, allowUnsafe: true })).toBe('apply');
    expect(decideApproval({ dryRun: false, yes: false, approve: 'abc123', interactive: false, destructive: false, forAgent: false, highFinding: true, allowUnsafe: true })).toBe('apply-if-same');
  });
});

describe('decideApproval with --approve', () => {
  it.each([true, false])('applies only the plan with that id, without a prompt (interactive %s)', (interactive) => {
    expect(decideApproval({ dryRun: false, yes: false, interactive, approve: 'abcdef123456', destructive: false, forAgent: false })).toBe('apply-if-same');
  });
});
