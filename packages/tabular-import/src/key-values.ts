import type { ImportField } from './types';
import { parseValue } from './values';

export const present = (value: unknown) => value != null && (typeof value !== 'string' || value.trim() !== '');

export function comparable(value: unknown, field?: ImportField): string {
  if (field?.kind === 'integer' || field?.kind === 'bigint' || field?.kind === 'decimal') {
    const parsed = parseValue(field, String(value), 'mdy');
    if (parsed.ok) {
      const [whole, fraction = ''] = String(parsed.value).replace(/^[+-]/, '').split('.');
      const integral = whole.replace(/^0+/, '') || '0';
      const fractional = fraction.replace(/0+$/, '');
      return `${String(parsed.value).startsWith('-') && (integral !== '0' || fractional) ? '-' : ''}${integral}${fractional ? `.${fractional}` : ''}`;
    }
  }
  if (field?.kind === 'uuid') return String(value).toLowerCase();
  if (field?.kind === 'json' || (typeof value === 'object' && value !== null)) {
    return JSON.stringify(value, (_, item) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
        : item
    );
  }
  return String(value);
}
