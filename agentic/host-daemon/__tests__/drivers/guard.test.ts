import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  checkCodeRulesForTool,
  extractHeredocWrites,
  inspectCodeContent,
} from '../../src/drivers/guard/code-rules.js';
import { evaluatePreToolUse, normalizePreToolUsePayload } from '../../src/drivers/guard/evaluator.js';
import {
  evaluateHardDeny,
  PARENT_AGENT_SESSION_STAMP_ENV_KEYS,
  scrubHarnessEnv,
} from '../../src/drivers/guard/hard-deny.js';

describe('code-rules', () => {
  it('enforces TS-001 (as any) while allowing @ts-expect-error lines and generated files', () => {
    const denied = inspectCodeContent('src/feature.ts', 'const user = data as any;\n');
    assert.equal(denied?.id, 'TS-001');
    assert.match(denied?.reason ?? '', /constructive-gotchas/);

    const allowedExpect = inspectCodeContent(
      'src/feature.ts',
      'const user = data as any; // @ts-expect-error legacy bridge\n',
    );
    assert.equal(allowedExpect, null);

    assert.equal(inspectCodeContent('src/generated/sdk.ts', 'const x = y as any;'), null);
    assert.equal(inspectCodeContent('node_modules/pkg/index.ts', 'const x = y as any;'), null);
    assert.equal(inspectCodeContent('.constructive/tmp.ts', 'const x = y as any;'), null);
    assert.equal(inspectCodeContent('src/auto.ts', '// @generated\nconst x = y as any;'), null);
    assert.equal(
      inspectCodeContent('src/auto.ts', '/* GENERATED FILE */\nconst x = y as any;'),
      null,
    );
  });

  it('enforces CODEGEN-001 for gql/graphql templates and inline GraphQL strings', () => {
    const templateHit = inspectCodeContent(
      'packages/app/src/hooks.ts',
      'const q = gql`query Users { users { id } }`;',
    );
    assert.equal(templateHit?.id, 'CODEGEN-001');

    const inlineHit = inspectCodeContent(
      'packages/app/src/hooks.ts',
      'const q = "mutation CreateTask($id: UUID!) { createTask(id: $id) { id } }";',
    );
    assert.equal(inlineHit?.id, 'CODEGEN-001');

    const safe = inspectCodeContent(
      'packages/app/src/hooks.ts',
      'const label = "querying tasks from sdk";',
    );
    assert.equal(safe, null);
  });

  it('enforces UI-001 only in renderer packages/app/src/ paths', () => {
    const rendererHit = inspectCodeContent(
      'packages/app/src/components/DeleteBtn.tsx',
      'if (confirm("Delete item?")) remove();',
    );
    assert.equal(rendererHit?.id, 'UI-001');

    const windowAlertHit = inspectCodeContent(
      'packages/app/src/pages/Home.tsx',
      'window.alert("Saved");',
    );
    assert.equal(windowAlertHit?.id, 'UI-001');

    // Method call on an object (e.g. toast.alert) is allowed.
    assert.equal(
      inspectCodeContent('packages/app/src/pages/Home.tsx', 'notifier.alert("Saved");'),
      null,
    );

    // Non-renderer file is allowed.
    assert.equal(inspectCodeContent('packages/cli/src/main.ts', 'prompt("Enter name");'), null);
  });

  it('enforces SCHEMA-001 outside packages/*/deploy/*.sql and allows deploy SQL', () => {
    const rawSqlHit = inspectCodeContent(
      'migrations/001.sql',
      'ALTER TABLE users ADD COLUMN x int;',
    );
    assert.equal(rawSqlHit?.id, 'SCHEMA-001');

    const rawCodeHit = inspectCodeContent(
      'packages/api/src/migrate.ts',
      'await db.query("CREATE SCHEMA app_private");',
    );
    assert.equal(rawCodeHit?.id, 'SCHEMA-001');

    const deployAllowed = inspectCodeContent(
      'packages/db/deploy/schemas.sql',
      'CREATE SCHEMA app_public;\nALTER TABLE app_public.users ADD COLUMN bio text;',
    );
    assert.equal(deployAllowed, null);
  });

  it('extracts bash heredoc writes (forward and reversed) and checks code rules on Bash + apply_patch', () => {
    const cmd = [
      "cat > packages/app/src/view.tsx << 'EOF'",
      'export function View() { alert("oops"); }',
      'EOF',
      "cat << 'SQL' > scripts/hack.sql",
      'CREATE SCHEMA rogue;',
      'SQL',
    ].join('\n');

    const writes = extractHeredocWrites(cmd);
    assert.equal(writes.length, 2);
    assert.equal(writes[0].path, 'packages/app/src/view.tsx');
    assert.equal(writes[1].path, 'scripts/hack.sql');

    const bashViolation = checkCodeRulesForTool('Bash', { command: cmd });
    assert.equal(bashViolation?.ruleId, 'UI-001');

    const patchViolation = checkCodeRulesForTool('apply_patch', {
      patch: [
        '*** Begin Patch',
        '*** Update File: src/client.ts',
        '@@',
        '-const oldVal = ok;',
        '+const badVal = ok as any;',
        '*** End Patch',
      ].join('\n'),
    });
    assert.equal(patchViolation?.ruleId, 'TS-001');

    // Removing `as any` in a patch must be allowed!
    const cleanupPatch = checkCodeRulesForTool('apply_patch', {
      patch: [
        '*** Begin Patch',
        '*** Update File: src/client.ts',
        '@@',
        '-const badVal = ok as any;',
        '+const typedVal: User = ok;',
        '*** End Patch',
      ].join('\n'),
    });
    assert.equal(cleanupPatch, null);
  });

  it('enforces AI-001 uniformly across direct inspection, Write, Edit, MultiEdit, apply_patch, and Bash heredocs', () => {
    const rendererFile = 'packages/app/src/components/ChatPanel.tsx';

    // Direct provider URLs, browser bypass flags, and direct SDK imports all trigger AI-001.
    for (const badSnippet of [
      'await fetch("https://api.anthropic.com/v1/messages");',
      'await fetch("https://api.openai.com/v1/chat/completions");',
      'await fetch("https://generativelanguage.googleapis.com/v1beta/models");',
      'const headers = { "anthropic-dangerous-direct-browser-access": "true" };',
      'const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });',
      'import Anthropic from "@anthropic-ai/sdk";',
      "import OpenAI from 'openai';",
      'const sdk = require("@anthropic-ai/sdk");',
    ]) {
      const hit = inspectCodeContent(rendererFile, badSnippet);
      assert.equal(hit?.id, 'AI-001', `expected AI-001 for: ${badSnippet}`);
      assert.match(hit?.reason ?? '', /custom-tools/);
    }

    // Non-renderer files and generated files remain allowed.
    assert.equal(
      inspectCodeContent('packages/api/src/llm.ts', 'import OpenAI from "openai";'),
      null,
    );
    assert.equal(
      inspectCodeContent(rendererFile, '// @generated\nimport Anthropic from "@anthropic-ai/sdk";'),
      null,
    );

    // Fires across external harness Write, Edit, MultiEdit, apply_patch, and reversed Bash heredoc.
    const claudeWrite = evaluatePreToolUse({
      tool_name: 'Write',
      tool_input: {
        file_path: rendererFile,
        content: 'import Anthropic from "@anthropic-ai/sdk";',
      },
    });
    assert.equal(claudeWrite.decision, 'deny');
    if (claudeWrite.decision === 'deny') assert.equal(claudeWrite.violation.ruleId, 'AI-001');

    const agyEdit = evaluatePreToolUse({
      toolName: 'edit_file',
      parameters: {
        Path: rendererFile,
        Replacement: 'new OpenAI({ dangerouslyAllowBrowser: true })',
      },
    });
    assert.equal(agyEdit.decision, 'deny');
    if (agyEdit.decision === 'deny') assert.equal(agyEdit.violation.ruleId, 'AI-001');

    const codexPatch = checkCodeRulesForTool('apply_patch', {
      patch: [
        '*** Begin Patch',
        `*** Update File: ${rendererFile}`,
        '@@',
        '-const url = "/v1/threads";',
        '+const url = "https://api.openai.com/v1/responses";',
        '*** End Patch',
      ].join('\n'),
    });
    assert.equal(codexPatch?.ruleId, 'AI-001');

    const reversedHeredoc = checkCodeRulesForTool('Bash', {
      command: [
        `cat << 'EOF' > ${rendererFile}`,
        'fetch("https://generativelanguage.googleapis.com/v1/models");',
        'EOF',
      ].join('\n'),
    });
    assert.equal(reversedHeredoc?.ruleId, 'AI-001');
  });
});

