import type { DateOrder, ImportField } from './types';

export type Parsed = { ok: true; value: unknown } | { ok: false; reason: string };

const ok = (value: unknown): Parsed => ({ ok: true, value });
const bad = (reason: string): Parsed => ({ ok: false, reason });

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRUE = new Set(['true', 'yes', 'y', '1']);
const FALSE = new Set(['false', 'no', 'n', '0']);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const SLASH_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
const ISO_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const NAMED_MONTH =
  /^(?:(\d{1,2})\s+([a-z]+)\.?|([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?),?\s+(\d{4})$/i;

const WHOLE = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/;
const DECIMAL = /^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/;

const two = (n: number) => String(n).padStart(2, '0');

function calendarDay(year: number, month: number, day: number): string | null {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}` : null;
}

export function parseDay(text: string, order: DateOrder): string | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return calendarDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const slash = SLASH_DATE.exec(text);
  if (slash) {
    const [a, b] = [Number(slash[1]), Number(slash[2])];
    const year = slash[3].length === 2 ? 2000 + Number(slash[3]) : Number(slash[3]);
    return order === 'mdy' ? calendarDay(year, a, b) : calendarDay(year, b, a);
  }
  const named = NAMED_MONTH.exec(text);
  if (!named) return null;
  const word = (named[2] ?? named[3]).slice(0, 3).toLowerCase();
  const month = MONTHS.indexOf(word) + 1;
  return month ? calendarDay(Number(named[5]), month, Number(named[1] ?? named[4])) : null;
}

/**
 * The order that the file's numeric dates show, and a sample to ask about when
 * they do not settle it (every date reads both ways, or the dates disagree).
 */
export function detectDateOrder(values: readonly string[]): {
  order: DateOrder;
  question: string | null;
} {
  let monthFirst = false;
  let dayFirst = false;
  let ambiguous: string | null = null;
  for (const value of values) {
    const match = SLASH_DATE.exec(value.trim());
    if (!match) continue;
    const [a, b] = [Number(match[1]), Number(match[2])];
    if (a > 12 && parseDay(value.trim(), 'dmy')) dayFirst = true;
    else if (b > 12 && parseDay(value.trim(), 'mdy')) monthFirst = true;
    else if (a !== b && parseDay(value.trim(), 'mdy') && parseDay(value.trim(), 'dmy')) ambiguous ??= value.trim();
  }
  if (dayFirst && !monthFirst) return { order: 'dmy', question: null };
  if (monthFirst && !dayFirst) return { order: 'mdy', question: null };
  return { order: 'mdy', question: ambiguous ?? (monthFirst && dayFirst
    ? values.find((value) => SLASH_DATE.test(value.trim()) && parseDay(value.trim(), 'mdy') !== null)?.trim() ?? null
    : null) };
}

export function parseValue(field: ImportField, raw: string, order: DateOrder): Parsed {
  const text = raw.trim();
  switch (field.kind) {
  case 'email':
    return EMAIL.test(text) ? ok(text) : bad('Not an email address.');
  case 'url':
    return /^https?:\/\/\S+$/i.test(text) ? ok(text) : bad('Not a web address.');
  case 'integer': {
    const number = Number(text.replace(/,/g, ''));
    return WHOLE.test(text) && Number.isSafeInteger(number) ? ok(number) : bad('Not a whole number.');
  }
  case 'bigint':
    return WHOLE.test(text) ? ok(text.replace(/,/g, '')) : bad('Not a whole number.');
  case 'decimal': {
    const digits = text.replace(/^[$€£]\s*/, '');
    return DECIMAL.test(digits) ? ok(digits.replace(/,/g, '')) : bad('Not a number.');
  }
  case 'boolean': {
    const word = text.toLowerCase();
    if (TRUE.has(word)) return ok(true);
    return FALSE.has(word) ? ok(false) : bad('Not yes or no.');
  }
  case 'date': {
    const day = parseDay(text, order);
    return day ? ok(day) : bad('Not a date.');
  }
  case 'datetime': {
    const day = parseDay(text, order);
    // A bare day is midnight on this computer, so it shows as the same day.
    if (day) return ok(new Date(`${day}T00:00:00`).toISOString());
    const stamp = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}/.exec(text);
    const time = stamp && parseDay(stamp[1], order) ? Date.parse(text) : Number.NaN;
    return Number.isNaN(time) ? bad('Not a date.') : ok(new Date(time).toISOString());
  }
  case 'enum': {
    const options = field.options ?? [];
    const match = options.find((option) => squash(option) === squash(text));
    return match ? ok(match) : bad(`Not one of: ${options.join(', ')}.`);
  }
  case 'uuid':
    return UUID.test(text) ? ok(text) : bad('Not an id.');
  case 'json':
    try {
      return ok(JSON.parse(text));
    } catch {
      return bad('Not valid JSON.');
    }
  default:
    return ok(raw);
  }
}

/** Letters and digits only, so `Due on`, `due_on` and `dueOn` compare equal. */
export const squash = (text: string): string => text.replace(/[^a-z0-9]/gi, '').toLowerCase();
