import assert from 'node:assert/strict';

import {
  computeRecoveryKey,
  HoldLedger,
  sameInput,
  UNKNOWN_OUTCOME_MESSAGE,
} from '../../src/drivers/hold-ledger.js';

describe('HoldLedger', () => {
  it('verifies canonical sameInput equality across key ordering and nested structures', () => {
    assert.equal(
      sameInput(
        { b: 2, a: { y: true, x: [1, { k2: 'v2', k1: 'v1' }] }, omitted: undefined },
        { a: { x: [1, { k1: 'v1', k2: 'v2' }], y: true }, b: 2 },
      ),
      true,
    );
    assert.equal(sameInput([1, 2], [2, 1]), false);
    assert.equal(sameInput({ a: 1 }, { a: '1' }), false);
    assert.equal(sameInput(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true);
    assert.equal(sameInput(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false);
    assert.equal(sameInput(new Date(1234), new Date(1234)), true);
    assert.equal(sameInput(Number.NaN, Number.NaN), true);
  });

  it('enforces idempotent resolution and at-most-once claiming with sameInput verification', () => {
    const ledger = new HoldLedger<{ approved: boolean; actorId?: string; reason?: string }>();
    const mutableInput = { command: 'rm -rf dist', env: { NODE_ENV: 'production' } };

    const opened = ledger.openHold({
      id: 'hold-1',
      key: 'key-1',
      chatId: 'chat-a',
      input: mutableInput,
      effectClass: 'external',
    });
    assert.equal(opened.status, 'pending');
    assert.equal(opened.epoch, 1);
    assert.equal(ledger.listPending().length, 1);

    // Mutating the caller's object after openHold must not tamper with the snapshotted hold input.
    mutableInput.command = 'rm -rf /';

    // Claim before resolution must fail.
    assert.deepEqual(
      ledger.claim('hold-1', { command: 'rm -rf dist', env: { NODE_ENV: 'production' } }).ok,
      false,
    );

    // First resolution wins; concurrent second resolution from another device returns false.
    assert.equal(ledger.resolveHold('hold-1', { approved: true, actorId: 'desktop-1' }), true);
    assert.equal(
      ledger.resolveHold('hold-1', { approved: false, actorId: 'phone-2', reason: 'late' }),
      false,
    );
    assert.equal(ledger.listPending().length, 0);

    // Claim with tampered input fails while leaving the hold claimable for the authentic input.
    const tampered = ledger.claim('hold-1', {
      command: 'rm -rf /',
      env: { NODE_ENV: 'production' },
    });
    assert.equal(tampered.ok, false);
    if (!tampered.ok) {
      assert.equal(tampered.reason, 'input_mismatch');
    }

    // Claim with reordered keys matching the original approved input succeeds once.
    const claimed = ledger.claim('hold-1', {
      env: { NODE_ENV: 'production' },
      command: 'rm -rf dist',
    });
    assert.equal(claimed.ok, true);
    if (claimed.ok) {
      assert.equal(claimed.hold.status, 'claimed');
      assert.equal(claimed.answer.actorId, 'desktop-1');
    }

    // Second claim is strictly rejected (at-most-once execution right).
    const secondClaim = ledger.claim('hold-1', {
      command: 'rm -rf dist',
      env: { NODE_ENV: 'production' },
    });
    assert.equal(secondClaim.ok, false);
    if (!secondClaim.ok) {
      assert.equal(secondClaim.reason, 'already_claimed');
    }
  });

  it('rejects claims on denied holds', () => {
    const ledger = new HoldLedger();
    ledger.openHold({ id: 'hold-deny', chatId: 'chat-a', input: { sql: 'DROP TABLE users' } });
    assert.equal(ledger.resolveHold('hold-deny', { approved: false, reason: 'No!' }), true);
    const result = ledger.claim('hold-deny', { sql: 'DROP TABLE users' });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, 'not_approved');
    }
  });

  it('fences holds across bumpEpoch() and restart snapshot importState()', () => {
    const ledger = new HoldLedger();
    ledger.openHold({ id: 'h-resolved', chatId: 'chat-1', input: { action: 'deploy' } });
    ledger.openHold({ id: 'h-pending', chatId: 'chat-1', input: { action: 'migrate' } });
    assert.equal(ledger.resolveHold('h-resolved', { approved: true }), true);

    const nextEpoch = ledger.bumpEpoch();
    assert.equal(nextEpoch, 2);

    // Resolved hold from epoch 1 cannot be claimed in epoch 2.
    const staleClaim = ledger.claim('h-resolved', { action: 'deploy' });
    assert.equal(staleClaim.ok, false);
    if (!staleClaim.ok) {
      assert.equal(staleClaim.reason, 'epoch_mismatch');
    }

    // Pending hold from epoch 1 cannot be resolved in epoch 2 and is excluded from active listPending().
    assert.equal(ledger.resolveHold('h-pending', { approved: true }), false);
    assert.equal(ledger.listPending().length, 0);

    // Export + import simulates a host restart and automatically bumps epoch again.
    ledger.openHold({ id: 'h-epoch2', chatId: 'chat-1', input: { step: 2 } });
    ledger.resolveHold('h-epoch2', { approved: true });
    const snapshot = ledger.exportState();

    const restored = new HoldLedger();
    const restoredEpoch = restored.importState(snapshot);
    assert.equal(restoredEpoch, 3);
    const claimAfterRestart = restored.claim('h-epoch2', { step: 2 });
    assert.equal(claimAfterRestart.ok, false);
    if (!claimAfterRestart.ok) {
      assert.equal(claimAfterRestart.reason, 'epoch_mismatch');
    }
  });

  it('cancelChat cancels pending and unclaimed-resolved holds for one chat without touching others', async () => {
    const ledger = new HoldLedger();
    ledger.openHold({ id: 'c1-p', chatId: 'chat-1', input: { a: 1 } });
    ledger.openHold({ id: 'c1-r', chatId: 'chat-1', input: { a: 2 } });
    ledger.openHold({ id: 'c1-claimed', chatId: 'chat-1', input: { a: 3 } });
    ledger.openHold({ id: 'c2-p', chatId: 'chat-2', input: { b: 1 } });

    ledger.resolveHold('c1-r', { approved: true });
    ledger.resolveHold('c1-claimed', { approved: true });
    assert.equal(ledger.claim('c1-claimed', { a: 3 }).ok, true);

    const waiter = ledger.waitForHold('c1-p');
    const cancelled = ledger.cancelChat('chat-1', 'user_stopped');
    assert.deepEqual(cancelled.sort(), ['c1-p', 'c1-r']);

    const waited = await waiter;
    assert.equal(waited?.status, 'cancelled');
    assert.equal(waited?.cancelReason, 'user_stopped');

    // Cancelled resolved hold can no longer be claimed.
    const cancelledClaim = ledger.claim('c1-r', { a: 2 });
    assert.equal(cancelledClaim.ok, false);
    if (!cancelledClaim.ok) {
      assert.equal(cancelledClaim.reason, 'cancelled');
    }

    // Already-claimed hold stays claimed; other chat's pending hold stays pending.
    assert.equal(ledger.getHold('c1-claimed')?.status, 'claimed');
    assert.deepEqual(
      ledger.listPending().map((h) => h.id),
      ['c2-p'],
    );
  });

  it('computes collision-free deterministic SHA-256 recovery keys and exports UNKNOWN_OUTCOME_MESSAGE', () => {
    const k1 = computeRecoveryKey({ sessionId: 'ab', epoch: 1, turnId: 'c', callId: 'call-1' });
    const k2 = computeRecoveryKey({ sessionId: 'ab', epoch: 1, turnId: 'c', callId: 'call-1' });
    const kBoundary = computeRecoveryKey({
      sessionId: 'a',
      epoch: 1,
      turnId: 'bc',
      callId: 'call-1',
    });
    const kEpoch2 = computeRecoveryKey({
      sessionId: 'ab',
      epoch: 2,
      turnId: 'c',
      callId: 'call-1',
    });

    assert.equal(k1, k2);
    assert.match(k1, /^[0-9a-f]{64}$/);
    assert.notEqual(k1, kBoundary);
    assert.notEqual(k1, kEpoch2);
    assert.ok(UNKNOWN_OUTCOME_MESSAGE.toLowerCase().includes('outcome unknown'));
  });
});
