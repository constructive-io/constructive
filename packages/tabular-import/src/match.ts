import type { ImportField, ImportMapping, ImportTable } from './types';
import { squash } from './values';

const SYNONYMS: Record<string, readonly string[]> = {
  name: ['fullname', 'contactname', 'personname'],
  email: ['emailaddress', 'mail', 'email1', 'workemail'],
  phone: ['phonenumber', 'mobile', 'mobilenumber', 'telephone', 'tel'],
  title: ['jobtitle', 'role', 'position'],
  company: ['companyname', 'organization', 'organisation', 'org', 'account', 'employer'],
  notes: ['note', 'comments', 'comment'],
  website: ['url', 'web', 'homepage']
};

const namesOf = (field: ImportField) => [squash(field.name), squash(field.label)];

const synonymsOf = (field: ImportField) =>
  namesOf(field).flatMap((name) => Object.hasOwn(SYNONYMS, name) ? SYNONYMS[name] : []);

export function isExactMatch(header: string, field: ImportField): boolean {
  const wanted = squash(header);
  return wanted !== '' && namesOf(field).includes(wanted);
}

/**
 * The mapping the card starts from: the agent's choice for a column, else an
 * exact name match, else a known synonym. Each field takes one column.
 */
export function matchColumns(
  header: readonly string[],
  fields: readonly ImportField[],
  proposed: ReadonlyMap<string, string | null> = new Map()
): ImportMapping {
  const mapping: ImportMapping = header.map((): null => null);
  const used = new Set<string>();
  const decided = new Set<number>();
  const take = (index: number, field: ImportField | undefined) => {
    if (!field || used.has(field.name)) return;
    mapping[index] = field.name;
    used.add(field.name);
    decided.add(index);
  };
  const onlyMatch = (accepts: (field: ImportField) => boolean) => {
    const matches = fields.filter(accepts);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const byName = (name: string) => fields.find((field) => field.name === name)
    ?? onlyMatch((field) => isExactMatch(name, field));

  header.forEach((column, i) => {
    const choice = proposed.get(squash(column));
    if (choice === null) decided.add(i);
    else if (choice !== undefined) take(i, byName(choice));
  });
  header.forEach((column, i) => {
    if (!decided.has(i))
      take(
        i,
        onlyMatch((field) => isExactMatch(column, field))
      );
  });
  header.forEach((column, i) => {
    if (!decided.has(i))
      take(
        i,
        onlyMatch((field) => synonymsOf(field).includes(squash(column)))
      );
  });
  return mapping;
}

export function mappingProblems(mapping: readonly (string | null)[], table: ImportTable): string[] {
  const fields = new Map(table.fields.map((field) => [field.name, field]));
  const used = new Map<string, number>();
  const problems: string[] = [];
  for (const name of mapping) {
    if (name === null) continue;
    if (!fields.has(name)) problems.push(`Unknown field “${name}”.`);
    else used.set(name, (used.get(name) ?? 0) + 1);
  }
  if (!used.size) problems.push('Choose a field for at least one column of the file.');
  for (const [name, count] of used) {
    if (count > 1) {
      problems.push(`${fields.get(name)!.label} is chosen for ${count} columns of the file. Choose it for one column.`);
    }
  }
  for (const field of table.fields) {
    if (field.required && !used.has(field.name) && !table.ownerFields.includes(field.name)) {
      problems.push(`Every new record needs ${field.label}. Choose a column of the file for it.`);
    }
  }
  return problems;
}
