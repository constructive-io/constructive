// Canonical cross-harness transcript handoff builder.
//
// Walks a Pi v3 session entry log and emits BOTH:
//   1. `messages`: clean alternating `user` / `assistant` turns suitable for
//      Codex `thread/inject_items` or Claude `shouldQuery: false`.
//   2. `summaryText`: compact `<constructive_handoff from="...">...</constructive_handoff>`
//      block suitable for Antigravity `_meta.antigravity.systemPrompt.append` or
//      Claude `systemPrompt.append`.

import {
  HARNESS_SESSION_ENTRY_TYPE,
  harnessDisplayName,
  type HarnessId,
  isHarnessId,
} from '../contracts.js';
import type { DriverHandoffMessage, TranscriptHandoff } from './types.js';

export const DEFAULT_HANDOFF_CONTEXT_WINDOW = 128_000;
export const MIN_HANDOFF_CHARS = 1_024;
export const MAX_HANDOFF_CHARS = 200_000;

const MAX_TOOL_ARG_CHARS = 400;
const MAX_TOOL_OUTPUT_CHARS = 600;
const HUGE_TOOL_OUTPUT_CHARS = 8_000;
const TRUNCATION_MARKER = '\n...[truncated]...\n';

export type BuildTranscriptHandoffOptions = {
  /** Override the source harness label (defaults to latest `constructive.harness.session` or `'pi'`). */
  fromHarness?: HarnessId;
  /** Hard character budget override (takes precedence over `contextWindow`). */
  maxChars?: number;
  /** Target model context window in tokens (defaults to `128_000`, yielding `96_000` chars). */
  contextWindow?: number;
};

type RawEntry = {
  type?: unknown;
  id?: unknown;
  customType?: unknown;
  summary?: unknown;
  firstKeptEntryId?: unknown;
  data?: unknown;
  message?: {
    role?: unknown;
    content?: unknown;
    toolName?: unknown;
    isError?: unknown;
    details?: unknown;
  };
};

type TurnBucket = {
  startsWithUser: boolean;
  messages: DriverHandoffMessage[];
};

/** Compute the default character budget from `maxChars` or `contextWindow`. */
export function computeHandoffBudget(opts?: { maxChars?: number; contextWindow?: number }): number {
  if (opts?.maxChars !== undefined && Number.isFinite(opts.maxChars)) {
    return Math.max(1, Math.floor(opts.maxChars));
  }
  const windowTokens =
    opts?.contextWindow !== undefined &&
    Number.isFinite(opts.contextWindow) &&
    opts.contextWindow > 0
      ? opts.contextWindow
      : DEFAULT_HANDOFF_CONTEXT_WINDOW;
  return Math.min(MAX_HANDOFF_CHARS, Math.max(MIN_HANDOFF_CHARS, Math.floor(windowTokens * 0.75)));
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function safePrefix(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  let end = maxLen;
  if (end > 0 && isHighSurrogate(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}

function safeSuffix(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  let start = text.length - maxLen;
  if (start < text.length && isLowSurrogate(text.charCodeAt(start))) {
    start += 1;
  }
  return text.slice(start);
}

/** Clamp a string preserving 40% head + 60% tail without splitting UTF-16 surrogate pairs. */
export function clampHeadTail(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  if (maxChars <= TRUNCATION_MARKER.length + 2) {
    return { text: safePrefix(text, Math.max(0, maxChars)), truncated: true };
  }
  const available = maxChars - TRUNCATION_MARKER.length;
  const headLen = Math.floor(available * 0.4);
  const tailLen = available - headLen;
  return {
    text: `${safePrefix(text, headLen)}${TRUNCATION_MARKER}${safeSuffix(text, tailLen)}`,
    truncated: true,
  };
}

function detectSourceHarness(entries: readonly unknown[]): HarnessId {
  let detected: HarnessId = 'pi';
  for (const raw of entries) {
    const entry = raw as RawEntry | null;
    if (entry?.type === 'custom' && entry.customType === HARNESS_SESSION_ENTRY_TYPE) {
      const harness = (entry.data as { harness?: unknown } | null)?.harness;
      if (isHarnessId(harness)) {
        detected = harness;
      }
    }
  }
  return detected;
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function extractUserMessageText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  let imageCount = 0;
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const item = block as { type?: unknown; text?: unknown };
    if (item.type === 'text' && typeof item.text === 'string' && item.text.trim().length > 0) {
      parts.push(item.text.trim());
    } else if (item.type === 'image') {
      imageCount += 1;
    }
  }
  if (imageCount === 1) {
    parts.push('[image attachment]');
  } else if (imageCount > 1) {
    parts.push(`[${imageCount} image attachments]`);
  }
  return parts.join('\n').trim();
}

function formatToolCallBlock(name: string, args: unknown): string {
  const header = `[Tool call: ${name}]`;
  if (args === undefined || args === null) return header;
  if (typeof args === 'object' && !Array.isArray(args) && Object.keys(args).length === 0) {
    return header;
  }
  const raw = safeStringify(args).trim();
  if (!raw || raw === '{}') return header;
  const { text } = clampHeadTail(raw, MAX_TOOL_ARG_CHARS);
  return `${header}\n${text}`;
}

function extractAssistantMessageText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const item = block as {
      type?: unknown;
      text?: unknown;
      name?: unknown;
      arguments?: unknown;
    };
    if (item.type === 'text' && typeof item.text === 'string' && item.text.trim().length > 0) {
      parts.push(item.text.trim());
    } else if (item.type === 'toolCall' && typeof item.name === 'string') {
      parts.push(formatToolCallBlock(item.name, item.arguments));
    }
    // Thinking blocks are intentionally excluded from cross-harness handoffs.
  }
  return parts.join('\n\n').trim();
}

