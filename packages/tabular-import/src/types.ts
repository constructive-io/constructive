import type { NewTable } from './new-table';

export const CSV_MAX_BYTES = 5 * 1024 * 1024;
export const CSV_MAX_ROWS = 5000;

export type FieldKind =
  | 'text'
  | 'email'
  | 'url'
  | 'integer'
  | 'bigint'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'enum'
  | 'uuid'
  | 'json'
  | 'link';

export type ImportField = {
  /** The field of the create input. A link writes its key column, such as `companyId`. */
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  options?: string[];
  unique?: boolean;
  primaryKey?: boolean;
  link?: { table: string; labelField: string; keyField?: string };
  linkOptions?: { name: string; label: string }[];
};

export type UniqueConstraintInfo = { name: string; columns: string[]; isPrimary?: boolean };

export type DuplicateMode = 'fail' | 'skip' | 'upsert';

export type MatchKeySpec = { columns: string[]; constraint?: string };

export type ImportTable = {
  name: string;
  label: string;
  fields: ImportField[];
  /** Columns that the app fills with the signed-in user. */
  ownerFields: string[];
  uniqueConstraints?: UniqueConstraintInfo[];
};

/** One entry per file column: the field that it fills, or null for "do not import". */
export type ImportMapping = (string | null)[];

export type DateOrder = 'mdy' | 'dmy';

export type ImportChoice = {
  table: string;
  mapping: ImportMapping;
  dateOrder: DateOrder;
  linkMatches?: Record<string, string>;
  duplicateMode?: DuplicateMode;
  matchKey?: MatchKeySpec;
  /** Set when the import creates the table. */
  newTable?: NewTable;
};

export type ImportProblem = { row: number; column: string; value: string; reason: string };

export type ImportColumnView = {
  header: string;
  sample: string;
  field: string | null;
  /** The header differs from the field's name, so the match is a guess to check. */
  suggested: boolean;
};

export type PreviewRow = { row: number; cells: { text: string; problem?: string }[] };

export type ProposalView = {
  file: { name: string; rows: number };
  table: string;
  tables: { name: string; label: string }[];
  fields: ImportField[];
  columns: ImportColumnView[];
  dateOrder: DateOrder;
  linkMatches?: Record<string, string>;
  /** A date of the file that reads two ways, or null when the order is clear. */
  dateQuestion: string | null;
  problems: ImportProblem[];
  problemRows: number;
  ready: number;
  missingRequired: string[];
  ownerNote: boolean;
  preview: PreviewRow[];
  /** Set when the import creates the table. */
  newTable?: NewTable;
  /** Why the import cannot run as it stands. */
  blocked?: string;
};

/** A row that was not added, with its file cells for the error report. */
export type FailedRow = { row: number; reason: string; column: string; cells: string[] };

export type ImportReport = {
  outcome: 'done' | 'stopped' | 'cancelled';
  table: string;
  tableLabel: string;
  fileName: string;
  total: number;
  added: number;
  updated?: number;
  skipped?: number;
  header: string[];
  failures: FailedRow[];
  /** Rows never sent because the import was stopped. */
  notSent: number;
  /** Why a step before the rows failed. */
  error?: string;
};
