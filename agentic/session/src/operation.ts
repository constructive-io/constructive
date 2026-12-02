import { errorText } from './api-key';

/** How to undo a step, and what the person reads when the undo worked or failed. */
export interface Undo<T> {
  run(value: T): Promise<unknown> | unknown;
  /** Read when the undo worked; empty for an undo the person has nothing to do about. */
  undone: string;
  notUndone(value: T, reason: string): string;
}

/** One undo after a failure, as the person reads it. */
export interface Undone {
  step: string;
  undone: boolean;
  text: string;
}

/** A step or the commit failed: `cause` is what it threw, `undone` what the steps before it gave back, last first. */
export interface StepFailure {
  step: string;
  cause: unknown;
  undone: Undone[];
}

/** The undo texts of a failure as one sentence run, for the end of its message. */
export const undoneText = (undone: readonly Undone[]): string =>
  undone
    .map(({ text }) => text)
    .filter(Boolean)
    .join(' ');

type Phase = 'pending' | 'committed' | 'failed';

/**
 * An operation that changes the backend and the store, as steps with one commit point:
 *
 *   pending --step ok--> pending --commit ok--> committed --settle--> committed
 *      |                    |
 *      +--step fails--------+--commit fails--> failed (every done step undone, last first)
 *
 * Before the commit, a failed step or commit undoes the steps done so far and throws what `fail` makes of it. After
 * the commit nothing is undone: what is left runs in `settle`, which cannot fail the operation.
 */
export class Operation {
  private phase: Phase = 'pending';
  private undos: Array<{ step: string; run(): Promise<Undone> }> = [];

  constructor(private readonly fail: (failure: StepFailure) => Error) {}

  /** Run a step before the commit. `undo` reverses it when a later step or the commit fails. */
  async step<T>(name: string, run: () => Promise<T> | T, undo?: Undo<T>): Promise<T> {
    this.expect('pending', name);
    let value: T;
    try {
      value = await run();
    } catch (cause) {
      throw await this.rollBack(name, cause);
    }
    if (undo) {
      this.undos.push({
        step: name,
        run: async (): Promise<Undone> => {
          try {
            await undo.run(value);
            return { step: name, undone: true, text: undo.undone };
          } catch (err) {
            return { step: name, undone: false, text: undo.notUndone(value, errorText(err)) };
          }
        }
      });
    }
    return value;
  }

  /** The point after which nothing is undone. A failed commit undoes every step, as a failed step does. */
  async commit<T>(name: string, write: () => Promise<T> | T): Promise<T> {
    this.expect('pending', name);
    let value: T;
    try {
      value = await write();
    } catch (cause) {
      throw await this.rollBack(name, cause);
    }
    this.phase = 'committed';
    this.undos = [];
    return value;
  }

  /** Work after the commit. It cannot fail the operation, so a throw becomes what `onError` makes of it. */
  async settle<T>(name: string, run: () => Promise<T> | T, onError: (cause: unknown) => T): Promise<T> {
    this.expect('committed', name);
    try {
      return await run();
    } catch (cause) {
      return onError(cause);
    }
  }

  private async rollBack(step: string, cause: unknown): Promise<Error> {
    this.phase = 'failed';
    const undone: Undone[] = [];
    for (const undo of this.undos.reverse()) undone.push(await undo.run());
    this.undos = [];
    return this.fail({ step, cause, undone });
  }

  private expect(phase: Phase, name: string): void {
    if (this.phase !== phase) {
      throw new Error(`"${name}" ran while the operation was ${this.phase}, but it may only run while it is ${phase}. This is a bug in @agentic-kit/session; report it.`);
    }
  }
}
