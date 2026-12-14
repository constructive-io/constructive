import { parseArgs, UsageError } from '../src';

describe('parseArgs', () => {
  it('needs the run and takes the rest as options', () => {
    expect(parseArgs(['--run', 'r1'])).toEqual({ runId: 'r1' });
    expect(parseArgs(['--run=r1', '--harness', 'pi', '--cwd=./work', '--config', 'x.json'])).toEqual({
      runId: 'r1',
      harness: 'pi',
      cwd: './work',
      config: 'x.json'
    });
  });

  it('refuses what it does not understand, with the usage', () => {
    for (const argv of [
      [],
      ['--harness', 'pi'],
      ['--run'],
      ['--run', '--harness', 'pi'],
      ['--run', 'r1', '--run', 'r2'],
      ['--run', 'r1', '--what', 'x'],
      ['r1']
    ]) {
      expect(() => parseArgs(argv)).toThrow(UsageError);
      expect(() => parseArgs(argv)).toThrow(/usage: constructive-agent-host --run <run_id>/);
    }
  });

  it('takes the run plane table names, both or neither', () => {
    expect(parseArgs(['--run', 'r1'])).toEqual({ runId: 'r1' });
    expect(
      parseArgs(['--run', 'r1', '--run-table', 'org_agent_run', '--event-table', 'org_agent_event'])
    ).toEqual({ runId: 'r1', runTable: 'org_agent_run', eventTable: 'org_agent_event' });
    expect(
      parseArgs(['--run=r1', '--run-table=org_agent_run', '--event-table=org_agent_event'])
    ).toEqual({ runId: 'r1', runTable: 'org_agent_run', eventTable: 'org_agent_event' });

    for (const argv of [
      ['--run', 'r1', '--run-table', 'org_agent_run'],
      ['--run', 'r1', '--event-table', 'org_agent_event']
    ]) {
      expect(() => parseArgs(argv)).toThrow(UsageError);
      expect(() => parseArgs(argv)).toThrow(/--run-table and --event-table must be given together/);
    }
  });

  it('refuses a table name that is not a bare snake_case name', () => {
    for (const name of ['AgentRun', 'org-agent-run', 'org.agent_run', '1agent', '_agent', 'a b']) {
      expect(() =>
        parseArgs(['--run', 'r1', '--run-table', name, '--event-table', 'org_agent_event'])
      ).toThrow(UsageError);
      expect(() =>
        parseArgs(['--run', 'r1', '--run-table', name, '--event-table', 'org_agent_event'])
      ).toThrow(/bare snake_case table name/);
    }
  });

  it('refuses a table flag given twice', () => {
    expect(() =>
      parseArgs([
        '--run', 'r1',
        '--run-table', 'org_agent_run',
        '--run-table', 'agent_run',
        '--event-table', 'org_agent_event'
      ])
    ).toThrow(/--run-table given twice/);
  });
});
