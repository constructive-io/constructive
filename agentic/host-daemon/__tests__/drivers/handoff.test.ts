import assert from 'node:assert/strict';

import {
  buildTranscriptHandoff,
  clampHeadTail,
  computeHandoffBudget,
  MAX_HANDOFF_CHARS,
  MIN_HANDOFF_CHARS,
} from '../../src/drivers/handoff.js';
import { RunLogProjector } from '../../src/drivers/run-log-projector.js';

describe('handoff', () => {
  it('computes default and clamped character budgets', () => {
    assert.equal(computeHandoffBudget(), 96_000);
    assert.equal(computeHandoffBudget({ contextWindow: 128_000 }), 96_000);
    assert.equal(computeHandoffBudget({ contextWindow: 500 }), MIN_HANDOFF_CHARS);
    assert.equal(computeHandoffBudget({ contextWindow: 1_000_000 }), MAX_HANDOFF_CHARS);
    assert.equal(computeHandoffBudget({ maxChars: 2_500 }), 2_500);
  });

  it('returns an empty handoff when no conversational turns exist', () => {
    const projector = new RunLogProjector({ sessionId: 'empty-1' });
    projector.recordSessionHeader('/work/app');
    const handoff = buildTranscriptHandoff(projector.getEntries());
    assert.equal(handoff.fromHarness, 'pi');
    assert.equal(handoff.summaryText, '');
    assert.deepEqual(handoff.messages, []);
    assert.equal(handoff.chars, 0);
    assert.equal(handoff.truncated, false);
  });

  it('summarizes tool calls, clips/omits huge tool outputs, merges same-role turns, and drops thinking', () => {
    const projector = new RunLogProjector({ sessionId: 'sess-tools' });
    projector.recordSessionHeader('/work/app');
    projector.recordHarnessSession({
      harness: 'claude',
      nativeSessionId: 'cl-1',
      updatedAt: 1_700_000_000_000,
    });
    projector.recordUserPrompt(
      'Inspect logs and fix bug',
      [{ data: 'BASE64_SHOULD_NOT_LEAK', mimeType: 'image/png' }],
      1_700_000_001_000,
    );
    projector.recordAssistantTurn({
      thinking: 'PRIVATE_THINKING_SHOULD_NOT_LEAK',
      text: 'Checking the build output first.',
      toolCalls: [{ id: 'tc-1', name: 'bash', arguments: { command: 'pnpm build' } }],
      stopReason: 'toolUse',
      timestamp: 1_700_000_002_000,
    });
    projector.recordToolResult({
      toolCallId: 'tc-1',
      toolName: 'bash',
      output: 'L'.repeat(12_000),
      isError: true,
      timestamp: 1_700_000_003_000,
    });
    projector.recordAssistantTurn({
      text: 'Found the TypeScript error in index.ts.',
      stopReason: 'stop',
      timestamp: 1_700_000_004_000,
    });

    const handoff = buildTranscriptHandoff(projector.getEntries());
    assert.equal(handoff.fromHarness, 'claude');
    assert.equal(handoff.truncated, false);
    assert.equal(handoff.chars, handoff.summaryText.length);
    assert.ok(handoff.summaryText.startsWith('<constructive_handoff from="claude">'));
    assert.ok(handoff.summaryText.endsWith('</constructive_handoff>'));

    // Strictly alternating user/assistant after merging assistant + toolResult + assistant.
    assert.equal(handoff.messages.length, 2);
    assert.equal(handoff.messages[0].role, 'user');
    assert.equal(handoff.messages[1].role, 'assistant');

    // No raw base64 or thinking leakage.
    assert.ok(!handoff.summaryText.includes('BASE64_SHOULD_NOT_LEAK'));
    assert.ok(!handoff.summaryText.includes('PRIVATE_THINKING_SHOULD_NOT_LEAK'));
    assert.ok(handoff.messages[0].text.includes('[image attachment]'));

    // Concise tool call + omitted huge tool result.
    assert.ok(handoff.messages[1].text.includes('[Tool call: bash]'));
    assert.ok(handoff.messages[1].text.includes('pnpm build'));
    assert.ok(
      handoff.messages[1].text.includes('[Tool result: bash (error): 12000 chars omitted]'),
    );
    assert.ok(handoff.messages[1].text.includes('Found the TypeScript error in index.ts.'));
  });

  it('uses compaction and branch_summary first, clamped to 50% of budget without splitting surrogates', () => {
    const emojiBlock = '🚀'.repeat(400);
    const entries = [
      { type: 'session', version: 3, id: 's1', timestamp: '2026-12-01T00:00:00.000Z', cwd: '/app' },
      {
        type: 'message',
        id: 'u-old',
        parentId: null,
        timestamp: '2026-12-01T00:00:01.000Z',
        message: { role: 'user', content: 'OLD_TURN_BEFORE_COMPACTION', timestamp: 1 },
      },
      {
        type: 'message',
        id: 'a-kept',
        parentId: 'u-old',
        timestamp: '2026-12-01T00:00:02.000Z',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'KEPT_ASSISTANT_MSG' }],
          timestamp: 2,
        },
      },
      {
        type: 'compaction',
        id: 'cmp-1',
        parentId: 'a-kept',
        timestamp: '2026-12-01T00:00:03.000Z',
        summary: `Compaction summary: ${emojiBlock}`,
        firstKeptEntryId: 'a-kept',
      },
      {
        type: 'branch_summary',
        id: 'br-1',
        parentId: 'cmp-1',
        timestamp: '2026-12-01T00:00:04.000Z',
        summary: 'Branch note: switched to Postgres adapter.',
      },
      {
        type: 'message',
        id: 'u-new',
        parentId: 'br-1',
        timestamp: '2026-12-01T00:00:05.000Z',
        message: { role: 'user', content: 'Continue implementing migrations.', timestamp: 5 },
      },
    ];

    const handoff = buildTranscriptHandoff(entries, { fromHarness: 'pi', maxChars: 900 });
    assert.equal(handoff.truncated, true);
    assert.ok(handoff.chars <= 900, `Expected chars (${handoff.chars}) <= 900`);
    // Old turn before compaction's firstKeptEntryId must be excluded.
    assert.ok(!handoff.summaryText.includes('OLD_TURN_BEFORE_COMPACTION'));
    // Compaction summary and newest user prompt must be preserved.
    assert.ok(handoff.summaryText.includes('Earlier Context Summary'));
    assert.ok(handoff.summaryText.includes('Continue implementing migrations.'));
    // Ensure zero lone UTF-16 surrogates anywhere in output.
    assert.equal(handoff.summaryText.isWellFormed(), true);
    for (const msg of handoff.messages) {
      assert.equal(msg.text.isWellFormed(), true);
    }

    // Direct surrogate-pair check on clampHeadTail.
    const clampedEmoji = clampHeadTail('🔥'.repeat(50), 35);
    assert.equal(clampedEmoji.truncated, true);
    assert.equal(clampedEmoji.text.isWellFormed(), true);
  });

  it('drops older turns strictly on clean user-turn boundaries under tight budgets', () => {
    const projector = new RunLogProjector({ sessionId: 'sess-bounds' });
    projector.recordSessionHeader('/work/app');
    for (let i = 1; i <= 5; i += 1) {
      projector.recordUserPrompt(
        `TURN_${i}_USER ${'u'.repeat(120)}`,
        undefined,
        1_700_000_000_000 + i * 2000,
      );
      projector.recordAssistantTurn({
        text: `TURN_${i}_ASSISTANT ${'a'.repeat(120)}`,
        timestamp: 1_700_000_000_000 + i * 2000 + 1000,
      });
    }

    const handoff = buildTranscriptHandoff(projector.getEntries(), { maxChars: 900 });
    assert.equal(handoff.truncated, true);
    assert.ok(handoff.chars <= 900);
    // Newest turn must be retained completely; oldest turn must be dropped.
    assert.ok(handoff.summaryText.includes('TURN_5_USER'));
    assert.ok(handoff.summaryText.includes('TURN_5_ASSISTANT'));
    assert.ok(!handoff.summaryText.includes('TURN_1_USER'));
    assert.ok(!handoff.summaryText.includes('TURN_1_ASSISTANT'));

    // Every kept turn must start with user and alternate cleanly without orphan assistant messages.
    assert.equal(handoff.messages[0].role, 'user');
    for (let i = 1; i < handoff.messages.length; i += 1) {
      assert.notEqual(handoff.messages[i].role, handoff.messages[i - 1].role);
    }
  });
});
