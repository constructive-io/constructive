import type { GrantScope, PermissionPrompt } from './types';

export interface ApprovalRequest {
  runId: string;
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
  /** The policy's reason for asking. */
  reason?: string;
  requestedAt: string;
  /**
   * The card for a call this package judged; absent for every other gate. A
   * channel that sees it renders this instead of its own prompt, and may offer
   * the grant scopes.
   */
  permission?: PermissionPrompt;
}

export interface ApprovalOutcome {
  decision: 'allow' | 'deny';
  reason?: string;
  /** Who decided, when the channel knows. */
  actorId?: string;
  /** On `allow`: remember it beyond this call. Absent means once. */
  grant?: { scope: GrantScope };
}

export interface ApprovalChannel {
  /** Resolves once a decision exists; may take as long as a human takes. */
  request(request: ApprovalRequest): Promise<ApprovalOutcome>;
}
