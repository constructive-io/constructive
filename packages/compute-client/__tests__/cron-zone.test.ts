import assert from 'node:assert/strict';

import { describeUtcRule, nextRunAt, toLocalRule, toUtcRule } from '../src';

const SHANGHAI = 480;
const KOLKATA = 330;
const NEW_YORK_DST = -240;

const localParts = (instant: number, offset: number) => {
  const shifted = new Date(instant + offset * 60_000);
  return {
    day: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
};

describe('toUtcRule', () => {
  it('moves a daily local time to UTC in Asia/Shanghai', () => {
    assert.equal(toUtcRule('0 9 * * *', SHANGHAI), '0 1 * * *');
    assert.equal(toUtcRule('0 9 * * 1-5', SHANGHAI), '0 1 * * 1-5');
  });

  it('rolls the day back when the UTC time falls on the previous day', () => {
    assert.equal(toUtcRule('30 6 * * 1', SHANGHAI), '30 22 * * 0');
    assert.equal(toUtcRule('0 2 * * 1-5', SHANGHAI), '0 18 * * 0-4');
    assert.equal(toUtcRule('0 3 15 * *', SHANGHAI), '0 19 14 * *');
  });

  it('rolls the day forward for a zone behind UTC', () => {
    assert.equal(toUtcRule('0 21 * * 5', NEW_YORK_DST), '0 1 * * 6');
  });

  it('moves the minute field for a half-hour zone', () => {
    assert.equal(toUtcRule('0 9 * * *', KOLKATA), '30 3 * * *');
  });

  it('keeps rules that every hour or every day shifts onto themselves', () => {
    assert.equal(toUtcRule('*/15 * * * *', SHANGHAI), '*/15 * * * *');
    assert.equal(toUtcRule('0 * * * *', SHANGHAI), '0 * * * *');
    assert.equal(toUtcRule('0 9 * * *', 0), '0 9 * * *');
  });

  it('never turns a listed day field into a star', () => {
    assert.equal(toUtcRule('0 2 * * 0-6', SHANGHAI), '0 18 * * 0-6');
  });

  it('returns null when no UTC rule fires at the same instants', () => {
    assert.equal(toUtcRule('0 3 1 * *', SHANGHAI), null);
    assert.equal(toUtcRule('0 3 * 1 *', SHANGHAI), null);
    assert.equal(toUtcRule('0 * * * 1', SHANGHAI), null);
    assert.equal(toUtcRule('*/15 9 * * *', KOLKATA), null);
  });

  it('does not change how restricted day fields match when shifting across midnight', () => {
    assert.equal(toUtcRule('0 1 10 * */2', 120), null);
    assert.equal(toLocalRule('0 23 */2 * 2', 120), null);
    assert.equal(toUtcRule('0 3 10 * */2', 120), '0 1 10 * */2');
    assert.equal(toUtcRule('0 1 * * */2', 120), '0 23 * * 1,3,5-6');
  });
});

describe('toLocalRule', () => {
  it('reverses toUtcRule', () => {
    for (const rule of ['0 9 * * *', '30 6 * * 1', '0 2 * * 1-5', '0 3 15 * *']) {
      assert.equal(toLocalRule(toUtcRule(rule, SHANGHAI)!, SHANGHAI), rule);
    }
  });
});

describe('describeUtcRule', () => {
  it('describes the stored UTC rule in local time', () => {
    assert.equal(describeUtcRule('0 1 * * *', SHANGHAI), 'every day');
    assert.equal(describeUtcRule('0 22 * * 0', SHANGHAI), 'Mondays at 06:00');
    assert.equal(describeUtcRule('0 19 1 * *', SHANGHAI), 'monthly on the 2nd at 03:00');
  });

  it('labels a rule with no local form as UTC', () => {
    assert.equal(describeUtcRule('0 20 28 * *', SHANGHAI), 'monthly on the 28th at 20:00 UTC');
  });
});

describe('nextRunAt agrees with the local rule', () => {
  const from = new Date('2026-09-22T00:00:00Z').getTime();

  it('fires at 09:00 Shanghai time for a local daily rule', () => {
    const next = nextRunAt(toUtcRule('0 9 * * *', SHANGHAI)!, from)!;
    assert.equal(next, new Date('2026-09-22T01:00:00Z').getTime());
    assert.equal(localParts(next, SHANGHAI).hour, 9);
  });

  it('fires on Monday 06:30 Shanghai time across the day roll-over', () => {
    const next = nextRunAt(toUtcRule('30 6 * * 1', SHANGHAI)!, from)!;
    assert.deepEqual(localParts(next, SHANGHAI), { day: 1, hour: 6, minute: 30 });
  });
});
