import { ManagedTurn } from '../src/drivers/drivers/driver-shared.js';
import { createRecordedCallbacks } from './_driver-test-helpers.js';

function managedTurn(signal = new AbortController().signal) {
  const recorded = createRecordedCallbacks();
  const resolve = jest.fn();
  const onSettled = jest.fn();
  const onInterrupt = jest.fn();
  const onGraceTimeout = jest.fn();
  const turn = new ManagedTurn({
    turnId: 'turn',
    signal,
    callbacks: recorded.callbacks,
    graceMs: 25,
    onInterrupt,
    onGraceTimeout,
    onSettled,
    resolve,
  });
  return { turn, recorded, resolve, onSettled, onInterrupt, onGraceTimeout };
}

it('streams deltas and resolves the accumulated result only once', () => {
  const { turn, recorded, resolve, onSettled } = managedTurn();
  turn.emitText('One');
  turn.emitText(' two');
  turn.emitThinking('thinking');
  turn.settle({ stopReason: 'stop' });
  turn.settle({ stopReason: 'error' });
  expect(recorded.textDeltas).toEqual(['One', ' two']);
  expect(recorded.thinkingDeltas).toEqual(['thinking']);
  expect(onSettled).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
    finalText: 'One two', finalThinking: 'thinking', stopReason: 'stop',
  }));
});

it('keeps an empty failed result and detaches its abort listener on settlement', () => {
  const abort = new AbortController();
  const { turn, resolve, onInterrupt } = managedTurn(abort.signal);
  turn.settle({ stopReason: 'error', errorMessage: 'process exited' });
  abort.abort();
  expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
    finalText: '', stopReason: 'error', errorMessage: 'process exited',
  }));
  expect(onInterrupt).not.toHaveBeenCalled();
});

it('interrupts immediately and expires after the grace period', () => {
  jest.useFakeTimers();
  try {
    const abort = new AbortController();
    const { turn, onInterrupt, onGraceTimeout } = managedTurn(abort.signal);
    abort.abort();
    expect(turn.aborted).toBe(true);
    expect(onInterrupt).toHaveBeenCalledTimes(1);
    expect(onGraceTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(25);
    expect(onGraceTimeout).toHaveBeenCalledTimes(1);
    turn.settle({ stopReason: 'aborted' });
  } finally {
    jest.useRealTimers();
  }
});
