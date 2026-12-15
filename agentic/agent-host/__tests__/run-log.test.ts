// The run log's table names: the host reads `agent_run`/`agent_event` by
// default, and the org plane's `org_agent_run`/`org_agent_event` when the run
// lives there. The names are what every query is built from, so they must reach
// the client exactly as given.

import type { GraphqlRunLogClient } from '@agentic-kit/run-log-client';

import type { PlatformCredential } from '../src';
import { platformRunLog } from '../src';

const credential: PlatformCredential = {
  endpoint: 'http://example.test/graphql',
  headers: () => ({})
};

describe('platformRunLog', () => {
  it('uses the app-scope names by default', () => {
    const log = platformRunLog(credential, 'r1');
    expect((log.store as GraphqlRunLogClient).names).toMatchObject({
      runTable: 'agent_run',
      eventTable: 'agent_event',
      run: 'agentRun',
      event: 'agentEvent',
      runs: 'agentRuns',
      createEvent: 'createAgentEvent'
    });
  });

  it('uses the org-plane table names it is given', () => {
    const log = platformRunLog(credential, 'r1', {
      runTable: 'org_agent_run',
      eventTable: 'org_agent_event'
    });
    expect((log.store as GraphqlRunLogClient).names).toMatchObject({
      runTable: 'org_agent_run',
      eventTable: 'org_agent_event',
      run: 'orgAgentRun',
      event: 'orgAgentEvent',
      runs: 'orgAgentRuns',
      createEvent: 'createOrgAgentEvent'
    });
  });
});