function extractToolResultText(
  toolName: string,
  content: unknown,
  details: unknown,
  isError: boolean,
): string {
  let rawText = '';
  if (typeof content === 'string') {
    rawText = content.trim();
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const item = block as { type?: unknown; text?: unknown };
      if (item.type === 'text' && typeof item.text === 'string' && item.text.length > 0) {
        parts.push(item.text);
      } else if (item.type === 'image') {
        parts.push('[image]');
      }
    }
    rawText = parts.join('\n').trim();
  }
  if (!rawText && details !== undefined && details !== null) {
    const detailStr = safeStringify(details).trim();
    if (detailStr && detailStr !== '{}') {
      rawText = detailStr;
    }
  }
  const label = isError ? `${toolName} (error)` : toolName;
  if (!rawText) {
    return `[Tool result: ${label}]`;
  }
  if (rawText.length > HUGE_TOOL_OUTPUT_CHARS) {
    return `[Tool result: ${label}: ${rawText.length} chars omitted]`;
  }
  const { text } = clampHeadTail(rawText, MAX_TOOL_OUTPUT_CHARS);
  return `[Tool result: ${label}]\n${text}`;
}

function mergeAdjacentMessages(messages: readonly DriverHandoffMessage[]): DriverHandoffMessage[] {
  const merged: DriverHandoffMessage[] = [];
  for (const msg of messages) {
    const trimmed = msg.text.trim();
    if (!trimmed) continue;
    const prev = merged.at(-1);
    if (prev && prev.role === msg.role) {
      prev.text = `${prev.text}\n\n${trimmed}`;
    } else {
      merged.push({ role: msg.role, text: trimmed });
    }
  }
  return merged;
}

function formatMessageForSummary(msg: DriverHandoffMessage): string {
  const tag = msg.role === 'user' ? 'User' : 'Assistant';
  return `[${tag}]\n${msg.text}`;
}

function formatBucketForSummary(bucket: TurnBucket): string {
  return bucket.messages.map(formatMessageForSummary).join('\n\n');
}

function clampBucketToBudget(bucket: TurnBucket, budget: number): TurnBucket {
  if (budget <= 0) {
    return { startsWithUser: bucket.startsWithUser, messages: [] };
  }
  const count = bucket.messages.length;
  if (count === 0) return bucket;
  // Reserve formatting overhead (`[User]\n` / `[Assistant]\n` + separators).
  const overhead = count * 14 + Math.max(0, count - 1) * 2;
  const availableText = Math.max(16, budget - overhead);
  const perMsgBudget = Math.max(16, Math.floor(availableText / count));
  const clamped = bucket.messages
    .map((msg) => ({
      role: msg.role,
      text: clampHeadTail(msg.text, perMsgBudget).text.trim(),
    }))
    .filter((msg) => msg.text.length > 0);
  return {
    startsWithUser: clamped[0]?.role === 'user',
    messages: mergeAdjacentMessages(clamped),
  };
}

