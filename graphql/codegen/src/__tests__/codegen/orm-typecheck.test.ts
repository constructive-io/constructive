import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

import { generateOrm } from '../../core/codegen/orm';
import type { FieldType, Operation, Table, TypeRegistry } from '../../types/schema';

const uuid = { gqlType: 'UUID', isArray: false } as FieldType;
const string = { gqlType: 'String', isArray: false } as FieldType;

function typeCheck(files: { path: string; content: string }[]): string[] {
  const dir = fs.mkdtempSync(path.join(__dirname, '.orm-typecheck-'));
  try {
    const fileNames = files.map((file) => {
      const fileName = path.join(dir, file.path);
      fs.mkdirSync(path.dirname(fileName), { recursive: true });
      fs.writeFileSync(fileName, file.content);
      return fileName;
    });
    const program = ts.createProgram(fileNames, {
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      esModuleInterop: true,
      strict: true,
      strictNullChecks: false
    });
    return ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file?.fileName.startsWith(dir))
      .map((d) => `${path.relative(dir, d.file!.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('generated ORM for a table without a create mutation', () => {
  const fileTable: Table = {
    name: 'File',
    fields: [
      { name: 'id', type: uuid },
      { name: 'filename', type: string }
    ],
    relations: { belongsTo: [], hasOne: [], hasMany: [], manyToMany: [] },
    query: {
      all: 'files',
      one: 'file',
      create: null,
      update: 'updateFile',
      delete: 'deleteFile',
      bulkInsert: 'bulkCreateFiles',
      bulkUpsert: 'bulkUpsertFiles'
    }
  };
  const { files } = generateOrm({ tables: [fileTable], config: {} as any });
  const model = files.find((f) => f.path === 'models/file.ts');

  it('has no create, bulkCreate or bulkUpsert', () => {
    expect(model).toBeDefined();
    expect(model!.content).not.toContain('CreateFileInput');
    expect(model!.content).not.toContain('bulkCreate');
    expect(model!.content).not.toContain('bulkUpsert');
    expect(model!.content).toContain('update<');
  });

  it('type-checks', () => {
    expect(typeCheck(files)).toEqual([]);
  });
});

describe('generated ORM select across two relation levels', () => {
  const query = (one: string, all: string, type: string) => ({
    all,
    one,
    create: `create${type}`,
    update: `update${type}`,
    delete: `delete${type}`
  });
  const fields = [
    { name: 'id', type: uuid },
    { name: 'title', type: string }
  ];
  const none = { belongsTo: [] as any[], hasOne: [] as any[], hasMany: [] as any[], manyToMany: [] as any[] };
  const hasMany = (fieldName: string, referencedByTable: string) => ({
    fieldName,
    isUnique: false,
    referencedByTable,
    type: null as string | null,
    keys: [] as any[]
  });
  const belongsTo = (fieldName: string, referencesTable: string) => ({
    fieldName,
    isUnique: false,
    referencesTable,
    type: null as string | null,
    keys: [] as any[]
  });
  const tables: Table[] = [
    {
      name: 'Book',
      fields,
      relations: { ...none, hasMany: [hasMany('chapters', 'Chapter')] },
      query: query('book', 'books', 'Book')
    },
    {
      name: 'Chapter',
      fields,
      relations: {
        ...none,
        belongsTo: [belongsTo('book', 'Book')],
        hasMany: [hasMany('notes', 'Note')]
      },
      query: query('chapter', 'chapters', 'Chapter')
    },
    {
      name: 'Note',
      fields,
      relations: { ...none, belongsTo: [belongsTo('chapter', 'Chapter')] },
      query: query('note', 'notes', 'Note')
    }
  ];
  const { files } = generateOrm({ tables, config: {} as any });

  it('infers the second level instead of never', () => {
    const usage = {
      path: 'usage.ts',
      content: `
import type { InferSelectResult } from './select-types';
import type { BookSelect, BookWithRelations } from './input-types';
const select = {
  id: true,
  chapters: { select: { id: true, book: { select: { title: true } }, notes: { select: { title: true } } } }
} satisfies BookSelect;
declare const book: InferSelectResult<BookWithRelations, typeof select>;
export const noteTitle: string = book.chapters.nodes[0].notes.nodes[0].title;
export const bookTitle: string = book.chapters.nodes[0].book.title;
// @ts-expect-error a field the select left out is not on the result
export const missing = book.chapters.nodes[0].notes.nodes[0].id;
`
    };
    expect(typeCheck([...files, usage])).toEqual([]);
  });
});

describe('generated ORM for ConstructiveInternalType* string domain scalars', () => {
  const scalar = (gqlType: string) => ({ gqlType, isArray: false }) as FieldType;
  const none = { belongsTo: [] as any[], hasOne: [] as any[], hasMany: [] as any[], manyToMany: [] as any[] };
  const contactTable: Table = {
    name: 'Contact',
    fields: [
      { name: 'id', type: uuid },
      { name: 'email', type: scalar('ConstructiveInternalTypeEmail') },
      { name: 'website', type: scalar('ConstructiveInternalTypeUrl') },
      { name: 'host', type: scalar('ConstructiveInternalTypeHostname') },
      { name: 'origin', type: scalar('ConstructiveInternalTypeOrigin') },
      { name: 'resume', type: scalar('ConstructiveInternalTypeAttachment') }
    ],
    relations: none,
    query: {
      all: 'contacts',
      one: 'contact',
      create: 'createContact',
      update: 'updateContact',
      delete: 'deleteContact'
    }
  };
  const typeRegistry: TypeRegistry = new Map([
    ['ConstructiveInternalTypeEmail', { kind: 'SCALAR', name: 'ConstructiveInternalTypeEmail' }],
    ['ConstructiveInternalTypeUrl', { kind: 'SCALAR', name: 'ConstructiveInternalTypeUrl' }],
    ['ConstructiveInternalTypeHostname', { kind: 'SCALAR', name: 'ConstructiveInternalTypeHostname' }],
    ['ConstructiveInternalTypeOrigin', { kind: 'SCALAR', name: 'ConstructiveInternalTypeOrigin' }],
    ['ConstructiveInternalTypeAttachment', { kind: 'SCALAR', name: 'ConstructiveInternalTypeAttachment' }],
    [
      'ConstructiveInternalTypeEmailFilter',
      {
        kind: 'INPUT_OBJECT',
        name: 'ConstructiveInternalTypeEmailFilter',
        inputFields: [
          { name: 'equalTo', type: { kind: 'SCALAR', name: 'String' } },
          { name: 'equalToInsensitive', type: { kind: 'SCALAR', name: 'ConstructiveInternalTypeEmail' } },
          { name: 'includesInsensitive', type: { kind: 'SCALAR', name: 'ConstructiveInternalTypeEmail' } }
        ]
      }
    ],
    [
      'ConstructiveInternalTypeOriginFilter',
      {
        kind: 'INPUT_OBJECT',
        name: 'ConstructiveInternalTypeOriginFilter',
        inputFields: [
          { name: 'equalTo', type: { kind: 'SCALAR', name: 'ConstructiveInternalTypeOrigin' } },
          { name: 'equalToInsensitive', type: { kind: 'SCALAR', name: 'String' } },
          { name: 'includesInsensitive', type: { kind: 'SCALAR', name: 'ConstructiveInternalTypeOrigin' } }
        ]
      }
    ],
    [
      'ContactFilter',
      {
        kind: 'INPUT_OBJECT',
        name: 'ContactFilter',
        inputFields: [
          { name: 'email', type: { kind: 'INPUT_OBJECT', name: 'ConstructiveInternalTypeEmailFilter' } },
          { name: 'origin', type: { kind: 'INPUT_OBJECT', name: 'ConstructiveInternalTypeOriginFilter' } }
        ]
      }
    ]
  ]);
  const customQueries: Operation[] = [
    {
      name: 'currentOrigin',
      kind: 'query',
      args: [],
      returnType: { kind: 'SCALAR', name: 'ConstructiveInternalTypeOrigin' }
    },
    {
      name: 'contactEmail',
      kind: 'query',
      args: [
        {
          name: 'email',
          type: { kind: 'NON_NULL', name: null, ofType: { kind: 'SCALAR', name: 'ConstructiveInternalTypeEmail' } }
        }
      ],
      returnType: { kind: 'NON_NULL', name: null, ofType: { kind: 'SCALAR', name: 'ConstructiveInternalTypeEmail' } }
    }
  ];
  const { files } = generateOrm({
    tables: [contactTable],
    customOperations: { queries: customQueries, mutations: [], typeRegistry },
    config: {} as any
  });

  it('types all 5 domain scalars as string, keeps their filters, and compiles custom scalar queries without *Select', () => {
    const inputTypes = files.find((f) => f.path === 'input-types.ts')!.content;
    expect(inputTypes).not.toContain('ConstructiveInternalTypeEmail = unknown');
    expect(inputTypes).toContain('export interface ConstructiveInternalTypeEmailFilter');
    expect(inputTypes).toContain('export interface ConstructiveInternalTypeOriginFilter');

    const usage = {
      path: 'usage.ts',
      content: `
import type { Contact, ContactFilter, CreateContactInput } from './input-types';
import { createQueryOperations } from './query';
declare const contact: Contact;
export const e: string = contact.email;
export const u: string = contact.website;
export const h: string = contact.host;
export const o: string = contact.origin;
export const a: string = contact.resume;
export const input: CreateContactInput = {
  contact: {
    email: 'ada@example.com',
    website: 'https://example.com',
    host: 'example.com',
    origin: 'https://example.com',
    resume: 'https://example.com/cv.pdf'
  }
};
export const where: ContactFilter = {
  email: { equalToInsensitive: 'ada@example.com' },
  origin: { equalTo: 'https://example.com' }
};
declare const q: ReturnType<typeof createQueryOperations>;
export const originCall = q.currentOrigin();
export const emailCall = q.contactEmail({ email: 'ada@example.com' });
`
    };
    expect(typeCheck([...files, usage])).toEqual([]);
  });
});
