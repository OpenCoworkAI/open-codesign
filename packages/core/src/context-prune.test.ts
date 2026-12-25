import { fileURLToPath } from 'node:url';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { describe, expect, it, vi } from 'vitest';
import {
  buildTransformContext,
  DEFAULT_HARD_CAP_BYTES,
  DEFAULT_RECLAIMABLE_TRIGGER_BYTES,
  DEFAULT_SOFT_HIGH_WATER_BYTES,
  estimateContextBytes,
  LARGE_WINDOW_HARD_CAP_BYTES,
  LARGE_WINDOW_SOFT_HIGH_WATER_BYTES,
  resolvePruneThresholds,
  resolveSoftHighWaterBytes,
  XL_WINDOW_HARD_CAP_BYTES,
  XL_WINDOW_RECLAIMABLE_TRIGGER_BYTES,
  XL_WINDOW_SOFT_HIGH_WATER_BYTES,
} from './context-prune.js';
import type { CoreLogger } from './logger.js';
import { makeSkillTool } from './tools/skill.js';
import { makeTextEditorTool, type TextEditorFsCallbacks } from './tools/text-editor.js';

function mockLogger(): CoreLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function userMsg(text: string): AgentMessage {
  return {
    role: 'user',
    content: [{ type: 'text', text }],
  } as unknown as AgentMessage;
}

function assistantWithToolCall(toolCallId: string, inputArg: string): AgentMessage {
  return {
    role: 'assistant',
    content: [
      { type: 'text', text: 'ok' },
      {
        type: 'toolCall',
        id: toolCallId,
        name: 'str_replace_based_edit_tool',
        input: { inputArg },
      },
    ],
  } as unknown as AgentMessage;
}

function assistantWithArgs(toolCallId: string, fileText: string): AgentMessage {
  return {
    role: 'assistant',
    content: [
      {
        type: 'toolCall',
        id: toolCallId,
        name: 'str_replace_based_edit_tool',
        arguments: { command: 'create', path: 'index.html', file_text: fileText },
      },
    ],
  } as unknown as AgentMessage;
}

function toolResult(toolCallId: string, body: string): AgentMessage {
  return {
    role: 'toolResult',
    toolCallId,
    content: [{ type: 'text', text: body }],
  } as unknown as AgentMessage;
}

function assistantText(text: string): AgentMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
  } as unknown as AgentMessage;
}

function previewImageToolResult(toolCallId: string, base64Len: number): AgentMessage {
  return {
    role: 'toolResult',
    toolCallId,
    content: [
      { type: 'text', text: 'preview ok: 42 nodes, 0 console errors, 0 asset errors' },
      { type: 'image', mimeType: 'image/png', data: 'A'.repeat(base64Len) },
    ],
    details: { screenshot: `data:image/png;base64,${'A'.repeat(base64Len)}` },
  } as unknown as AgentMessage;
}

it('drops oversized replay metadata as a whole without modifying archived provider blocks', async () => {
  const original = {
    ...assistantText('saved answer'),
    nativeSearch: {
      provider: 'anthropic' as const,
      model: 'claude-sonnet-4-6',
      output: [{ type: 'text', text: 'x'.repeat(300_000) }],
    },
  };
  const result = await buildTransformContext()([original]);
  expect(result[0]).not.toHaveProperty('nativeSearch');
  expect(original.nativeSearch.output[0]?.text).toHaveLength(300_000);
});

