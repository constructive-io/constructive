import type { ProjectFile } from '@agentic-kit/db-tools';
import * as fs from 'fs';
import * as path from 'path';

/** Binds `project` as `db create` and `setup agent` write the binding; `file` is written as it is, checked or not. */
export function writeBinding(project: string, file: ProjectFile | Record<string, unknown>): void {
  fs.mkdirSync(path.join(project, '.constructive'), { recursive: true });
  fs.writeFileSync(path.join(project, '.constructive', 'project.json'), JSON.stringify(file));
}

/** The binding of `project` as JSON, or undefined when there is none. */
export function readBinding(project: string): ProjectFile | undefined {
  const file = path.join(project, '.constructive', 'project.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}