/**
 * Build a bounded, cross-harness `TranscriptHandoff` from Pi v3 session entries.
 */
export function buildTranscriptHandoff(
  entries: readonly unknown[],
  opts: BuildTranscriptHandoffOptions = {},
): TranscriptHandoff {
  const fromHarness = opts.fromHarness ?? detectSourceHarness(entries);
  const budget = computeHandoffBudget(opts);
  const rawEntries = entries as readonly (RawEntry | null | undefined)[];

  // 1. Locate latest compaction & collect branch summaries.
  let latestCompactionIndex = -1;
  let compactionSummary = '';
  let firstKeptEntryId: string | undefined;

  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = rawEntries[i];
    if (entry?.type === 'compaction' && typeof entry.summary === 'string' && entry.summary.trim()) {
      latestCompactionIndex = i;
      compactionSummary = entry.summary.trim();
      firstKeptEntryId =
        typeof entry.firstKeptEntryId === 'string' && entry.firstKeptEntryId.length > 0
          ? entry.firstKeptEntryId
          : undefined;
    }
  }

  let activeStart = 0;
  if (latestCompactionIndex !== -1) {
    if (firstKeptEntryId) {
      const keptIdx = rawEntries.findIndex((entry) => entry?.id === firstKeptEntryId);
      activeStart = keptIdx !== -1 ? keptIdx : latestCompactionIndex + 1;
    } else {
      activeStart = latestCompactionIndex + 1;
    }
  }

  const branchSummaries: string[] = [];
  for (let i = activeStart; i < rawEntries.length; i += 1) {
    const entry = rawEntries[i];
    if (
      entry?.type === 'branch_summary' &&
      typeof entry.summary === 'string' &&
      entry.summary.trim()
    ) {
      branchSummaries.push(entry.summary.trim());
    }
  }

  const rawPriorSummary = [compactionSummary, ...branchSummaries]
    .filter((part) => part.length > 0)
    .join('\n\n');

  // 2. Group active conversational entries into clean user-turn buckets.
  const rawBuckets: TurnBucket[] = [];
  let currentBucket: TurnBucket | undefined;

  const pushRoleMessage = (role: 'user' | 'assistant', text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (role === 'user') {
      currentBucket = { startsWithUser: true, messages: [{ role: 'user', text: trimmed }] };
      rawBuckets.push(currentBucket);
      return;
    }
    if (!currentBucket) {
      currentBucket = { startsWithUser: false, messages: [] };
      rawBuckets.push(currentBucket);
    }
    currentBucket.messages.push({ role: 'assistant', text: trimmed });
  };

  for (let i = activeStart; i < rawEntries.length; i += 1) {
    const entry = rawEntries[i];
    if (!entry || entry.type !== 'message' || !entry.message) continue;
    const msg = entry.message;
    if (msg.role === 'user') {
      pushRoleMessage('user', extractUserMessageText(msg.content));
    } else if (msg.role === 'assistant') {
      pushRoleMessage('assistant', extractAssistantMessageText(msg.content));
    } else if (msg.role === 'toolResult') {
      const toolName = typeof msg.toolName === 'string' && msg.toolName ? msg.toolName : 'tool';
      pushRoleMessage(
        'assistant',
        extractToolResultText(toolName, msg.content, msg.details, Boolean(msg.isError)),
      );
    }
  }

  const buckets: TurnBucket[] = rawBuckets
    .map((bucket) => ({
      startsWithUser: bucket.startsWithUser,
      messages: mergeAdjacentMessages(bucket.messages),
    }))
    .filter((bucket) => bucket.messages.length > 0);

  if (!rawPriorSummary && buckets.length === 0) {
    return {
      fromHarness,
      summaryText: '',
      messages: [],
      chars: 0,
      truncated: false,
    };
  }

  // 3. Clamp prior summary to at most 50% of budget.
  let truncated = false;
  let priorSummary = '';
  if (rawPriorSummary) {
    const summaryCap = Math.max(1, Math.floor(budget * 0.5));
    const clamped = clampHeadTail(rawPriorSummary, summaryCap);
    priorSummary = clamped.text;
    if (clamped.truncated) truncated = true;
  }

  // 4. Reserve XML envelope + header overhead, then select newest complete user turns.
  const openTag = `<constructive_handoff from="${fromHarness}">`;
  const introLine = `Continuing a Constructive conversation previously handled by ${harnessDisplayName(fromHarness)} (${fromHarness}).`;
  const truncatedNote = 'Note: Earlier turns were omitted to stay within the handoff budget.';
  const closeTag = '</constructive_handoff>';
  const summarySectionHeader = '## Earlier Context Summary\n';
  const recentSectionHeader = '## Recent Conversation\n';

  const fixedOverhead =
    openTag.length +
    1 +
    introLine.length +
    1 +
    truncatedNote.length +
    2 +
    (priorSummary ? summarySectionHeader.length + priorSummary.length + 2 : 0) +
    recentSectionHeader.length +
    1 +
    closeTag.length;

  const turnBudget = Math.max(0, budget - fixedOverhead);
  const keptBucketsReversed: TurnBucket[] = [];
  let usedTurnChars = 0;

  for (let i = buckets.length - 1; i >= 0; i -= 1) {
    const bucket = buckets[i];
    const rendered = formatBucketForSummary(bucket);
    const separator = keptBucketsReversed.length > 0 ? 2 : 0;
    if (usedTurnChars + separator + rendered.length <= turnBudget) {
      keptBucketsReversed.push(bucket);
      usedTurnChars += separator + rendered.length;
    } else {
      truncated = true;
      break;
    }
  }

  // If even the newest turn alone exceeded `turnBudget`, keep a clamped slice of it
  // instead of dropping all recent messages.
  if (keptBucketsReversed.length === 0 && buckets.length > 0) {
    truncated = true;
    const newest = buckets[buckets.length - 1];
    const fallbackBudget = Math.max(64, turnBudget);
    const clampedNewest = clampBucketToBudget(newest, fallbackBudget);
    if (clampedNewest.messages.length > 0) {
      keptBucketsReversed.push(clampedNewest);
    }
  }

  const keptBuckets = keptBucketsReversed.reverse();

  // 5. Build clean alternating `messages` array for `thread/inject_items` / `shouldQuery: false`.
  const rawInjectedMessages: DriverHandoffMessage[] = [];
  if (priorSummary) {
    rawInjectedMessages.push({
      role: 'user',
      text: `[Earlier conversation summary]\n${priorSummary}`,
    });
  }
  for (const bucket of keptBuckets) {
    for (const msg of bucket.messages) {
      rawInjectedMessages.push({ role: msg.role, text: msg.text });
    }
  }
  const messages = mergeAdjacentMessages(rawInjectedMessages);

  // 6. Build XML-framed `summaryText`.
  const sections: string[] = [openTag, introLine];
  if (truncated) {
    sections.push(truncatedNote);
  }
  if (priorSummary) {
    sections.push('', `${summarySectionHeader}${priorSummary}`);
  }
  if (keptBuckets.length > 0) {
    const transcriptBody = keptBuckets.map(formatBucketForSummary).join('\n\n');
    sections.push('', `${recentSectionHeader}${transcriptBody}`);
  }
  sections.push(closeTag);

  let summaryText = sections.join('\n');
  if (summaryText.length > budget && budget >= openTag.length + closeTag.length + 16) {
    const innerBudget = budget - openTag.length - closeTag.length - 2;
    const inner = summaryText.slice(openTag.length + 1, summaryText.length - closeTag.length - 1);
    const clampedInner = clampHeadTail(inner, innerBudget);
    summaryText = `${openTag}\n${clampedInner.text}\n${closeTag}`;
    truncated = true;
  }

  return {
    fromHarness,
    summaryText,
    messages,
    chars: summaryText.length,
    truncated,
  };
}
