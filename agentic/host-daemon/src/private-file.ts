import fs from 'node:fs';
import path from 'node:path';

/** All of `text` or, after a crash, what was there before. */
export function replaceFile(file: string, text: string, mode: number): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

/** Writes `value` where only this user can read it. */
export function writePrivateJson(file: string, value: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  // npm makes the folder when it installs the program there, open to everybody.
  fs.chmodSync(dir, 0o700);
  replaceFile(file, JSON.stringify(value, null, 2), 0o600);
}
