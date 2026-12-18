import { describeRule, parseField } from './cron';

const DAY_MINUTES = 24 * 60;

/** Minutes the local clock runs ahead of UTC right now (Asia/Shanghai: 480). */
export function localOffsetMinutes(at: number = Date.now()): number {
  return -new Date(at).getTimezoneOffset();
}

// A full day field never collapses to '*': cron matches '*' day fields with
// different rules than listed ones.
function formatValues(values: number[], min: number, max: number, allowStar = true): string {
  const sorted = [...values].sort((a, b) => a - b);
  if (allowStar && sorted.length === max - min + 1) return '*';
  const parts: string[] = [];
  let start = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) continue;
    const end = sorted[i - 1];
    parts.push(start === end ? `${start}` : `${start}-${end}`);
    start = sorted[i];
  }
  return parts.join(',');
}

function sameSet(a: Set<number>, b: number[]): boolean {
  return a.size === b.length && b.every((v) => a.has(v));
}

// Moves a 5-field rule by `delta` minutes. Returns null when the moved rule
// cannot fire at exactly the same instants, for example when a shifted day of
// the month would cross a month boundary.
function shiftRule(rule: string, delta: number): string | null {
  const fields = rule.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  if (delta === 0) return fields.join(' ');
  const [minuteField, hourField, domField, monthField, dowField] = fields;
  const minutes = parseField(minuteField, 0, 59);
  const hours = parseField(hourField, 0, 23);
  if (!minutes || !hours) return null;

  const shiftedMinutes = new Set<number>();
  const shiftedHours = new Set<number>();
  const carries = new Set<number>();
  for (const h of hours) {
    for (const m of minutes) {
      const total = h * 60 + m + delta;
      const carry = Math.floor(total / DAY_MINUTES);
      const inDay = total - carry * DAY_MINUTES;
      shiftedMinutes.add(inDay % 60);
      shiftedHours.add(Math.floor(inDay / 60));
      carries.add(carry);
    }
  }
  if (shiftedMinutes.size * shiftedHours.size !== minutes.size * hours.size) return null;

  const minuteOut = sameSet(minutes, [...shiftedMinutes])
    ? minuteField
    : formatValues([...shiftedMinutes], 0, 59);
  const hourOut = sameSet(hours, [...shiftedHours])
    ? hourField
    : formatValues([...shiftedHours], 0, 23);

  const everyDay = domField === '*' && monthField === '*' && dowField === '*';
  if (everyDay) return [minuteOut, hourOut, domField, monthField, dowField].join(' ');
  if (carries.size !== 1) return null;
  const [carry] = carries;
  if (carry === 0) return [minuteOut, hourOut, domField, monthField, dowField].join(' ');
  if (monthField !== '*') return null;
  // Listing both shifted day fields would change cron's day match from AND to OR.
  if (
    domField !== '*' &&
    dowField !== '*' &&
    (domField.startsWith('*') || dowField.startsWith('*'))
  ) return null;

  let domOut = domField;
  if (domField !== '*') {
    const dom = parseField(domField, 1, 31);
    if (!dom) return null;
    const shifted = [...dom].map((d) => d + carry);
    if ([...dom, ...shifted].some((d) => d < 1 || d > 28)) return null;
    domOut = formatValues(shifted, 1, 31, false);
  }
  let dowOut = dowField;
  if (dowField !== '*') {
    const dow = parseField(dowField, 0, 7);
    if (!dow) return null;
    const shifted = new Set([...dow].map((d) => ((((d % 7) + carry) % 7) + 7) % 7));
    dowOut = formatValues([...shifted], 0, 6, false);
  }
  return [minuteOut, hourOut, domOut, monthField, dowOut].join(' ');
}

/** The UTC rule that fires at the same instants as a local rule, or null. */
export function toUtcRule(
  localRule: string,
  offsetMinutes: number = localOffsetMinutes(),
): string | null {
  return shiftRule(localRule, -offsetMinutes);
}

/** The local rule that fires at the same instants as a UTC rule, or null. */
export function toLocalRule(
  utcRule: string,
  offsetMinutes: number = localOffsetMinutes(),
): string | null {
  return shiftRule(utcRule, offsetMinutes);
}

/** The stored UTC rule in words, in local time. Rules with no local form say UTC. */
export function describeUtcRule(
  utcRule: string,
  offsetMinutes: number = localOffsetMinutes(),
): string {
  const local = toLocalRule(utcRule, offsetMinutes);
  return local === null ? `${describeRule(utcRule)} UTC` : describeRule(local);
}
