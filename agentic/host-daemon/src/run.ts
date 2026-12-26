#!/usr/bin/env node
// Without `node:`, which Node.js 12 does not know: it has to get as far as the check.
import fs from 'fs';
import path from 'path';

import { refuseNode } from './node-version.js';

// The published folder has its package.json next to this file.
const { version, engines } = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'),
) as { version: string; engines: { node: string } };

async function main(): Promise<number> {
  const oldNode = refuseNode(engines.node, process.versions.node);
  if (oldNode) throw new Error(oldNode);
  // Loaded only now: an old Node.js fails on what this imports.
  const { runCli } = await import('./cli.js');
  return runCli(process.argv.slice(2), { version, program: __filename });
}

main().then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  console.error(`constructive-host: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
