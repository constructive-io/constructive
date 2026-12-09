import type { CommandErrorCode } from '@agentic-kit/command';
import type { ToolFailureCode } from '@agentic-kit/harness';

/**
 * The failure codes only this CLI answers, each with its exit code and one sentence: what it means for the caller,
 * and what to do. The tools (`TOOL_FAILURE_MEANINGS`) and the command layer (`COMMAND_ERROR_CODES`) say their own.
 */
export const CLI_ERROR_CODES = {
  'agent-conflict': { exit: '2', meaning: '--as names an agent while a CONSTRUCTIVE_* credential or endpoint variable is set, so nothing ran: unset the variable, or leave out --as.' },
  'agent-unusable': {
    exit: '4, or 1 when no access token could be minted for a moment',
    meaning:
      'The agent cannot act now: its key ended or was refused, its context names another backend, or no token could be minted (retryable; the key is unchanged). ' +
      'meta.next holds the steps you take without --as: agent renew, or agent delete and agent add.'
  },
  'confirmation-refused': {
    exit: '1',
    meaning: 'signup --confirm reached the backend, and the address is still not confirmed: the password is not the one of the sign-up, or the link is used, replaced or expired. Check the password, or run the step in meta.next for a new link.'
  },
  'context-conflict': { exit: '2', meaning: '--context names a context while a CONSTRUCTIVE_* variable chooses another backend, so nothing ran: unset the variable, or leave out --context.' },
  'context-in-use': {
    exit: '1',
    meaning:
      'The command would drop a credential that is still valid, so nothing changed. meta.next ends it first: agent delete <name> for each agent in error.details.agents, ' +
      'which needs the sign-in, then logout --context <name> for a session other endpoints issued. Or store the backend under another --name.'
  },
  'incomplete-backend': { exit: '1', meaning: 'The context lacks the endpoint of a plane (Desktop may have stored it), so nothing ran: the step adds it again with every plane.' },
  'invalid-backend': {
    exit: '1',
    meaning: 'The context holds an endpoint that cannot be used, such as plain http to another machine, so nothing was sent to it: the step stores the context again with that endpoint replaced.'
  },
  'invalid-binding': {
    exit: '2',
    meaning: 'The binding in .constructive/project.json holds a value that is not of its form (error.details.variable names the entry), so nothing ran and the value is not shown: run the step in meta.next, or remove the file and bind again.'
  },
  'invalid-credentials': { exit: '4', meaning: 'The email or the password is wrong: check both, then sign in again.' },
  'invalid-override': { exit: '2', meaning: 'A CONSTRUCTIVE_* variable is set wrong, or without the one it needs (error.details.variable names it), so nothing ran: fix or unset it.' },
  'not-a-person': { exit: '2', meaning: 'The stored sign-in is a principal\'s, and only a person adds or changes agents: sign in as the person.' },
  'person-required': {
    exit: '4',
    meaning:
      'The command sets up or removes a second factor, which only the person does, in their own terminal: it asks for their password or a code, and can show a secret that must not reach an agent or a log. ' +
      'Nothing changed. Hand the step in meta.next to the person.'
  },
  'reset-refused': {
    exit: '1',
    meaning: 'password reset --confirm reached the backend, and the password is not reset: the link was used, replaced by a later one, or has expired. Run the step in meta.next for a new link.'
  },
  'second-factor-required': { exit: '4', meaning: 'The password was accepted, and the sign-in waits for the code of the account\'s second factor: run the step in meta.next with the code on stdin.' },
  'second-factor-unsupported': { exit: '4', meaning: 'The account\'s only second factor gives no code to type, such as a security key: sign in through the app.' },
  'sign-in-refused': { exit: '1', meaning: 'The backend refused the sign-in, for the reason its message gives (an address not confirmed yet, a locked account): follow the hint, wait, or ask an administrator.' },
  'store-unusable': {
    exit: '1',
    meaning:
      'The local store, the directory that keeps the sign-in and the contexts, cannot be used at error.details.path: a directory of it cannot be made, or a file of it is damaged. ' +
      'Nothing was read or written there: the hint says how to fix it.'
  },
  'unknown-agent': { exit: '2', meaning: 'You have no agent with the name --as gives under this context, so nothing ran: run agent list, or add the agent.' },
  'unknown-context': { exit: '2', meaning: '--context names no stored context, so nothing ran: the message lists the known ones.' },
  'unsafe-path': {
    exit: '1',
    meaning: 'A write would go through a symbolic link that leaves the directory or points nowhere, so nothing was written: replace or remove the link in error.details.link.'
  }
} as const satisfies Record<string, { exit: string; meaning: string }>;

/** Every code a CliError of this CLI may carry: its own, the command layer's, or a tool's. A new one needs its sentence to compile. */
export type CliCode = keyof typeof CLI_ERROR_CODES | CommandErrorCode | ToolFailureCode;
