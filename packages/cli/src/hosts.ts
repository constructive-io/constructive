import * as fs from 'fs';
import * as path from 'path';
import { parse as parseToml } from 'smol-toml';

export const SERVER = 'constructive';

export const HOSTS = ['claude', 'codex', 'cursor'] as const;

export type Host = (typeof HOSTS)[number];

/**
 * How each host is told to start a local MCP server, as its own documentation says: Claude Code reads the project's
 * .mcp.json and asks once to trust it (code.claude.com/docs/en/mcp); Codex reads .codex/config.toml in a trusted
 * project (learn.chatgpt.com/docs/extend/mcp); Cursor reads .cursor/mcp.json (cursor.com/docs/context/mcp). `found`
 * are the files that show a host is used here: only files that host writes, its MCP or settings file. A folder such as
 * .claude is no proof, since a skill installer makes it for other hosts too, and AGENTS.md is read by many. `showsPlans` is true only for a host known to show the person the plan
 * form the server sends for each change (MCP form elicitation): every other host's entry keeps --read-only.
 */
export const HOST_SETUP: { [host in Host]: { label: string; found: string[]; mcpFile: string; format: 'json' | 'toml'; pickUp: string; showsPlans: boolean } } = {
  claude: {
    label: 'Claude Code',
    found: ['.mcp.json', '.claude/settings.json', '.claude/settings.local.json'],
    mcpFile: '.mcp.json',
    format: 'json',
    pickUp: `Claude Code asks once whether to trust the servers of .mcp.json: run claude in this directory and approve "${SERVER}".`,
    showsPlans: true
  },
  codex: {
    label: 'Codex',
    found: ['.codex/config.toml'],
    mcpFile: '.codex/config.toml',
    format: 'toml',
    pickUp: 'Codex reads .codex/config.toml in a trusted project only, and starts the server when a thread starts.',
    showsPlans: false
  },
  cursor: {
    label: 'Cursor',
    found: ['.cursor/mcp.json'],
    mcpFile: '.cursor/mcp.json',
    format: 'json',
    pickUp: 'Restart Cursor to load the server.',
    showsPlans: false
  }
};

export function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

export const UNREADABLE = Symbol('unreadable');

/** Our server in a host file, as plain data (the TOML parser's tables have no prototype): undefined when it has none. */
export function serverOf(text: string, format: 'json' | 'toml'): unknown {
  try {
    const config = format === 'toml' ? parseToml(text) : JSON.parse(text);
    const servers = (config as { mcp_servers?: unknown; mcpServers?: unknown })[format === 'toml' ? 'mcp_servers' : 'mcpServers'];
    const entry = typeof servers === 'object' && servers !== null ? (servers as Record<string, unknown>)[SERVER] : undefined;
    return entry === undefined ? undefined : JSON.parse(JSON.stringify(entry));
  } catch {
    return UNREADABLE;
  }
}

/** The host files of `cwd` whose "constructive" server runs the agent `name` with --as. */
export function hostFilesRunning(cwd: string, name: string): string[] {
  return HOSTS.map((host) => HOST_SETUP[host]).filter(({ mcpFile, format }) => {
    const text = readText(path.join(cwd, mcpFile));
    const held = text === undefined ? undefined : serverOf(text, format);
    const args = (held as { args?: unknown[] } | undefined)?.args;
    const at = Array.isArray(args) ? args.indexOf('--as') : -1;
    return at !== -1 && args[at + 1] === name;
  }).map(({ mcpFile }) => mcpFile);
}