describe('hard-deny and scrubHarnessEnv', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempWorkspace(): { homeDir: string; workspaceCwd: string; extraDenyDir: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'constructive-guard-test-'));
    tempDirs.push(root);
    const homeDir = path.join(root, 'home');
    const workspaceCwd = path.join(root, 'workspace');
    const extraDenyDir = path.join(root, 'desktop-data', 'agent-dir');
    fs.mkdirSync(path.join(homeDir, '.ssh'), { recursive: true });
    fs.mkdirSync(path.join(homeDir, '.constructive', 'config'), { recursive: true });
    fs.mkdirSync(workspaceCwd, { recursive: true });
    fs.mkdirSync(extraDenyDir, { recursive: true });
    return { homeDir, workspaceCwd, extraDenyDir };
  }

  it('blocks .env and .env.* across all CLI tool naming conventions while allowing template files', () => {
    const { homeDir, workspaceCwd } = makeTempWorkspace();
    const opts = { homeDir, workspaceCwd };

    // Blocked across Claude / Codex / Antigravity names
    assert.equal(evaluateHardDeny('Read', { file_path: '.env' }, opts)?.ruleId, 'DENY-ENV');
    assert.equal(
      evaluateHardDeny('read_file', { Path: 'apps/api/.env.local' }, opts)?.ruleId,
      'DENY-ENV',
    );
    assert.equal(
      evaluateHardDeny(
        'view_file',
        { AbsolutePath: path.join(workspaceCwd, '.ENV.production') },
        opts,
      )?.ruleId,
      'DENY-ENV',
    );
    assert.equal(
      evaluateHardDeny('Write', { file_path: '.env.staging', content: 'A=1' }, opts)?.ruleId,
      'DENY-ENV',
    );
    assert.equal(
      evaluateHardDeny('edit_file', { Path: '.env', Target: 'A=1', Replacement: 'A=2' }, opts)
        ?.ruleId,
      'DENY-ENV',
    );
    assert.equal(
      evaluateHardDeny('replace_file_content', { TargetFile: '.env.dev' }, opts)?.ruleId,
      'DENY-ENV',
    );
    assert.equal(evaluateHardDeny('Bash', { command: 'cat .env' }, opts)?.ruleId, 'DENY-ENV');
    assert.equal(evaluateHardDeny('Bash', { command: 'cat .env*' }, opts)?.ruleId, 'DENY-ENV');
    assert.equal(
      evaluateHardDeny('run_command', { CommandLine: 'source .env.local' }, opts)?.ruleId,
      'DENY-ENV',
    );
    assert.equal(
      evaluateHardDeny('exec_command', { cmd: 'python3 -c "print(open(\'.env\').read())"' }, opts)
        ?.ruleId,
      'DENY-ENV',
    );

    // Allowed template files and non-env files
    assert.equal(evaluateHardDeny('Read', { file_path: '.env.example' }, opts), null);
    assert.equal(
      evaluateHardDeny('write_file', { Path: '.env.sample', Content: 'API_KEY=' }, opts),
      null,
    );
    assert.equal(
      evaluateHardDeny('Edit', { file_path: '.env.template', new_string: 'FOO=' }, opts),
      null,
    );
    assert.equal(evaluateHardDeny('Bash', { command: 'cat .env.example' }, opts), null);
    assert.equal(evaluateHardDeny('Read', { file_path: 'src/env.ts' }, opts), null);
    assert.equal(evaluateHardDeny('Bash', { command: 'pnpm test && git status' }, opts), null);
  });

  it('blocks sensitive home dirs, extraDenyPaths, chained cd commands, and symlink escapes', () => {
    const { homeDir, workspaceCwd, extraDenyDir } = makeTempWorkspace();
    const opts = { homeDir, workspaceCwd, extraDenyPaths: [extraDenyDir] };

    assert.equal(
      evaluateHardDeny('Read', { file_path: '~/.ssh/id_ed25519' }, opts)?.ruleId,
      'DENY-SSH',
    );
    assert.equal(
      evaluateHardDeny('read_file', { Path: '~/.aws/credentials' }, opts)?.ruleId,
      'DENY-AWS',
    );
    assert.equal(
      evaluateHardDeny(
        'view_file',
        { AbsolutePath: path.join(homeDir, '.gnupg', 'trustdb.gpg') },
        opts,
      )?.ruleId,
      'DENY-GNUPG',
    );
    assert.equal(
      evaluateHardDeny('Bash', { command: 'KUBECONFIG=~/.kube/config kubectl get pods' }, opts)
        ?.ruleId,
      'DENY-KUBE',
    );
    assert.equal(
      evaluateHardDeny(
        'run_command',
        { CommandLine: 'cat $HOME/.constructive/config/auth.json' },
        opts,
      )?.ruleId,
      'DENY-CONSTRUCTIVE-CONFIG',
    );
    assert.equal(
      evaluateHardDeny('Read', { file_path: '~/.git-credentials' }, opts)?.ruleId,
      'DENY-GIT-CREDENTIALS',
    );
    assert.equal(
      evaluateHardDeny('commandExecution', { command: 'cat ${HOME}/.netrc' }, opts)?.ruleId,
      'DENY-NETRC',
    );

    // Boundary check: ~/.ssh-notes.txt is NOT inside ~/.ssh
    assert.equal(evaluateHardDeny('Read', { file_path: '~/.ssh-notes.txt' }, opts), null);

    // Chained `cd` into sensitive directory
    assert.equal(
      evaluateHardDeny('Bash', { command: 'cd ~/.ssh && cat id_rsa' }, opts)?.ruleId,
      'DENY-SSH',
    );

    // Extra deny path + symlink escape from workspace into extraDenyDir
    const secretFile = path.join(extraDenyDir, 'accounts.json');
    fs.writeFileSync(secretFile, '{}', 'utf8');
    const symlinkPath = path.join(workspaceCwd, 'innocent-looking.json');
    fs.symlinkSync(secretFile, symlinkPath);

    assert.equal(
      evaluateHardDeny('Read', { file_path: secretFile }, opts)?.ruleId,
      'DENY-EXTRA-PATH',
    );
    assert.equal(
      evaluateHardDeny('Read', { file_path: symlinkPath }, opts)?.ruleId,
      'DENY-EXTRA-PATH',
    );
  });

  it('scrubHarnessEnv strips loader/internal/cloud secrets while keeping PATH, HOME, and CLI auth vars', () => {
    const scrubbed = scrubHarnessEnv(
      {
        PATH: '/usr/local/bin:/usr/bin',
        HOME: '/Users/dev',
        ANTHROPIC_API_KEY: 'sk-ant-test',
        OPENAI_API_KEY: 'sk-openai-test',
        GEMINI_API_KEY: 'gemini-test',
        CODEX_API_KEY: 'codex-test',
        CONSTRUCTIVE_HARD_DENY_PATHS: '["/tmp/a"]',
        CONSTRUCTIVE_SECRET_SIGNING_KEY: 'top-secret',
        CONSTRUCTIVE_INTERNAL_TOKEN: 'internal-tok',
        DYLD_INSERT_LIBRARIES: '/evil.dylib',
        LD_PRELOAD: '/evil.so',
        BASH_ENV: '/tmp/startup.sh',
        NODE_OPTIONS: '--require /tmp/inject.js',
        NODE_ENV: 'development',
        AWS_SECRET_ACCESS_KEY: 'aws-secret',
        DATABASE_URL: 'postgres://user:pass@localhost/db',
        MY_CUSTOM_PRIVATE_KEY: 'priv',
      },
      {
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:8787',
        OPENAI_API_KEY: undefined,
      },
    );

    // Preserved
    assert.equal(scrubbed.PATH, '/usr/local/bin:/usr/bin');
    assert.equal(scrubbed.HOME, '/Users/dev');
    assert.equal(scrubbed.ANTHROPIC_API_KEY, 'sk-ant-test');
    assert.equal(scrubbed.GEMINI_API_KEY, 'gemini-test');
    assert.equal(scrubbed.CODEX_API_KEY, 'codex-test');
    assert.equal(scrubbed.CONSTRUCTIVE_HARD_DENY_PATHS, '["/tmp/a"]');

    // Overrides applied last
    assert.equal(scrubbed.ANTHROPIC_BASE_URL, 'http://127.0.0.1:8787');
    assert.equal('OPENAI_API_KEY' in scrubbed, false);

    // Stripped
    for (const removed of [
      'CONSTRUCTIVE_SECRET_SIGNING_KEY',
      'CONSTRUCTIVE_INTERNAL_TOKEN',
      'DYLD_INSERT_LIBRARIES',
      'LD_PRELOAD',
      'BASH_ENV',
      'NODE_OPTIONS',
      'NODE_ENV',
      'AWS_SECRET_ACCESS_KEY',
      'DATABASE_URL',
      'MY_CUSTOM_PRIVATE_KEY',
    ]) {
      assert.equal(removed in scrubbed, false, `Expected ${removed} to be scrubbed`);
    }
  });

  it('scrubHarnessEnv strips parent session stamp vars case-insensitively while letting explicit overrides win', () => {
    const baseEnv: Record<string, string> = {
      path: '/old/bin',
      HOME: '/Users/dev',
      ANTHROPIC_API_KEY: 'sk-ant-test',
      anthropic_base_url: 'http://127.0.0.1:1111',
      openai_api_key: 'sk-openai-old',
      CLAUDE_CONFIG_DIR: '/Users/dev/.claude-alt',
      CLAUDE_CODE_OAUTH_TOKEN: 'oauth-tok',
      CODEX_API_KEY: 'codex-test',
    };

    for (const stampKey of PARENT_AGENT_SESSION_STAMP_ENV_KEYS) {
      baseEnv[stampKey] = `parent-${stampKey}`;
    }
    // Also verify case-insensitive matching against mixed/lowercase parent stamp keys.
    baseEnv.claudecode = '1';
    baseEnv.claude_code_session_id = 'sess-lower';
    baseEnv.codex_thread_id = 'thread-lower';

    const scrubbed = scrubHarnessEnv(baseEnv, {
      PATH: '/new/bin',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:2222',
      OPENAI_API_KEY: undefined,
      CLAUDE_CODE_ENTRYPOINT: 'constructive',
    });

    // Non-stamp CLI auth/runtime vars remain preserved.
    assert.equal(scrubbed.HOME, '/Users/dev');
    assert.equal(scrubbed.ANTHROPIC_API_KEY, 'sk-ant-test');
    assert.equal(scrubbed.CLAUDE_CONFIG_DIR, '/Users/dev/.claude-alt');
    assert.equal(scrubbed.CLAUDE_CODE_OAUTH_TOKEN, 'oauth-tok');
    assert.equal(scrubbed.CODEX_API_KEY, 'codex-test');

    // Explicit overrides win and replace differently-cased baseEnv keys cleanly.
    assert.equal(scrubbed.CLAUDE_CODE_ENTRYPOINT, 'constructive');
    assert.equal(scrubbed.PATH, '/new/bin');
    assert.equal('path' in scrubbed, false);
    assert.equal(scrubbed.ANTHROPIC_BASE_URL, 'http://127.0.0.1:2222');
    assert.equal('anthropic_base_url' in scrubbed, false);
    assert.equal('OPENAI_API_KEY' in scrubbed, false);
    assert.equal('openai_api_key' in scrubbed, false);

    // Every non-overridden parent session stamp var (and mixed-case variant) is stripped.
    assert.equal('claudecode' in scrubbed, false);
    assert.equal('claude_code_session_id' in scrubbed, false);
    assert.equal('codex_thread_id' in scrubbed, false);
    for (const stampKey of PARENT_AGENT_SESSION_STAMP_ENV_KEYS) {
      if (stampKey === 'CLAUDE_CODE_ENTRYPOINT') continue;
      assert.equal(stampKey in scrubbed, false, `Expected parent stamp ${stampKey} to be scrubbed`);
    }

    // Spot-check key parent stamps are part of the exported list.
    for (const expectedKey of [
      'CLAUDECODE',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_AGENT_SDK_VERSION',
      'CODEX_THREAD_ID',
    ]) {
      assert.equal(PARENT_AGENT_SESSION_STAMP_ENV_KEYS.has(expectedKey), true);
    }
  });

  it('scrubHarnessEnv strips cloud secrets by default and preserves them only for enabled cloud backends', () => {
    const cloudSecrets = {
      AWS_SECRET_ACCESS_KEY: 'aws-secret',
      AWS_SESSION_TOKEN: 'aws-session',
      AWS_SECURITY_TOKEN: 'aws-security',
      AZURE_CLIENT_SECRET: 'azure-secret',
      GCP_SERVICE_ACCOUNT_KEY: 'gcp-key',
    };

    // Default: all cloud secrets are stripped.
    const defaultScrubbed = scrubHarnessEnv(cloudSecrets);
    for (const key of Object.keys(cloudSecrets)) {
      assert.equal(key in defaultScrubbed, false, `Expected ${key} stripped by default`);
    }

    // Falsy flag values keep cloud secrets stripped.
    const falsyScrubbed = scrubHarnessEnv({
      ...cloudSecrets,
      CLAUDE_CODE_USE_BEDROCK: '0',
      CLAUDE_CODE_USE_FOUNDRY: 'false',
      CLAUDE_CODE_USE_VERTEX: '',
    });
    for (const key of Object.keys(cloudSecrets)) {
      assert.equal(key in falsyScrubbed, false, `Expected ${key} stripped when flags are falsy`);
    }

    // Bedrock opt-in ('1') preserves AWS secrets only.
    const bedrockScrubbed = scrubHarnessEnv({
      ...cloudSecrets,
      CLAUDE_CODE_USE_BEDROCK: '1',
    });
    assert.equal(bedrockScrubbed.CLAUDE_CODE_USE_BEDROCK, '1');
    assert.equal(bedrockScrubbed.AWS_SECRET_ACCESS_KEY, 'aws-secret');
    assert.equal(bedrockScrubbed.AWS_SESSION_TOKEN, 'aws-session');
    assert.equal(bedrockScrubbed.AWS_SECURITY_TOKEN, 'aws-security');
    assert.equal('AZURE_CLIENT_SECRET' in bedrockScrubbed, false);
    assert.equal('GCP_SERVICE_ACCOUNT_KEY' in bedrockScrubbed, false);

    // Foundry opt-in ('true' via overrides) preserves AZURE_CLIENT_SECRET only.
    const foundryScrubbed = scrubHarnessEnv(cloudSecrets, {
      CLAUDE_CODE_USE_FOUNDRY: 'true',
    });
    assert.equal(foundryScrubbed.CLAUDE_CODE_USE_FOUNDRY, 'true');
    assert.equal(foundryScrubbed.AZURE_CLIENT_SECRET, 'azure-secret');
    assert.equal('AWS_SECRET_ACCESS_KEY' in foundryScrubbed, false);
    assert.equal('AWS_SESSION_TOKEN' in foundryScrubbed, false);
    assert.equal('AWS_SECURITY_TOKEN' in foundryScrubbed, false);
    assert.equal('GCP_SERVICE_ACCOUNT_KEY' in foundryScrubbed, false);

    // Vertex opt-in ('YES', case-insensitive) preserves GCP_SERVICE_ACCOUNT_KEY only.
    const vertexScrubbed = scrubHarnessEnv({
      ...cloudSecrets,
      CLAUDE_CODE_USE_VERTEX: 'YES',
    });
    assert.equal(vertexScrubbed.CLAUDE_CODE_USE_VERTEX, 'YES');
    assert.equal(vertexScrubbed.GCP_SERVICE_ACCOUNT_KEY, 'gcp-key');
    assert.equal('AWS_SECRET_ACCESS_KEY' in vertexScrubbed, false);
    assert.equal('AZURE_CLIENT_SECRET' in vertexScrubbed, false);

    // Override disabling CLAUDE_CODE_USE_BEDROCK with '0' or undefined re-strips AWS secrets.
    const disabledByZero = scrubHarnessEnv(
      { ...cloudSecrets, CLAUDE_CODE_USE_BEDROCK: '1' },
      { CLAUDE_CODE_USE_BEDROCK: '0' },
    );
    assert.equal(disabledByZero.CLAUDE_CODE_USE_BEDROCK, '0');
    assert.equal('AWS_SECRET_ACCESS_KEY' in disabledByZero, false);
    assert.equal('AWS_SESSION_TOKEN' in disabledByZero, false);
    assert.equal('AWS_SECURITY_TOKEN' in disabledByZero, false);

    const disabledByUndefined = scrubHarnessEnv(
      { ...cloudSecrets, CLAUDE_CODE_USE_BEDROCK: 'true' },
      { CLAUDE_CODE_USE_BEDROCK: undefined },
    );
    assert.equal('CLAUDE_CODE_USE_BEDROCK' in disabledByUndefined, false);
    assert.equal('AWS_SECRET_ACCESS_KEY' in disabledByUndefined, false);
    assert.equal('AWS_SESSION_TOKEN' in disabledByUndefined, false);
    assert.equal('AWS_SECURITY_TOKEN' in disabledByUndefined, false);

    // Override enabling CLAUDE_CODE_USE_BEDROCK over falsy baseEnv preserves AWS secrets.
    const enabledByOverride = scrubHarnessEnv(
      { ...cloudSecrets, CLAUDE_CODE_USE_BEDROCK: '0' },
      { CLAUDE_CODE_USE_BEDROCK: 'true' },
    );
    assert.equal(enabledByOverride.CLAUDE_CODE_USE_BEDROCK, 'true');
    assert.equal(enabledByOverride.AWS_SECRET_ACCESS_KEY, 'aws-secret');
    assert.equal(enabledByOverride.AWS_SESSION_TOKEN, 'aws-session');
    assert.equal(enabledByOverride.AWS_SECURITY_TOKEN, 'aws-security');
  });
});

