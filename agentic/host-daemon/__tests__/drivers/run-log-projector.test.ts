import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { fitRunLogEntry, reassembleRunLog, RUN_LOG_ENTRY_BYTES } from '@agentic-kit/run-log';

import {
  STEER_ENTRY_TYPE,
} from '../../src/contracts.js';
import { STOP_ENTRY_TYPE } from '../../src/contracts.js';
import { HARNESS_SESSION_ENTRY_TYPE } from '../../src/contracts.js';
import {
  APPROVAL_REQUEST_ENTRY_TYPE,
  APPROVAL_RESOLUTION_ENTRY_TYPE,
  createTurnProjectorCallbacks,
  normalizeToolOutput,
  type ProjectedSessionEntry,
  RunLogProjector,
} from '../../src/drivers/run-log-projector.js';

function makeCounterIds(): () => string {
  let seq = 0;
  return () => `entry-${++seq}`;
}

describe('RunLogProjector', () => {
  it('maintains Pi v3 header, parentId chain, and compatibility with Constructive core readers', async () => {
    const sinkEntries: ProjectedSessionEntry[] = [];
    const projector = new RunLogProjector({
      sessionId: 'sess-proj-1',
      idGenerator: makeCounterIds(),
      onEntry: async (entry) => {
        await Promise.resolve();
        sinkEntries.push(entry);
      },
    });

    const header = projector.recordSessionHeader('/work/app', { timestamp: 1_700_000_000_000 });
    assert.equal(header.type, 'session');
    assert.equal(header.version, 3);
    assert.equal(header.id, 'sess-proj-1');
    assert.equal(header.cwd, '/work/app');

    // First entry after header must have parentId: null.
    const harnessEntry = projector.recordHarnessSession(
      {
        harness: 'codex',
        nativeSessionId: 'thr_123',
        hostMachineId: 'mac-1',
        provider: 'harness:codex',
        model: 'gpt-5.3-codex',
        updatedAt: 1_700_000_000_500,
      },
      1_700_000_000_500,
    );
    assert.equal(harnessEntry.parentId, null);
    assert.equal(harnessEntry.customType, HARNESS_SESSION_ENTRY_TYPE);

    const userEntry = projector.recordUserPrompt(
      'Run the test suite',
      [{ data: 'AAAA', mimeType: 'image/png' }],
      1_700_000_001_000,
    );
    assert.equal(userEntry.parentId, harnessEntry.id);
    assert.equal(userEntry.message.content.length, 2);

    const assistStep1 = projector.recordAssistantTurn({
      thinking: 'Need to run tests first.',
      text: 'Running pnpm test now.',
      toolCalls: [{ id: 'tc-1', name: 'bash', arguments: { command: 'pnpm test' } }],
      provider: 'harness:codex',
      model: 'gpt-5.3-codex',
      usage: { inputTokens: 100, outputTokens: 25, cacheReadTokens: 40, costUsd: 0.002 },
      startedAt: 1_700_000_001_500,
      timestamp: 1_700_000_002_000,
    });
    assert.equal(assistStep1.parentId, userEntry.id);
    assert.equal(assistStep1.message.stopReason, 'toolUse');
    assert.equal(assistStep1.message.usage?.totalTokens, 165);

    const reqEntry = projector.recordApprovalRequest({
      toolCallId: 'tc-1',
      toolName: 'bash',
      reason: 'Run pnpm test',
      prompt: 'bash: Run pnpm test',
      timestamp: 1_700_000_002_500,
    });
    assert.equal(reqEntry.parentId, assistStep1.id);
    assert.equal(reqEntry.message.role, 'custom');
    assert.equal(reqEntry.message.customType, APPROVAL_REQUEST_ENTRY_TYPE);
    assert.equal(reqEntry.message.display, true);

    const resEntry = projector.recordApprovalResolution({
      toolCallId: 'tc-1',
      outcome: 'approved',
      actorId: 'user-42',
      timestamp: 1_700_000_003_000,
    });
    assert.equal(resEntry.parentId, reqEntry.id);
    assert.equal(resEntry.message.customType, APPROVAL_RESOLUTION_ENTRY_TYPE);

    const toolResEntry = projector.recordToolResult({
      toolCallId: 'tc-1',
      toolName: 'bash',
      output: 'All 12 tests passed.',
      details: { exitCode: 0 },
      isError: false,
      timestamp: 1_700_000_004_000,
    });
    assert.equal(toolResEntry.parentId, resEntry.id);

    const { userEntry: steerUser, steerEntry } = projector.recordSteer(
      'Also check lint',
      1_700_000_004_500,
    );
    assert.equal(steerUser.parentId, toolResEntry.id);
    assert.equal(steerEntry.parentId, steerUser.id);
    assert.equal(steerEntry.customType, STEER_ENTRY_TYPE);

    const assistStep2 = projector.recordAssistantTurn({
      text: 'Tests passed and lint is clean.',
      stopReason: 'stop',
      timestamp: 1_700_000_005_000,
    });
    assert.equal(assistStep2.parentId, steerEntry.id);

    const stopEntry = projector.recordStop(1_700_000_005_500);
    assert.equal(stopEntry.parentId, assistStep2.id);
    assert.equal(stopEntry.customType, STOP_ENTRY_TYPE);

    await projector.flush();
    const entries = projector.getEntries();
    assert.equal(sinkEntries.length, entries.length);
  });

  it('persists to JSONL, reloads parentId chain and HarnessSessionEntryData, and ignores truncated tail', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'constructive-projector-'));
    const filePath = path.join(tmpDir, 'nested', 'session.jsonl');
    try {
      const p1 = new RunLogProjector({ filePath, sessionId: 'sess-disk-1' });
      p1.recordSessionHeader('/work/repo', { timestamp: 1_700_000_000_000 });
      p1.recordHarnessSession({
        harness: 'antigravity',
        nativeSessionId: 'agy-conv-1',
        hostMachineId: 'host-a',
        updatedAt: 1_700_000_001_000,
      });
      p1.recordUserPrompt('Hello', undefined, 1_700_000_002_000);
      const lastBeforeCrash = p1.recordAssistantTurn({
        text: 'Hi there!',
        timestamp: 1_700_000_003_000,
      });

      // Simulate a partial corrupt trailing line left by a crash mid-write.
      await fsp.appendFile(filePath, '{"type":"message","id":"broken', 'utf-8');

      const p2 = new RunLogProjector({ filePath });
      const loaded = await p2.loadFromFile(filePath);
      assert.equal(p2.getSessionId(), 'sess-disk-1');
      assert.equal(p2.hasHeader(), true);
      assert.equal(loaded.lastEntryId, lastBeforeCrash.id);
      assert.equal(p2.getLastEntryId(), lastBeforeCrash.id);
      assert.deepEqual(p2.getLatestHarnessSession(), {
        harness: 'antigravity',
        nativeSessionId: 'agy-conv-1',
        hostMachineId: 'host-a',
        updatedAt: 1_700_000_001_000,
      });
      assert.deepEqual(p2.getExternalSessionRef(), {
        harness: 'antigravity',
        sessionId: 'agy-conv-1',
        hostMachineId: 'host-a',
        updatedAt: 1_700_000_001_000,
      });

      // Calling recordSessionHeader again on a resumed projector must not duplicate the header.
      const reusedHeader = p2.recordSessionHeader('/work/repo');
      assert.equal(reusedHeader.id, 'sess-disk-1');
      assert.equal(p2.getEntries().filter((e) => e.type === 'session').length, 1);

      // Next entry chains cleanly off the last valid entry before the crash.
      const nextEntry = p2.recordUserPrompt('Follow-up', undefined, 1_700_000_004_000);
      assert.equal(nextEntry.parentId, lastBeforeCrash.id);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('produces entries compatible with 64 KiB fitRunLogEntry chunking and reassembly', () => {
    const projector = new RunLogProjector({ sessionId: 'sess-chunk' });
    projector.recordSessionHeader('/work/app');
    const hugeOutput = 'X'.repeat(90_000);
    const entry = projector.recordToolResult({
      toolCallId: 'tc-huge',
      toolName: 'read',
      output: hugeOutput,
      timestamp: 1_700_000_010_000,
    });

    const parts = fitRunLogEntry(entry as Parameters<typeof fitRunLogEntry>[0]);
    assert.ok(parts.length > 2, 'Oversized entry should be chunked by fitRunLogEntry');
    for (const part of parts) {
      assert.ok(Buffer.byteLength(JSON.stringify(part), 'utf8') <= RUN_LOG_ENTRY_BYTES);
    }
    const records = parts.map((part, idx) => ({
      runId: 'run-1',
      seq: idx + 1,
      recordedAt: entry.timestamp,
      transcriptFormat: 'pi',
      transcriptVersion: 3,
      entry: part,
    }));
    const reassembled = reassembleRunLog(records);
    assert.equal(reassembled.length, 1);
    assert.deepEqual(reassembled[0].entry, entry);
  });

  it('createTurnProjectorCallbacks projects multi-step streaming turns without duplicating text', async () => {
    let clock = 1_700_000_100_000;
    const projector = new RunLogProjector({
      sessionId: 'sess-cb',
      idGenerator: makeCounterIds(),
      now: () => (clock += 100),
    });
    projector.recordSessionHeader('/work/app');
    projector.recordUserPrompt('Inspect README.md');

    const forwardedText: string[] = [];
    const wrapped = createTurnProjectorCallbacks(projector, {
      provider: 'harness:claude',
      model: 'claude-sonnet-4-6',
      hostMachineId: 'host-1',
      actorId: 'actor-1',
      now: () => (clock += 100),
      downstream: {
        onThinkingDelta() {},
        onTextDelta(delta) {
          forwardedText.push(delta);
        },
        onToolStart() {},
        onToolEnd() {},
        async requestApproval() {
          return { approved: true, scope: 'once' };
        },
      },
    });

    wrapped.onSessionRef?.({ harness: 'claude', sessionId: 'cl-sess-9' });
    // Duplicate identical ref should not emit a second entry.
    wrapped.onSessionRef?.({ harness: 'claude', sessionId: 'cl-sess-9' });

    wrapped.onThinkingDelta('Checking ');
    wrapped.onThinkingDelta('README.');
    wrapped.onTextDelta('Let me read ');
    wrapped.onTextDelta('README.md.');
    wrapped.onToolStart({ id: 'tc-read', name: 'read', input: { path: 'README.md' } });

    const decision = await wrapped.requestApproval({
      requestId: 'req-1',
      toolCallId: 'tc-read',
      toolName: 'read',
      title: 'Read README.md',
    });
    assert.equal(decision.approved, true);

    wrapped.onToolEnd({
      id: 'tc-read',
      name: 'read',
      output: '# Constructive',
      diff: '@@ -0,0 +1 @@\n+# Constructive',
    });

    wrapped.onTextDelta('Done reading.');
    wrapped.onUsage?.({ inputTokens: 200, outputTokens: 50, costUsd: 0.004 });

    const finalEntry = wrapped.finalize({
      // Note: many drivers put the cumulative turn text in finalText.
      finalText: 'Let me read README.md.Done reading.',
      stopReason: 'stop',
      usage: { inputTokens: 200, outputTokens: 50, costUsd: 0.004 },
    });
    assert.ok(finalEntry);
    assert.deepEqual(finalEntry.message.content, [{ type: 'text', text: 'Done reading.' }]);
    assert.equal(forwardedText.join(''), 'Let me read README.md.Done reading.');

    const entries = projector.getEntries();
    const harnessEntries = entries.filter(
      (e) => e.type === 'custom' && e.customType === HARNESS_SESSION_ENTRY_TYPE,
    );
    assert.equal(harnessEntries.length, 1);

    const blocks = entries.flatMap((e) =>
      e.type === 'message' && e.message.role === 'assistant' ? e.message.content : [],
    );
    assert.deepEqual(
      blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])),
      ['Let me read README.md.', 'Done reading.'],
    );
    assert.deepEqual(
      blocks.flatMap((b) => (b.type === 'thinking' ? [b.thinking] : [])),
      ['Checking README.'],
    );
  });

  it('createTurnProjectorCallbacks does not duplicate text when driver ends right after tool call', () => {
    const projector = new RunLogProjector({ sessionId: 'sess-nodup' });
    projector.recordSessionHeader('/work/app');
    const wrapped = createTurnProjectorCallbacks(projector);
    wrapped.onTextDelta('Running check.');
    wrapped.onToolStart({ id: 't1', name: 'bash', input: { command: 'true' } });
    wrapped.onToolEnd({ id: 't1', name: 'bash', output: 'ok' });
    const finalEntry = wrapped.finalize({ finalText: 'Running check.', stopReason: 'stop' });
    assert.equal(finalEntry, null);
  });

  it('recordCustomEntry emits parent-chained custom entries with optional data', () => {
    const projector = new RunLogProjector({
      sessionId: 'sess-custom',
      idGenerator: makeCounterIds(),
    });
    projector.recordSessionHeader('/work/app', { timestamp: 1_700_000_000_000 });

    const withData = projector.recordCustomEntry(
      'constructive.plan.snapshot',
      { planId: 'plan-1', status: 'approved' },
      1_700_000_001_000,
    );
    assert.deepEqual(withData, {
      type: 'custom',
      id: 'entry-1',
      parentId: null,
      timestamp: new Date(1_700_000_001_000).toISOString(),
      customType: 'constructive.plan.snapshot',
      data: { planId: 'plan-1', status: 'approved' },
    });
    assert.equal(projector.getLastEntryId(), 'entry-1');

    const withoutData = projector.recordCustomEntry(
      'constructive.marker',
      undefined,
      1_700_000_002_000,
    );
    assert.equal(withoutData.parentId, 'entry-1');
    assert.equal('data' in withoutData, false);
    assert.equal(projector.getLastEntryId(), 'entry-2');

    const nextUser = projector.recordUserPrompt('follow-up', undefined, 1_700_000_003_000);
    assert.equal(nextUser.parentId, 'entry-2');
  });

  it('normalizeToolOutput unwraps MCP result envelopes passed in details', () => {
    const fromStringOutput = normalizeToolOutput('NAME ENDPOINT', {
      content: [{ type: 'text', text: 'NAME ENDPOINT' }],
      structuredContent: {
        success: true,
        endpoints: [{ name: 'api', endpoint: 'http://127.0.0.1/graphql' }],
      },
    });
    assert.deepEqual(fromStringOutput, {
      content: [{ type: 'text', text: 'NAME ENDPOINT' }],
      details: {
        success: true,
        endpoints: [{ name: 'api', endpoint: 'http://127.0.0.1/graphql' }],
      },
    });

    // Non-MCP details remain intact.
    const plainDetails = normalizeToolOutput('done', { exitCode: 0 });
    assert.deepEqual(plainDetails, {
      content: [{ type: 'text', text: 'done' }],
      details: { exitCode: 0 },
    });
  });

  it('createTurnProjectorCallbacks refines pendingToolCalls name on onToolUpdate before flushing', () => {
    const projector = new RunLogProjector({
      sessionId: 'sess-refine',
      idGenerator: makeCounterIds(),
    });
    projector.recordSessionHeader('/work/app');

    const wrapped = createTurnProjectorCallbacks(projector);
    wrapped.onToolStart({ id: 'tc-late', name: 'other', input: { name: 'crm' } });
    // Generic update must not clobber or replace with another placeholder.
    wrapped.onToolUpdate?.({ id: 'tc-late', name: 'tool', partialResult: { status: 'pending' } });
    // Concrete refined name updates the buffered toolCall before flush.
    wrapped.onToolUpdate?.({
      id: 'tc-late',
      name: 'plan_app',
      partialResult: { status: 'in_progress' },
    });
    wrapped.onToolEnd({
      id: 'tc-late',
      name: 'plan_app',
      output: 'Approved',
      details: { approved: true },
    });

    const entries = projector.getEntries();
    const assistantEntry = entries.find(
      (e) => e.type === 'message' && e.message.role === 'assistant',
    );
    assert.ok(assistantEntry && assistantEntry.type === 'message');
    assert.equal(assistantEntry.message.role, 'assistant');
    const toolCallBlock = assistantEntry.message.content.find((b) => b.type === 'toolCall');
    assert.ok(toolCallBlock && toolCallBlock.type === 'toolCall');
    assert.equal(toolCallBlock.name, 'plan_app');
  });

  it('TurnProjectorCallbacks.refineToolName and flushPendingAssistant order refined toolCalls before MCP approval rows', () => {
    const projector = new RunLogProjector({
      sessionId: 'sess-refine-flush',
      idGenerator: makeCounterIds(),
    });
    projector.recordSessionHeader('/work/app');

    const wrapped = createTurnProjectorCallbacks(projector);
    // Calling flushPendingAssistant when nothing is buffered is a safe no-op.
    wrapped.flushPendingAssistant();
    assert.equal(projector.getEntries().length, 1);

    wrapped.onTextDelta('Preparing app plan.');
    wrapped.onToolStart({ id: 'tc-acp', name: 'other', input: { name: 'crm' } });

    // Generic/empty names must not clobber or refine.
    wrapped.refineToolName('tc-acp', '');
    wrapped.refineToolName('tc-acp', 'tool');
    wrapped.refineToolName('tc-acp', 'other');

    // Concrete name refines both pendingToolCalls and toolNamesById.
    wrapped.refineToolName('tc-acp', 'plan_app');
    wrapped.refineToolName('tc-acp', 'other');

    // Flushing before writing an MCP approval row places the assistant toolCall first.
    wrapped.flushPendingAssistant();
    projector.recordApprovalRequest({
      toolCallId: 'tc-acp',
      prompt: 'plan_app: Build crm: waiting for approval on your desktop',
    });

    // Subsequent onToolEnd without an explicit name uses the refined toolNamesById entry.
    wrapped.onToolEnd({
      id: 'tc-acp',
      output: 'Approved',
    });

    const entries = projector.getEntries().filter((e) => e.type === 'message');
    assert.equal(entries.length, 3);
    assert.equal(entries[0].message.role, 'assistant');
    assert.equal(entries[0].message.stopReason, 'toolUse');
    const tcBlock = entries[0].message.content.find((b) => b.type === 'toolCall');
    assert.ok(tcBlock && tcBlock.type === 'toolCall');
    assert.equal(tcBlock.name, 'plan_app');

    assert.equal(entries[1].message.role, 'custom');
    assert.equal(entries[1].message.customType, APPROVAL_REQUEST_ENTRY_TYPE);

    assert.equal(entries[2].message.role, 'toolResult');
    assert.equal(entries[2].message.toolName, 'plan_app');
  });

  it('writes what an approval asked for and how it ended', async () => {
    const answers = [
      { approved: true },
      { approved: false, reason: 'Not now' },
      { approved: false, reason: 'Turn stopped', stopped: true },
    ];
    const projector = new RunLogProjector({ idGenerator: makeCounterIds() });
    const wrapped = createTurnProjectorCallbacks(projector, {
      actorId: 'user-1',
      downstream: {
        onThinkingDelta() {},
        onTextDelta() {},
        onToolStart() {},
        onToolEnd() {},
        requestApproval: async () => answers.shift()!,
      },
    });

    const request = { requestId: 'req-1', toolName: 'bash', title: 'Run a command' };
    await wrapped.requestApproval({ ...request, toolCallId: 'tc-1', description: 'npm test' });
    await wrapped.requestApproval({ ...request, toolCallId: 'tc-2', desktopOnly: true });
    await wrapped.requestApproval(request);

    const rows = projector
      .getEntries()
      .flatMap((e) => (e.type === 'message' && e.message.role === 'custom' ? [e.message] : []));
    assert.deepEqual(
      rows.map((row) => row.details),
      [
        { toolCallId: 'tc-1', toolName: 'bash', reason: 'npm test' },
        { toolCallId: 'tc-1', outcome: 'approved', actorId: 'user-1' },
        { toolCallId: 'tc-2', toolName: 'bash', desktopOnly: true },
        { toolCallId: 'tc-2', outcome: 'rejected', reason: 'Not now', actorId: 'user-1' },
        { toolCallId: 'req-1', toolName: 'bash' },
        { toolCallId: 'req-1', outcome: 'stopped', reason: 'Turn stopped', actorId: 'user-1' },
      ],
    );
    assert.deepEqual(
      rows.map((row) => row.content),
      ['bash: Run a command — npm test', 'approved', 'bash: Run a command', 'rejected', 'bash: Run a command', 'stopped'],
    );
  });
});
