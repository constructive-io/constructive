import type { FieldKind, ImportField, ImportTable } from '../src';
import { detectDateOrder, isExactMatch, mappingProblems, matchColumns, parseDay, parseValue } from '../src';

function field(name: string, kind: FieldKind, required = false, options?: string[]): ImportField {
  return { name, label: name, kind, required, options };
}

test.each<[FieldKind, string, unknown]>([
  ['text', ' sample ', ' sample '],
  ['link', 'Acme', 'Acme'],
  ['email', ' ada@example.com ', 'ada@example.com'],
  ['url', 'https://example.com', 'https://example.com'],
  ['integer', '1,234', 1234],
  ['bigint', '-12,345,678,901,234,567', '-12345678901234567'],
  ['decimal', '€ 1,234.5670', '1234.5670'],
  ['boolean', 'No', false],
  ['date', '1 July 2024', '2024-07-01'],
  ['datetime', '2024-07-01T09:00:00+02:00', '2024-07-01T07:00:00.000Z'],
  ['enum', 'in-progress', 'IN_PROGRESS'],
  ['uuid', 'f2ad9822-8cc2-489b-a452-cc5e36a77777', 'f2ad9822-8cc2-489b-a452-cc5e36a77777'],
  ['json', '{"ok":true}', { ok: true }]
])('coerces %s', (kind, raw, value) => {
  expect(parseValue(field('col', kind, false, ['IN_PROGRESS']), raw, 'mdy')).toEqual({ ok: true, value });
});

test.each<[FieldKind, string]>([
  ['email', 'no-at'], ['url', 'ftp://example.com'], ['integer', '9007199254740992'],
  ['bigint', '1.1'], ['decimal', '1,2,345'], ['boolean', 'maybe'], ['date', '02/29/2023'],
  ['datetime', '2024-02-30T12:00:00Z'], ['enum', 'unknown'], ['uuid', 'id'], ['json', '{']
])('rejects malformed %s values', (kind, raw) => {
  expect(parseValue(field('col', kind), raw, 'mdy').ok).toBe(false);
});

test('detects date ordering and leaves genuinely ambiguous input for review', () => {
  expect(detectDateOrder(['03/04/24', '13/04/24'])).toEqual({ order: 'dmy', question: null });
  expect(detectDateOrder(['04/13/24'])).toEqual({ order: 'mdy', question: null });
  expect(detectDateOrder(['03/04/24'])).toEqual({ order: 'mdy', question: '03/04/24' });
  expect(detectDateOrder([])).toEqual({ order: 'mdy', question: null });
  expect(parseDay('03/04/24', 'dmy')).toBe('2024-04-03');
});

test('prefers proposals, then exact matches, then unambiguous synonyms', () => {
  const fields = [field('name', 'text'), field('email', 'email'), field('dueOn', 'date')];
  const proposed = new Map([['workemail', null], ['suggestion', 'name']]);
  expect(isExactMatch('Due on', fields[2])).toBe(true);
  expect(matchColumns(['Full Name', 'Email Address', 'Due on', 'Work Email', 'Suggestion'], fields, proposed))
    .toEqual([null, 'email', 'dueOn', null, 'name']);
  expect(matchColumns(['Date'], [{ ...fields[2], label: 'Date' }, { ...fields[0], label: 'Date' }]))
    .toEqual([null]);
});

test('validates known unique assignments and required fields', () => {
  const table: ImportTable = {
    name: 'contacts', label: 'Contacts', ownerFields: ['ownerId'],
    fields: [field('email', 'email', true), field('name', 'text'), field('ownerId', 'uuid', true)]
  };
  expect(mappingProblems(['email', null], table)).toEqual([]);
  expect(mappingProblems([null], table).join(' ')).toMatch(/at least one/);
  expect(mappingProblems(['name', 'name', 'unknown'], table).join(' ')).toMatch(/unknown.*name.*email/i);
});