describe('buildTransformContext — cache-friendly segmented compaction', () => {
  it('is a no-op when every block is under its cap', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log);
    const messages: AgentMessage[] = [
      userMsg('hi'),
      assistantWithToolCall('t1', 'small'),
      toolResult('t1', 'small result'),
      assistantText('done'),
    ];
    const out = await transform(messages);
    expect(out).toEqual(messages);
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('stubs a large assistant text block even on the LATEST message', async () => {
    // Text cap applies deterministically on first sight. Guards against the
    // `<artifact>` text dump regression while staying prefix-cache-stable.
    const log = mockLogger();
    const transform = buildTransformContext(log);
    const huge = 'x'.repeat(50_000);
    const messages: AgentMessage[] = [userMsg('build it'), assistantText(huge)];
    const out = await transform(messages);
    const last = out[out.length - 1] as { content: Array<{ text?: string }> };
    const text = last.content[0]?.text ?? '';
    expect(text.startsWith('[prior assistant output dropped')).toBe(true);
    expect(text).toContain('50000B');
    expect(log.info).toHaveBeenCalledWith(
      '[context-prune] step=caps',
      expect.objectContaining({
        mode: 'segmented',
        compactedBlocks: 1,
        reason: 'assistant_text',
      }),
    );

    // Next turn appends a new small message: prefix stays bit-identical and no duplicate log fires.
    const logCallsBefore = vi.mocked(log.info).mock.calls.length;
    const nextMessages = [...messages, assistantText('short follow-up')];
    const out2 = await transform(nextMessages);
    expect(JSON.stringify(out2.slice(0, out.length))).toBe(JSON.stringify(out));
    expect(vi.mocked(log.info).mock.calls.length).toBe(logCallsBefore);
  });

  it('preserves older tool payloads verbatim below softHighWaterBytes to keep KV prefix cache hot', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log);
    const bulkInput = 'a'.repeat(30_000);
    const bulkResult = 'y'.repeat(16_000);

    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithArgs('call-0', bulkInput),
      toolResult('call-0', bulkResult),
    ];

    let prevOut = await transform(messages);
    // Append 4 more turns — total stays well below DEFAULT_SOFT_HIGH_WATER_BYTES (120KB).
    for (let i = 1; i <= 4; i += 1) {
      messages.push(assistantWithArgs(`call-${i}`, `edit-${i}`));
      messages.push(toolResult(`call-${i}`, `ok-${i}`));
      const nextOut = await transform(messages);
      // Every previously sent message must remain bit-for-bit identical (100% prefix cache hit).
      expect(JSON.stringify(nextOut.slice(0, prevOut.length))).toBe(JSON.stringify(prevOut));
      prevOut = nextOut;
    }

    // Even call-0 (well outside RECENT_WINDOW=3) is still verbatim because watermark wasn't crossed.
    const oldAssistant = prevOut[1] as {
      content: Array<{ arguments?: { file_text?: string } }>;
    };
    expect(oldAssistant.content[0]?.arguments?.file_text).toBe(bulkInput);
    expect(log.info).not.toHaveBeenCalled();
  });

  it('compacts older toolCall.input, toolCall.arguments, and toolResult once softHighWaterBytes is crossed, then freezes the boundary', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, { softHighWaterBytes: 50_000 });

    const bulkInput = 'a'.repeat(30_000);
    const bulkResult = 'y'.repeat(16_000);
    const recentInput = 'r'.repeat(15_000);

    // Turn 1: under 50KB (46KB + overhead ~46.5KB) -> stays verbatim.
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithToolCall('call-legacy', bulkInput),
      toolResult('call-legacy', bulkResult),
    ];
    const turn1 = await transform(messages);
    expect(log.info).not.toHaveBeenCalled();

    // Turn 2: crosses 50KB -> checkpoint triggers, compacting indices before RECENT_WINDOW=3,
    // while keeping the recent window verbatim.
    messages.push(assistantWithArgs('call-recent', recentInput));
    messages.push(toolResult('call-recent', 'ok'));
    messages.push(assistantWithArgs('call-latest', 'small'));
    messages.push(toolResult('call-latest', 'latest ok'));

    const turn2 = await transform(messages);
    const legacyAssistant = turn2[1] as {
      content: Array<{
        type?: string;
        id?: string;
        input?: { _summarized?: boolean; _origBytes?: number };
      }>;
    };
    const tc = legacyAssistant.content.find((c) => c.type === 'toolCall');
    expect(tc?.id).toBe('call-legacy');
    expect(tc?.input?._summarized).toBe(true);
    expect(tc?.input?._origBytes ?? 0).toBeGreaterThan(24_000);

    const legacyResult = turn2[2] as { toolCallId?: string; content: Array<{ text?: string }> };
    expect(legacyResult.toolCallId).toBe('call-legacy');
    expect(legacyResult.content[0]?.text?.startsWith('[tool result dropped')).toBe(true);

    // Recent window stays untouched.
    const latestResult = turn2[6] as { content: Array<{ text?: string }> };
    expect(latestResult.content[0]?.text).toBe('latest ok');

    // Original input objects are never mutated.
    expect(
      (
        (messages[1] as { content: Array<{ input?: { inputArg?: string } }> }).content[1]?.input
          ?.inputArg ?? ''
      ).length,
    ).toBe(30_000);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith(
      '[context-prune] step=caps',
      expect.objectContaining({
        mode: 'segmented',
        boundary: 4,
        reason: 'tool_call_input,tool_result_text',
      }),
    );

    // Turn 3 & 4: now well below 50KB again -> frozen boundary stays put, 100% prefix cache hit!
    let prev = turn2;
    for (let i = 0; i < 3; i += 1) {
      messages.push(assistantWithArgs(`post-${i}`, 'small edit'));
      messages.push(toolResult(`post-${i}`, 'ok'));
      const next = await transform(messages);
      expect(JSON.stringify(next.slice(0, prev.length))).toBe(JSON.stringify(prev));
      prev = next;
    }
    // No extra compaction log entries fired while below watermark.
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(turn1.length).toBe(3);
  });

  it('compacts pi-ai canonical toolCall.arguments on checkpoint without mutating source objects', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, { softHighWaterBytes: 25_000 });
    const bulk = 'z'.repeat(30_000);
    const original = assistantWithArgs('call-args-old', bulk);
    const messages: AgentMessage[] = [
      userMsg('build'),
      original,
      toolResult('call-args-old', 'ok'),
      assistantWithArgs('t1', 'small'),
      toolResult('t1', 'ok'),
      assistantWithArgs('t2', 'small'),
      toolResult('t2', 'ok'),
    ];

    const out = await transform(messages);
    const oldAssistant = out[1] as {
      content: Array<{
        type?: string;
        id?: string;
        arguments?: { _summarized?: boolean; _origBytes?: number };
      }>;
    };
    const tc = oldAssistant.content.find((c) => c.type === 'toolCall');
    expect(tc?.id).toBe('call-args-old');
    expect(tc?.arguments?._summarized).toBe(true);
    expect(tc?.arguments?._origBytes ?? 0).toBeGreaterThan(30_000);
    expect(messages[1]).toBe(original);
    expect(original).toStrictEqual(assistantWithArgs('call-args-old', bulk));
  });

  it('weights inline preview screenshots by token-equivalent bytes and compacts old screenshots on checkpoint', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune, {
      softHighWaterBytes: 40_000,
      hardCapBytes: 100_000,
    });

    // A 300KB base64 PNG screenshot should NOT blow past 40KB soft or 100KB hard cap.
    const previewRes = previewImageToolResult('p1', 300_000);
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithArgs('p1', 'preview'),
      previewRes,
    ];
    expect(estimateContextBytes(messages)).toBeLessThan(10_000);

    const turn1 = await transform(messages);
    expect(onAggressivePrune).not.toHaveBeenCalled();
    const imgBlock1 = (turn1[2] as { content: Array<{ type?: string }> }).content[1];
    expect(imgBlock1?.type).toBe('image');

    // Push past softHighWaterBytes (40KB) with subsequent turns -> checkpoint drops old screenshot.
    messages.push(assistantWithArgs('edit-1', 'e'.repeat(30_000)));
    messages.push(toolResult('edit-1', 'ok'));
    messages.push(assistantWithArgs('edit-2', 'f'.repeat(15_000)));
    messages.push(toolResult('edit-2', 'ok'));

    const turn2 = await transform(messages);
    expect(onAggressivePrune).not.toHaveBeenCalled();
    const compactedImg = (turn2[2] as { content: Array<{ type?: string; text?: string }> })
      .content[1];
    expect(compactedImg?.type).toBe('text');
    expect(compactedImg?.text).toContain('prior tool image dropped');
  });

  it('leaves small blocks untouched regardless of position', async () => {
    const transform = buildTransformContext();
    const messages: AgentMessage[] = [userMsg('go')];
    for (let i = 0; i < 20; i += 1) {
      messages.push(assistantWithToolCall(`t${i}`, 'tiny'));
      messages.push(toolResult(`t${i}`, `tiny result ${i}`));
    }
    const out = await transform(messages);
    expect(out).toEqual(messages);
  });

  it('never modifies user messages', async () => {
    const transform = buildTransformContext();
    const opening = userMsg('x'.repeat(50_000));
    const messages: AgentMessage[] = [opening, assistantText('ok')];
    const out = await transform(messages);
    expect(out[0]).toBe(opening);
  });

  it('tightens to aggressive caps (ignoring window) when HARD_CAP_BYTES is exceeded and freezes that boundary', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);
    const messages: AgentMessage[] = [userMsg('go')];
    const midText = 'p'.repeat(6_000);
    for (let i = 0; i < 40; i += 1) {
      messages.push(assistantText(midText));
      messages.push(assistantWithToolCall(`t${i}`, 'p'.repeat(10_000)));
      messages.push(toolResult(`t${i}`, 'p'.repeat(10_000)));
    }
    const out = await transform(messages);
    let droppedTextCount = 0;
    for (const m of out) {
      if (m.role !== 'assistant') continue;
      const content = (m as { content: Array<{ type?: string; text?: string }> }).content;
      for (const c of content) {
        if (c.type === 'text' && c.text?.startsWith('[prior assistant output dropped')) {
          droppedTextCount += 1;
        }
      }
    }
    expect(droppedTextCount).toBeGreaterThanOrEqual(35);
    expect(onAggressivePrune).toHaveBeenCalledOnce();
    expect(log.warn).toHaveBeenCalledWith(
      '[context-prune] step=aggressive',
      expect.objectContaining({
        mode: 'segmented',
        compactedBlocks: expect.any(Number),
        compactedBytes: expect.any(Number),
        reason: expect.stringContaining('assistant_text'),
      }),
    );

    // Subsequent turns after aggressive compaction keep the aggressively compacted prefix frozen!
    messages.push(assistantWithArgs('after-agg', 'small'));
    messages.push(toolResult('after-agg', 'ok'));
    const outAfter = await transform(messages);
    expect(JSON.stringify(outAfter.slice(0, out.length))).toBe(JSON.stringify(out));
    expect(onAggressivePrune).toHaveBeenCalledOnce();
  });

  it('preserves frozen boundaries across transport retries without re-firing onAggressivePrune', async () => {
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(undefined, onAggressivePrune, {
      softHighWaterBytes: 30_000,
      hardCapBytes: 50_000,
    });
    const baseMessages: AgentMessage[] = [
      userMsg('build'),
      assistantWithArgs('c1', 'a'.repeat(10_000)),
      toolResult('c1', 'ok'),
      assistantWithArgs('c2', 'b'.repeat(22_000)),
      toolResult('c2', 'r'.repeat(12_000)),
    ];
    // Turn with an extra large tail inside RECENT_WINDOW pushes past hardCapBytes (50KB)
    // even after soft checkpoint -> freezes aggressive prefix across c1..c2.
    const failedTail = assistantWithArgs('c-fail', 'z'.repeat(22_000));
    const withFailure = [...baseMessages, failedTail];
    const beforeRetry = await transform(withFailure);
    expect(onAggressivePrune).toHaveBeenCalledTimes(1);

    // Retry strips the failed tail; total raw bytes drop below 50KB, yet the shared transform
    // MUST preserve the already-frozen aggressive prefix (unlike a fresh transform).
    const retried = await transform(baseMessages);
    expect(JSON.stringify(retried)).toBe(JSON.stringify(beforeRetry.slice(0, baseMessages.length)));
    expect(onAggressivePrune).toHaveBeenCalledTimes(1);

    const freshTransform = buildTransformContext(undefined, undefined, {
      softHighWaterBytes: 30_000,
      hardCapBytes: 50_000,
    });
    const freshOut = await freshTransform(baseMessages);
    expect(JSON.stringify(retried)).not.toBe(JSON.stringify(freshOut));
  });

  it('prevents sustained per-turn sliding when an uncompacted user prompt sits near softHighWaterBytes', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, {
      softHighWaterBytes: 120_000,
      hardCapBytes: 200_000,
      checkpointGrowthBytes: 30_000,
    });
    const messages: AgentMessage[] = [
      userMsg('u'.repeat(110_000)),
      assistantWithArgs('t1', 'a'.repeat(5_000)),
      toolResult('t1', 'r'.repeat(9_000)),
    ];
    // Turn 1 (124KB > 120KB): within RECENT_WINDOW, nothing older to compact yet.
    await transform(messages);

    // Turn 2: pushes t1 out of window -> Checkpoint #1 fires once (134KB -> ~125KB).
    messages.push(assistantWithArgs('t2', 'small'));
    messages.push(toolResult('t2', 'r'.repeat(9_000)));
    messages.push(assistantWithArgs('t3', 'small'));
    messages.push(toolResult('t3', 'ok'));
    const turn2 = await transform(messages);
    const checkpointsAfterTurn2 = vi.mocked(log.info).mock.calls.length;
    expect(checkpointsAfterTurn2).toBe(1);

    // Turn 3 & 4 add 9KB each (< 30KB growth hysteresis) -> MUST NOT slide or bust prefix cache!
    messages.push(assistantWithArgs('t4', 'small'));
    messages.push(toolResult('t4', 'r'.repeat(9_000)));
    const turn3 = await transform(messages);
    expect(JSON.stringify(turn3.slice(0, turn2.length))).toBe(JSON.stringify(turn2));

    messages.push(assistantWithArgs('t5', 'small'));
    messages.push(toolResult('t5', 'r'.repeat(9_000)));
    const turn4 = await transform(messages);
    expect(JSON.stringify(turn4.slice(0, turn3.length))).toBe(JSON.stringify(turn3));
    expect(vi.mocked(log.info).mock.calls.length).toBe(1);
  });

  it('enforces a separate raw serialized image byte cap so many multi-MB screenshots cannot bloat wire payloads', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, {
      softHighWaterBytes: 120_000,
      maxInlineImageBytes: 500_000,
    });
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithArgs('p1', 'preview'),
      previewImageToolResult('p1', 300_000),
      assistantWithArgs('p2', 'preview'),
      previewImageToolResult('p2', 300_000),
      assistantWithArgs('p3', 'edit'),
      toolResult('p3', 'ok'),
    ];
    // Estimated bytes are tiny (~11KB << 120KB), but raw image bytes (600KB) exceed 500KB.
    expect(estimateContextBytes(messages)).toBeLessThan(20_000);
    const out = await transform(messages);
    const oldestImg = (out[2] as { content: Array<{ type?: string; text?: string }> }).content[1];
    expect(oldestImg?.type).toBe('text');
    expect(oldestImg?.text).toContain('prior tool image dropped');
    expect(log.info).toHaveBeenCalledTimes(1);
  });

  it('preserves the single newest preview image under aggressive compaction so the model is not starved', async () => {
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(undefined, onAggressivePrune, {
      softHighWaterBytes: 120_000,
      hardCapBytes: 200_000,
    });
    const messages: AgentMessage[] = [
      userMsg('u'.repeat(196_000)),
      assistantWithArgs('p1', 'preview'),
      previewImageToolResult('p1', 200_000),
      assistantWithArgs('p2', 'preview'),
      previewImageToolResult('p2', 200_000),
    ];
    const out = await transform(messages);
    // Older screenshot is dropped, newest screenshot at tail is preserved!
    const olderBlock = (out[2] as { content: Array<{ type?: string }> }).content[1];
    const latestBlock = (out[4] as { content: Array<{ type?: string }> }).content[1];
    expect(olderBlock?.type).toBe('text');
    expect(latestBlock?.type).toBe('image');
  });

  it('tightens older turns to extreme fallback cap when many ~2KB blocks still exceed hardCapBytes and deduplicates onAggressivePrune', async () => {
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(undefined, onAggressivePrune, {
      softHighWaterBytes: 120_000,
      hardCapBytes: 200_000,
    });
    const messages: AgentMessage[] = [userMsg('go')];
    for (let i = 0; i < 105; i += 1) {
      messages.push(toolResult(`r${i}`, 'k'.repeat(2_000)));
    }
    const out = await transform(messages);
    expect(estimateContextBytes(out)).toBeLessThan(200_000);
    expect(onAggressivePrune).toHaveBeenCalledTimes(1);

    // Repeating the identical call (retry) must not re-fire onAggressivePrune.
    await transform(messages);
    expect(onAggressivePrune).toHaveBeenCalledTimes(1);
  });

  it('handles circular nativeSearch and tool payloads safely without throwing', async () => {
    const circular: Record<string, unknown> = { a: 1 };
    circular['self'] = circular;
    const msg = {
      role: 'assistant',
      content: [
        { type: 'text', text: 'ok' },
        { type: 'toolCall', id: 'c1', name: 'edit', arguments: circular },
      ],
      nativeSearch: circular,
    } as unknown as AgentMessage;
    const transform = buildTransformContext(undefined, undefined, { softHighWaterBytes: 1_000 });
    const out = await transform([
      userMsg('hi'),
      msg,
      toolResult('c1', 'ok'),
      assistantText('a'),
      assistantText('b'),
      assistantText('c'),
    ]);
    expect(out[1]).not.toHaveProperty('nativeSearch');
  });

  it('derives tiered soft, reclaimable, and hard thresholds across small, 200K, and 1M windows', () => {
    // No window provided: preserves legacy 120KB soft / 200KB hard defaults.
    const fallback = resolvePruneThresholds();
    expect(fallback.hardCapBytes).toBe(DEFAULT_HARD_CAP_BYTES);
    expect(fallback.softHighWaterBytes).toBe(DEFAULT_SOFT_HIGH_WATER_BYTES);
    expect(fallback.reclaimableTriggerBytes).toBe(DEFAULT_RECLAIMABLE_TRIGGER_BYTES);

    // 8192 window with 2048 output reserve and ~2000 system/tool tokens -> ~16,576B remaining.
    const small = resolvePruneThresholds({ availableBudgetBytes: 16_576 });
    expect(small.hardCapBytes).toBeLessThan(16_576);
    expect(small.softHighWaterBytes).toBeLessThan(small.hardCapBytes);

    // 200K window scales up to 40K soft (160KB) / 80K hard (320KB) while keeping reclaimable tight (12K).
    const large = resolvePruneThresholds({
      contextWindowTokens: 200_000,
      availableBudgetBytes: 600_000,
    });
    expect(large.hardCapBytes).toBe(LARGE_WINDOW_HARD_CAP_BYTES);
    expect(large.softHighWaterBytes).toBe(LARGE_WINDOW_SOFT_HIGH_WATER_BYTES);
    expect(large.reclaimableTriggerBytes).toBe(DEFAULT_RECLAIMABLE_TRIGGER_BYTES);

    // 1M window scales up to 60K soft (240KB) / 16K reclaimable (64KB) / 120K hard (480KB),
    // staying below the 200K long-context pricing cliff & context-rot zone.
    const xl = resolvePruneThresholds({
      contextWindowTokens: 1_000_000,
      availableBudgetBytes: 3_600_000,
    });
    expect(xl.hardCapBytes).toBe(XL_WINDOW_HARD_CAP_BYTES);
    expect(xl.softHighWaterBytes).toBe(XL_WINDOW_SOFT_HIGH_WATER_BYTES);
    expect(xl.reclaimableTriggerBytes).toBe(XL_WINDOW_RECLAIMABLE_TRIGGER_BYTES);
  });

  it('resets boundaries safely if message history is replaced', async () => {
    const transform = buildTransformContext(undefined, undefined, { softHighWaterBytes: 30_000 });
    await transform([
      userMsg('run 1'),
      assistantWithArgs('c1', 'a'.repeat(30_000)),
      toolResult('c1', 'ok'),
      assistantWithArgs('c2', 'small'),
      toolResult('c2', 'ok'),
      assistantWithArgs('c3', 'small'),
      toolResult('c3', 'ok'),
    ]);

    // Brand-new unrelated conversation under watermark must not inherit old boundary.
    const fresh = [
      userMsg('run 2'),
      assistantWithArgs('f1', 'b'.repeat(25_000)),
      toolResult('f1', 'ok'),
    ];
    const out = await transform(fresh);
    const firstAssistant = out[1] as { content: Array<{ arguments?: { file_text?: string } }> };
    expect(firstAssistant.content[0]?.arguments?.file_text).toBe('b'.repeat(25_000));
  });

  it('batches stale tool results and triggers a checkpoint once reclaimableTriggerBytes is reached even below softHighWaterBytes', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, {
      softHighWaterBytes: 120_000,
      reclaimableTriggerBytes: 30_000,
    });

    // 18KB aged result (< 30KB reclaimable) stays verbatim to preserve KV cache.
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithArgs('t1', 'small'),
      toolResult('t1', 'r'.repeat(18_000)),
      assistantWithArgs('t2', 'small'),
      toolResult('t2', 'ok'),
      assistantWithArgs('t3', 'small'),
      toolResult('t3', 'ok'),
    ];
    const turn1 = await transform(messages);
    expect(log.info).not.toHaveBeenCalled();

    // Another 18KB aged result pushes reclaimable garbage to ~36KB (>= 30KB) -> batched sweep!
    messages.push(assistantWithArgs('t4', 'small'));
    messages.push(toolResult('t4', 'r'.repeat(18_000)));
    messages.push(assistantWithArgs('t5', 'small'));
    messages.push(toolResult('t5', 'ok'));
    messages.push(assistantWithArgs('t6', 'small'));
    messages.push(toolResult('t6', 'ok'));
    const turn2 = await transform(messages);
    expect(log.info).toHaveBeenCalledTimes(1);
    const oldRes1 = (turn2[2] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    const oldRes4 = (turn2[8] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(oldRes1).toContain('tool result dropped');
    expect(oldRes4).toContain('tool result dropped');
    expect(turn1.length).toBe(7);
  });

  it('scales softHighWaterBytes safely across small, 200K, and 1M context windows', () => {
    expect(resolveSoftHighWaterBytes()).toBe(DEFAULT_SOFT_HIGH_WATER_BYTES);
    expect(resolveSoftHighWaterBytes({ contextWindowTokens: 200_000 })).toBe(
      LARGE_WINDOW_SOFT_HIGH_WATER_BYTES,
    );
    expect(resolveSoftHighWaterBytes({ contextWindowTokens: 1_000_000 })).toBe(
      XL_WINDOW_SOFT_HIGH_WATER_BYTES,
    );
    expect(resolveSoftHighWaterBytes({ contextWindowTokens: 32_768 })).toBeLessThan(
      DEFAULT_SOFT_HIGH_WATER_BYTES,
    );
    expect(resolveSoftHighWaterBytes({ contextWindowTokens: 8_192 })).toBeLessThan(16_000);
    expect(resolveSoftHighWaterBytes({ softHighWaterBytes: 80_000 })).toBe(80_000);
  });

  it('measures CJK assistant prose and tool results in equiv-bytes so Chinese dumps compact on time', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log, undefined, {
      softHighWaterBytes: 40_000,
      reclaimableTriggerBytes: 12_000,
    });

    // 2,000 Chinese chars = 12,000 equiv-bytes (> 8,192 TEXT_BLOCK_LIMIT) -> compacted immediately.
    const zhProse = '设'.repeat(2_000);
    const out1 = await transform([userMsg('开始设计'), assistantText(zhProse)]);
    const lastText = (out1[1] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(lastText).toContain('[prior assistant output dropped');

    // 3,000 Chinese chars in an aged tool result = 18,000 equiv-bytes (>= 12,000 reclaimable trigger).
    const messages: AgentMessage[] = [
      userMsg('继续'),
      assistantWithArgs('t1', 'view'),
      toolResult('t1', '计'.repeat(3_000)),
      assistantWithArgs('t2', 'edit'),
      toolResult('t2', 'ok'),
      assistantWithArgs('t3', 'edit'),
      toolResult('t3', 'ok'),
    ];
    expect(estimateContextBytes(messages)).toBeGreaterThan(18_000);
    const out2 = await transform(messages);
    const agedRes = (out2[2] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(agedRes).toContain('[tool result dropped');
  });

  it('avoids unpaired surrogates in compacted previews and enforces availableBudgetBytes on follow-up tool turns', async () => {
    const transform = buildTransformContext(undefined, undefined, {
      availableBudgetBytes: 12_000,
    });
    const emojiHead = `${'a'.repeat(79)}🎨${'x'.repeat(9_000)}`;
    const out1 = await transform([userMsg('u'.repeat(9_200)), assistantText(emojiHead)]);
    const stub = (out1[1] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(stub.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')).not.toMatch(/[\uD800-\uDFFF]/);

    // Tight 8K follow-up: user message + toolCall + 600-char Chinese result (3,600 equiv-bytes)
    // exceeds availableBudgetBytes (12,000) -> extreme fallback caps the recent tool result so total fits.
    const followUp = await transform([
      userMsg('u'.repeat(9_200)),
      assistantWithArgs('v1', 'view'),
      toolResult('v1', '中'.repeat(600)),
    ]);
    expect(estimateContextBytes(followUp)).toBeLessThanOrEqual(12_000);
  });

  it('keeps real skill rules readable under tight budgets and allows reloading after eviction', async () => {
    const skillsRoot = fileURLToPath(
      new URL('../../../apps/desktop/resources/templates/skills', import.meta.url),
    );
    const dedup = new Set<string>();
    const skillTool = makeSkillTool({ skillsRoot, dedup });
    const transform = buildTransformContext(mockLogger(), undefined, {
      availableBudgetBytes: 9_000,
      onSkillEvicted: (name) => {
        dedup.delete(name);
      },
    });

    const firstLoad = await skillTool.execute('call-skill-1', { name: 'slide-research' });
    expect(firstLoad.details.status).toBe('loaded');
    expect(dedup.has('slide-research')).toBe(true);

    const messages: AgentMessage[] = [
      userMsg('x'.repeat(6_500)),
      assistantWithToolCall('call-skill-1', 'slide-research'),
      {
        role: 'toolResult',
        toolCallId: 'call-skill-1',
        toolName: 'skill',
        content: firstLoad.content,
        details: firstLoad.details,
        isError: false,
      } as unknown as AgentMessage,
    ];

    const pruned = await transform(messages);
    const tailText = (pruned[2] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(estimateContextBytes(pruned)).toBeLessThanOrEqual(8_000);
    // Frontmatter is stripped so actual rules stay readable rather than a "---" stub.
    expect(tailText).toContain('# Slides Research And Separate Sources');
    expect(tailText).not.toContain('head: "---"');
    // Because the skill result was truncated, dedup is cleared so retrying skill() reloads it.
    expect(dedup.has('slide-research')).toBe(false);

    const retryLoad = await skillTool.execute('call-skill-2', { name: 'slide-research' });
    expect(retryLoad.details.status).toBe('loaded');
    expect(dedup.has('slide-research')).toBe(true);

    // When a later uncompacted copy remains live in a larger window, dedup stays active.
    const roomyTransform = buildTransformContext(mockLogger(), undefined, {
      availableBudgetBytes: 200_000,
      onSkillEvicted: (name) => {
        dedup.delete(name);
      },
    });
    const roomyMessages: AgentMessage[] = [
      userMsg('make slides'),
      assistantWithToolCall('call-skill-2', 'slide-research'),
      {
        role: 'toolResult',
        toolCallId: 'call-skill-2',
        toolName: 'skill',
        content: retryLoad.content,
        details: retryLoad.details,
        isError: false,
      } as unknown as AgentMessage,
    ];
    await roomyTransform(roomyMessages);
    expect(dedup.has('slide-research')).toBe(true);
    const repeatCall = await skillTool.execute('call-skill-3', { name: 'slide-research' });
    expect(repeatCall.details.status).toBe('already-loaded');
  });

  it('evicts full-file view budget via onFileViewEvicted when prior view() is compacted and preserves budget while a fresh copy is live', async () => {
    const appSource = Array.from(
      { length: 220 },
      (_, i) => `export const section_${i} = "${'x'.repeat(50)}";`,
    ).join('\n');
    const fs: TextEditorFsCallbacks = {
      view: (filePath) =>
        filePath === 'App.jsx'
          ? { content: appSource, numLines: appSource.split('\n').length }
          : null,
      create: (filePath) => ({ path: filePath }),
      strReplace: (filePath) => ({ path: filePath }),
      insert: (filePath) => ({ path: filePath }),
      listDir: () => ['App.jsx'],
    };
    const viewCountByPath = new Map<string, number>();
    const editor = makeTextEditorTool(fs, { viewCountByPath });
    const evicted: string[] = [];
    const transform = buildTransformContext(mockLogger(), undefined, {
      softHighWaterBytes: 12_000,
      reclaimableTriggerBytes: 8_000,
      hardCapBytes: 30_000,
      recentWindow: 2,
      onFileViewEvicted: (filePath) => {
        evicted.push(filePath);
        viewCountByPath.delete(filePath);
      },
    });

    const firstView = await editor.execute('v1', { command: 'view', path: 'App.jsx' });
    expect(viewCountByPath.get('App.jsx')).toBe(1);

    // While v1 is still inside recentWindow and uncompacted, repeat view is summarized.
    const repeatBeforeEvict = await editor.execute('v2', { command: 'view', path: 'App.jsx' });
    expect(repeatBeforeEvict.details).toMatchObject({
      command: 'view',
      path: 'App.jsx',
      result: { summarized: true },
    });

    const messages: AgentMessage[] = [
      userMsg('update App.jsx'),
      assistantWithArgs('v1', 'view'),
      {
        role: 'toolResult',
        toolCallId: 'v1',
        toolName: 'str_replace_based_edit_tool',
        content: firstView.content,
        details: firstView.details,
        isError: false,
      } as unknown as AgentMessage,
      assistantWithArgs('e1', 'edit'),
      toolResult('e1', 'Edited App.jsx'),
      assistantWithArgs('e2', 'edit'),
      toolResult('e2', 'Edited App.jsx'),
    ];

    const pruned = await transform(messages);
    const stubTextValue =
      (pruned[2] as { content: Array<{ text?: string }> }).content[0]?.text ?? '';
    expect(stubTextValue).toContain('file "App.jsx" view dropped');
    expect(stubTextValue).toContain('view("App.jsx")');
    expect(evicted).toContain('App.jsx');
    expect(viewCountByPath.has('App.jsx')).toBe(false);

    // After eviction, calling full view("App.jsx") returns the full source again instead of deadlocking.
    const reloaded = await editor.execute('v3', { command: 'view', path: 'App.jsx' });
    expect(reloaded.content[0]?.type === 'text' ? reloaded.content[0].text : '').toBe(appSource);
    expect(viewCountByPath.get('App.jsx')).toBe(1);

    // Once the fresh full view is live in context, transform must NOT evict it again.
    evicted.length = 0;
    messages.push(assistantWithArgs('v3', 'view'));
    messages.push({
      role: 'toolResult',
      toolCallId: 'v3',
      toolName: 'str_replace_based_edit_tool',
      content: reloaded.content,
      details: reloaded.details,
      isError: false,
    } as unknown as AgentMessage);
    await transform(messages);
    expect(evicted).toEqual([]);
    expect(viewCountByPath.get('App.jsx')).toBe(1);
  });

  it('replaces evicted preview images with structured path, viewport, and issue summaries', async () => {
    const transform = buildTransformContext(undefined, undefined, {
      recentWindow: 2,
      softHighWaterBytes: 20_000,
      reclaimableTriggerBytes: 5_000,
    });
    const messages: AgentMessage[] = [
      userMsg('check desktop layout'),
      assistantWithArgs('p1', 'preview'),
      {
        role: 'toolResult',
        toolCallId: 'p1',
        toolName: 'preview',
        content: [
          { type: 'text', text: 'preview ok: 42 nodes, 0 console errors, 0 asset errors' },
          { type: 'image', mimeType: 'image/jpeg', data: 'a'.repeat(40_000) },
        ],
        details: {
          ok: true,
          path: 'App.jsx',
          viewport: { width: 1280, height: 800 },
          consoleErrors: [],
          assetErrors: [],
          layoutIssues: [
            { check: 'clipped-text', viewportWidth: 1280, selector: '.hero', message: 'clipped' },
            { check: 'low-contrast', viewportWidth: 1280, selector: '.btn', message: 'contrast' },
          ],
        },
        isError: false,
      } as unknown as AgentMessage,
      assistantWithArgs('e1', 'e'.repeat(25_000)),
      toolResult('e1', 'ok'),
      assistantWithArgs('e2', 'f'.repeat(25_000)),
      toolResult('e2', 'ok'),
      assistantWithArgs('e3', 'g'.repeat(5_000)),
      toolResult('e3', 'ok'),
    ];

    const out = await transform(messages);
    const stub = (out[2] as { content: Array<{ type?: string; text?: string }> }).content[1];
    expect(stub?.type).toBe('text');
    expect(stub?.text).toBe(
      '[prior preview image dropped — App.jsx 1280x800 (desktop): ok, 0 console errors, 0 asset errors, 2 layout issues]',
    );
  });

  it('evicts on-demand viewed reference images with structured stub and triggers onFileViewEvicted', async () => {
    const evicted: string[] = [];
    const transform = buildTransformContext(undefined, undefined, {
      recentWindow: 2,
      softHighWaterBytes: 20_000,
      reclaimableTriggerBytes: 5_000,
      onFileViewEvicted: (p) => evicted.push(p),
    });
    const messages: AgentMessage[] = [
      userMsg('match the sidebar to the reference'),
      assistantWithArgs('v1', 'view'),
      {
        role: 'toolResult',
        toolCallId: 'v1',
        toolName: 'str_replace_based_edit_tool',
        content: [
          {
            type: 'text',
            text: 'references/figma.png (image/jpeg, 1280x720, 1234 bytes) — attached as visual reference.',
          },
          { type: 'image', mimeType: 'image/jpeg', data: 'a'.repeat(40_000) },
        ],
        details: {
          command: 'view',
          path: 'references/figma.png',
          result: {
            binaryImage: true,
            visualAttached: true,
            mimeType: 'image/jpeg',
            bytes: 1234,
            width: 1280,
            height: 720,
          },
        },
        isError: false,
      } as unknown as AgentMessage,
      assistantWithArgs('e1', 'e'.repeat(25_000)),
      toolResult('e1', 'ok'),
      assistantWithArgs('e2', 'f'.repeat(25_000)),
      toolResult('e2', 'ok'),
      assistantWithArgs('e3', 'g'.repeat(5_000)),
      toolResult('e3', 'ok'),
    ];

    const out = await transform(messages);
    const stub = (out[2] as { content: Array<{ type?: string; text?: string }> }).content[1];
    expect(stub?.type).toBe('text');
    expect(stub?.text).toBe(
      '[prior viewed image dropped — references/figma.png (1280x720, image/jpeg); call view("references/figma.png") to re-inspect]',
    );
    expect(evicted).toContain('references/figma.png');
  });
});
