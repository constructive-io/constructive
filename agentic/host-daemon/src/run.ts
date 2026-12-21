#!/usr/bin/env node
import { runCli } from './cli.js';

runCli(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  console.error(`constructive-host: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
