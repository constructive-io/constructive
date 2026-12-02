/**
 * The CONSTRUCTIVE_* variables the agentic packages read, and the one place that reads them from the process. Every
 * reader takes this view; a host or a test passes its own environment, and only the default comes from process.env.
 */
export type ConstructiveEnv = Readonly<Record<string, string | undefined>>;

/** Base directory of the stash, for tests and isolated runs. Desktop reads the same variable. */
export const STASH_DIR_ENV = 'CONSTRUCTIVE_STASH_DIR';

/** The CONSTRUCTIVE_* variables of `env` (default: the process's), as given: '' stays '', so a reader can refuse it. */
export function getConstructiveEnv(env: NodeJS.ProcessEnv = process.env): ConstructiveEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('CONSTRUCTIVE_')));
}