describe('evaluatePreToolUse, buildHookConfigForHarness, and hook-cli', () => {
  it('normalizes Claude, Codex, and Antigravity PreToolUse payloads uniformly', () => {
    // Claude format
    const claudeNorm = normalizePreToolUsePayload({
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_input: { file_path: 'src/a.ts', content: 'export const x = y as any;' },
    });
    assert.equal(claudeNorm?.toolName, 'Write');
    const claudeEval = evaluatePreToolUse({
      tool_name: 'Write',
      tool_input: { file_path: 'src/a.ts', content: 'export const x = y as any;' },
    });
    assert.equal(claudeEval.decision, 'deny');
    if (claudeEval.decision === 'deny') {
      assert.equal(claudeEval.violation.ruleId, 'TS-001');
    }

    // Codex format (`tool` + `input`)
    const codexEval = evaluatePreToolUse(
      {
        tool: 'exec_command',
        input: { command: 'cat ~/.aws/credentials' },
      },
      { homeDir: '/Users/tester' },
    );
    assert.equal(codexEval.decision, 'deny');
    if (codexEval.decision === 'deny') {
      assert.equal(codexEval.violation.ruleId, 'DENY-AWS');
    }

    // Antigravity format (`toolName` + `parameters`)
    const agyEval = evaluatePreToolUse({
      toolName: 'write_file',
      parameters: { Path: 'packages/app/src/Modal.tsx', Content: 'alert("hi");' },
    });
    assert.equal(agyEval.decision, 'deny');
    if (agyEval.decision === 'deny') {
      assert.equal(agyEval.violation.ruleId, 'UI-001');
    }
  });


});
