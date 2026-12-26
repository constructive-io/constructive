/** Why the platform did not do what a call asked for. */
export class PlatformError extends Error {
  constructor(
    /** The platform's own name for the refusal, such as `PAIRING_REFUSED`. */
    readonly code: string,
    /** The same call may work later. */
    readonly temporary: boolean,
    message: string,
  ) {
    super(message);
    this.name = 'PlatformError';
  }
}

/** Refusals that any other call would get too. */
export const ABOUT_MACHINE = ['MACHINE_REVOKED', 'MACHINE_CREDENTIAL_INVALID', 'DATABASE_TOO_OLD'];

const TIMEOUT_MS = 20_000;

interface GraphQLAnswer {
  data?: Record<string, { result?: unknown } | null> | null;
  errors?: Array<{ message?: string; extensions?: { code?: string; class?: string } }>;
}

/**
 * Runs one mutation of the platform's `remote` API and returns its `result`;
 * `select` names the fields of a result that has some. A host has no sign-in:
 * what it proves itself with is in `input`, which never becomes part of the
 * query text, the URL or an error.
 */
export async function callPlatform<T>(
  api: string,
  mutation: string,
  input: Record<string, unknown>,
  { select = '', signal }: { select?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const type = `${mutation[0].toUpperCase()}${mutation.slice(1)}Input`;
  const query = `mutation ($input: ${type}!) { ${mutation}(input: $input) { result ${select} } }`;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let status: number;
  let answer: GraphQLAnswer;
  try {
    const response = await fetch(api, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: { input } }),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    status = response.status;
    answer = (await response.json()) as GraphQLAnswer;
  } catch (err) {
    if (signal?.aborted) throw signal.reason;
    const { cause, message } = err as Error;
    throw new PlatformError('UNREACHABLE', true, `${api} did not answer: ${cause instanceof Error ? cause.message : message}`);
  }
  const error = answer?.errors?.[0];
  if (error) {
    const { code, class: kind } = error.extensions ?? {};
    if (!code && /^(Cannot query field|Unknown type)/.test(error.message ?? '')) {
      throw new PlatformError('DATABASE_TOO_OLD', false, `This database has no ${mutation}.`);
    }
    // A refusal is an ordinary answer; an error status or class is the server's own trouble.
    const isTrouble = status !== 200 || !code || kind === 'internal' || code === 'MUTATION_OUTCOME_UNKNOWN';
    throw new PlatformError(code ?? 'UNKNOWN', isTrouble, code ?? error.message ?? `HTTP ${status}`);
  }
  const payload = answer?.data?.[mutation];
  if (status !== 200 || !payload) {
    throw new PlatformError('UNREACHABLE', true, `${api} answered HTTP ${status}`);
  }
  return payload.result as T;
}
