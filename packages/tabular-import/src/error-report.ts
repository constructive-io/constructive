import { writeCsv } from './parse';
import type { ImportReport } from './types';

/** The rows that were not added, with their file cells and why, as a CSV. */
export function errorReportCsv(report: ImportReport): string {
  return writeCsv([
    ['Row', ...report.header, 'Problem'],
    ...report.failures.map((failure) => [
      String(failure.row),
      ...report.header.map((_, i) => failure.cells[i] ?? ''),
      failure.column ? `${failure.column}: ${failure.reason}` : failure.reason
    ])
  ]);
}
