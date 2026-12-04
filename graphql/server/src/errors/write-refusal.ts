/**
 * Whether PostgreSQL refused the caller's write, which is the caller's answer
 * rather than a server fault.
 *
 * @module errors/write-refusal
 */

const WRITE_REFUSAL_SQLSTATES = new Set([
  '42501', // insufficient_privilege: a missing grant or an RLS WITH CHECK refusal
  '25006' // read_only_sql_transaction: a read_only credential tried to write
]);

export const isWriteRefusal = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && WRITE_REFUSAL_SQLSTATES.has(code);
};
