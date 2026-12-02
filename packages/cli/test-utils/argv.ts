const PASSTHROUGH = new Set(['server', 'explorer', 'codegen']);
const NAMES_OUTPUT = new Set(['--json', '--format', '--help', '-h', '--llms', '--version', '--schema']);

/**
 * The argv of a run whose test reads the JSON envelope: `--json`, which is the only way to ask for it, unless the run
 * names its output itself or the command takes its own flags.
 */
export function jsonArgv(argv: string[]): string[] {
  if (PASSTHROUGH.has(argv[0]) || argv[0] === 'help' || argv.some((word) => NAMES_OUTPUT.has(word.split('=')[0]))) return argv;
  const end = argv.indexOf('--');
  return end === -1 ? [...argv, '--json'] : [...argv.slice(0, end), '--json', ...argv.slice(end)];
}
