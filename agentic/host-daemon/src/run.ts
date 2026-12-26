#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { runCli } from './cli.js';

// The published folder has its package.json next to this file.
const { version } = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'),
) as { version: string };

runCli(process.argv.slice(2), { version }).then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  console.error(`constructive-host: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
