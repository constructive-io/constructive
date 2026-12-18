import cronstrue from 'cronstrue';

export type CronPreset = { label: string; rule: string };

export const CRON_PRESETS: CronPreset[] = [
  { label: 'Every minute', rule: '* * * * *' },
  { label: 'Every hour', rule: '0 * * * *' },
  { label: 'Every day', rule: '0 9 * * *' },
];

/** Shape check only (5 whitespace-separated fields) — the backend is authoritative. */
export function isValidRule(rule: string): boolean {
  return rule.trim().split(/\s+/).length === 5;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

function describeDows(dow: string): string | null {
  if (dow === '1-5') return 'weekdays';
  const days = dow.split(',').map((d) => (d === '7' ? 0 : Number(d)));
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return null;
  if (days.length === 1) return `${DAY_NAMES[days[0]]}s`;
  return days.map((d) => DAY_NAMES[d].slice(0, 3)).join(', ');
}

/** Compact one-liner for the common rule shapes; cronstrue for the rest. */
export function describeRule(rule: string): string {
  const preset = CRON_PRESETS.find((p) => p.rule === rule.trim());
  if (preset) return preset.label.toLowerCase();
  const fields = rule.trim().split(/\s+/);
  if (fields.length === 5) {
    const [minute, hour, dom, month, dow] = fields;
    const stepMatch = /^\*\/(\d+)$/.exec(minute);
    if (stepMatch && hour === '*' && dom === '*' && month === '*' && dow === '*') {
      return `every ${stepMatch[1]} minutes`;
    }
    if (/^\d+$/.test(minute) && hour === '*' && dom === '*' && month === '*' && dow === '*') {
      return `hourly at :${minute.padStart(2, '0')}`;
    }
    if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) {
      const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
      if (dom === '*' && month === '*') {
        if (dow === '*') return `daily at ${time}`;
        const days = describeDows(dow);
        if (days) return `${days} at ${time}`;
      }
      if (/^\d+$/.test(dom) && dow === '*') {
        if (month === '*') return `monthly on the ${ordinal(Number(dom))} at ${time}`;
        if (/^\d+$/.test(month) && Number(month) >= 1 && Number(month) <= 12) {
          return `${MONTH_NAMES[Number(month) - 1]} ${Number(dom)} at ${time}`;
        }
      }
    }
  }
  try {
    const described = cronstrue.toString(rule.trim(), { use24HourTimeFormat: true });
    return described.charAt(0).toLowerCase() + described.slice(1);
  } catch {
    return rule;
  }
}

export function parseField(field: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1) return null;
    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = min;
      hi = max;
    } else if (/^\d+$/.test(rangePart)) {
      lo = Number(rangePart);
      hi = stepPart === undefined ? lo : max;
    } else {
      const match = /^(\d+)-(\d+)$/.exec(rangePart);
      if (!match) return null;
      lo = Number(match[1]);
      hi = Number(match[2]);
    }
    if (lo < min || hi > max || lo > hi) return null;
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

/**
 * The next fire time after `from`, or null when the rule can't be parsed or
 * won't fire within ten years. Standard 5-field cron evaluated in UTC, like the
 * backend scheduler (app_jobs.schedule_next_run).
 * Day fields follow vixie-cron: when either day-of-month or day-of-week
 * starts with '*', a day must match both; otherwise matching either fires.
 */
export function nextRunAt(rule: string, from: number = Date.now()): number | null {
  const fields = rule.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const minutes = parseField(fields[0], 0, 59);
  const hours = parseField(fields[1], 0, 23);
  const dom = parseField(fields[2], 1, 31);
  const months = parseField(fields[3], 1, 12);
  const dow = parseField(fields[4], 0, 7);
  if (!minutes || !hours || !dom || !months || !dow) return null;
  if (dow.has(7)) dow.add(0);
  const domStar = fields[2].startsWith('*');
  const dowStar = fields[4].startsWith('*');

  const cursor = new Date(from);
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  const limit = from + 10 * 366 * 24 * 3_600_000;
  while (cursor.getTime() <= limit) {
    if (!months.has(cursor.getUTCMonth() + 1)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0);
      continue;
    }
    const domMatch = dom.has(cursor.getUTCDate());
    const dowMatch = dow.has(cursor.getUTCDay());
    const dayMatches = domStar || dowStar ? domMatch && dowMatch : domMatch || dowMatch;
    if (!dayMatches) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0);
      continue;
    }
    if (!hours.has(cursor.getUTCHours())) {
      cursor.setUTCHours(cursor.getUTCHours() + 1, 0);
      continue;
    }
    if (!minutes.has(cursor.getUTCMinutes())) {
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
      continue;
    }
    return cursor.getTime();
  }
  return null;
}
