import assert from 'node:assert/strict';

import { describeRule, nextRunAt } from '../src';

const at = (iso: string) => new Date(iso).getTime();

describe('describeRule', () => {
  it('uses the preset label for preset rules', () => {
    assert.equal(describeRule('* * * * *'), 'every minute');
    assert.equal(describeRule('0 9 * * *'), 'every day');
  });

  it('keeps common shapes compact', () => {
    assert.equal(describeRule('*/15 * * * *'), 'every 15 minutes');
    assert.equal(describeRule('30 * * * *'), 'hourly at :30');
    assert.equal(describeRule('0 5 * * *'), 'daily at 05:00');
    assert.equal(describeRule('30 9 * * 1'), 'Mondays at 09:30');
    assert.equal(describeRule('0 9 * * 1-5'), 'weekdays at 09:00');
    assert.equal(describeRule('0 9 * * 1,4'), 'Mon, Thu at 09:00');
    assert.equal(describeRule('0 8 15 * *'), 'monthly on the 15th at 08:00');
    assert.equal(describeRule('0 5 1 1 *'), 'Jan 1 at 05:00');
  });

  it('falls back to cronstrue for exotic rules', () => {
    assert.equal(describeRule('*/15 8-10 * * *'), 'every 15 minutes, between 08:00 and 10:59');
  });

  it('falls back to the raw rule when it cannot parse', () => {
    assert.equal(describeRule('not a rule'), 'not a rule');
  });
});

describe('nextRunAt', () => {
  it('fires at the next minute boundary for * * * * *', () => {
    assert.equal(nextRunAt('* * * * *', at('2026-09-22T10:15:30Z')), at('2026-09-22T10:16:00Z'));
  });

  it('fires the same day when the time is still ahead', () => {
    assert.equal(nextRunAt('0 9 * * *', at('2026-09-22T08:00:00Z')), at('2026-09-22T09:00:00Z'));
  });

  it('rolls to the next day when the time has passed', () => {
    assert.equal(nextRunAt('0 9 * * *', at('2026-09-22T09:00:00Z')), at('2026-09-23T09:00:00Z'));
  });

  it('finds a yearly rule months ahead', () => {
    assert.equal(nextRunAt('0 5 1 1 *', at('2026-09-22T12:00:00Z')), at('2027-01-01T05:00:00Z'));
  });

  it('matches day-of-week (2026-09-28 is a Monday)', () => {
    assert.equal(nextRunAt('30 9 * * 1', at('2026-09-23T00:00:00Z')), at('2026-09-28T09:30:00Z'));
  });

  it('treats 7 as Sunday', () => {
    assert.equal(nextRunAt('0 0 * * 7', at('2026-09-22T00:00:00Z')), at('2026-09-27T00:00:00Z'));
  });

  it('fires on day-of-month OR day-of-week when both are restricted', () => {
    // 2026-09-25 is a Friday, ahead of the 13th of October.
    assert.equal(nextRunAt('0 0 13 * 5', at('2026-09-22T12:00:00Z')), at('2026-09-25T00:00:00Z'));
  });

  it("requires both day fields when one is a '*' step (vixie star flag)", () => {
    // dow '*/2' keeps the star flag, so the 13th must also be an even
    // weekday. 2026-10-13 is a Tuesday (2) — plain OR would fire 2026-09-22.
    assert.equal(nextRunAt('0 0 13 * */2', at('2026-09-22T12:00:00Z')), at('2026-10-13T00:00:00Z'));
  });

  it('handles steps and ranges', () => {
    assert.equal(
      nextRunAt('*/15 8-10 * * *', at('2026-09-22T10:50:00Z')),
      at('2026-09-23T08:00:00Z'),
    );
  });

  it('finds a leap day more than a year out', () => {
    assert.equal(nextRunAt('0 0 29 2 *', at('2026-09-22T12:00:00Z')), at('2028-02-29T00:00:00Z'));
  });

  it('returns null for unparsable rules', () => {
    assert.equal(nextRunAt('bogus', 0), null);
    assert.equal(nextRunAt('61 * * * *', 0), null);
    assert.equal(nextRunAt('* * * *', 0), null);
  });

  it('returns null when the rule never fires', () => {
    assert.equal(nextRunAt('0 0 31 2 *', at('2026-09-22T12:00:00Z')), null);
  });
});
