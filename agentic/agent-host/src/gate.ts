// The run gate as this host attaches it: the operator's rules from the host
// config, approvals asked and answered on the run log (`@agentic-kit/run-log-gate`,
// the same lane the Job host uses), and every verdict recorded there too. The
// structured `approval_*` events mirror the questions on the session so an
// attached client sees them without reading the log back.

import type { ApprovalChannel, ApprovalRequest } from '@agentic-kit/harness';
import { runGatePolicy } from '@agentic-kit/harness';
import type { RunLogStore } from '@agentic-kit/run-log';
import { runLogApprovals, runLogGateDecisions } from '@agentic-kit/run-log-gate';
import type { AgentEvent } from '@constructive-db/machine-protocol';

import type { ApprovalsConfig, GateConfig } from './config';
import type { HostGateLane } from './harness';

export interface HostGateOptions {
  store: RunLogStore;
  runId: string;
  gate: GateConfig;
  approvals: ApprovalsConfig;
  onEvent: (event: AgentEvent) => void;
}

export interface HostGate {
  lane: HostGateLane;
  /** Wait for the verdicts already taken to be on the log. */
  flush(): Promise<void>;
}

export function hostGate(options: HostGateOptions): HostGate {
  const { store, runId, onEvent } = options;
  const inner = runLogApprovals({
    store,
    runId,
    timeoutMs: options.approvals.timeoutMs,
    onTimeout: options.approvals.onTimeout,
    ...(options.approvals.intervalMs !== undefined
      ? { intervalMs: options.approvals.intervalMs }
      : {})
  });
  const approvals: ApprovalChannel = {
    async request(request: ApprovalRequest) {
      onEvent({
        kind: 'approval_requested',
        requestId: request.toolCallId,
        tool: request.toolName,
        input: request.input,
        ...(request.reason !== undefined ? { reason: request.reason } : {})
      });
      const outcome = await inner.request(request);
      onEvent({
        kind: 'approval_resolved',
        requestId: request.toolCallId,
        decision: outcome.decision,
        ...(outcome.reason !== undefined ? { reason: outcome.reason } : {})
      });
      return outcome;
    }
  };
  const decisions = runLogGateDecisions({ store, runId });
  return {
    lane: {
      policy: runGatePolicy({
        rules: (options.gate.rules ?? []).map(rule => ({
          tool: rule.tool,
          decision: rule.decision,
          ...(rule.reason !== undefined ? { reason: rule.reason } : {})
        })),
        ...(options.gate.defaultDecision !== undefined
          ? { defaultDecision: options.gate.defaultDecision }
          : {})
      }),
      approvals,
      onDecision: decisions.onDecision
    },
    flush: () => decisions.flush()
  };
}
