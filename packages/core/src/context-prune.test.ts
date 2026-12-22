import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { describe, expect, it, vi } from 'vitest';
import { buildTransformContext } from './context-prune.js';
import type { CoreLogger } from './logger.js';

it('drops oversized replay metadata as a whole without modifying archived provider blocks', async () => {
  const original = {
    ...assistantText('saved answer'),
    nativeSearch: {
      provider: 'anthropic' as const,
      model: 'claude-sonnet-4-6',
      output: [{ type: 'text', text: 'x'.repeat(300000) }],
    },
  };
  const result = await buildTransformContext()([original]);
  expect(result[0]).not.toHaveProperty('nativeSearch');
  expect(original.nativeSearch.output[0]?.text).toHaveLength(300000);
});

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

describe('buildTransformContext — size-based block compaction with recent-turn window', () => {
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
    // Text cap applies to ALL turns. Guards against the `<artifact>` text
    // dump regression (assistant streamed 9 MB JSX as prose on the final turn).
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
        compactedBlocks: 1,
        reason: 'assistant_text',
      }),
    );
  });

  it('keeps a large toolCall.input verbatim inside the recent window', async () => {
    // The model's own just-written str_replace must stay full-fidelity so it
    // can pick the next old_str from memory instead of guessing.
    const transform = buildTransformContext();
    const bulk = 'a'.repeat(20_000);
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithToolCall('call-0', bulk),
      toolResult('call-0', 'ok'),
    ];
    const out = await transform(messages);
    const a = out[1] as {
      content: Array<{ type?: string; id?: string; input?: { inputArg?: string } }>;
    };
    const tc = a.content.find((c) => c.type === 'toolCall');
    expect(tc?.id).toBe('call-0');
    expect(tc?.input?.inputArg).toBe(bulk);
  });

  it('compacts a large toolCall.input in place without synthetic _summarized wrapper for older turns outside the window', async () => {
    const transform = buildTransformContext();
    const bulk = 'a'.repeat(30_000);
    const messages: AgentMessage[] = [userMsg('build')];
    messages.push(assistantWithToolCall('call-old', bulk));
    messages.push(toolResult('call-old', 'ok'));
    // Three more turns push call-old out of the 3-turn window.
    for (let i = 0; i < 3; i += 1) {
      messages.push(assistantWithToolCall(`t${i}`, 'small'));
      messages.push(toolResult(`t${i}`, 'ok'));
    }
    const out = await transform(messages);
    const oldAssistant = out[1] as {
      content: Array<{
        type?: string;
        id?: string;
        input?: { inputArg?: string; _summarized?: boolean };
      }>;
    };
    const tc = oldAssistant.content.find((c) => c.type === 'toolCall');
    expect(tc?.id).toBe('call-old');
    expect(tc?.input?._summarized).toBeUndefined();
    expect(tc?.input?.inputArg).toMatch(/^\[prior argument truncated — 30000B/);
  });

  it('keeps a large toolResult verbatim inside the recent window', async () => {
    const transform = buildTransformContext();
    const bulk = 'y'.repeat(20_000);
    const messages: AgentMessage[] = [
      userMsg('x'),
      assistantWithToolCall('call-0', 'a'),
      toolResult('call-0', bulk),
    ];
    const out = await transform(messages);
    const tr = out[2] as { toolCallId?: string; content: Array<{ text?: string }> };
    expect(tr.toolCallId).toBe('call-0');
    expect(tr.content[0]?.text).toBe(bulk);
  });

  it('stubs large toolResult bodies for older turns outside the window', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log);
    const bulk = 'y'.repeat(20_000);
    const messages: AgentMessage[] = [userMsg('x')];
    messages.push(assistantWithToolCall('call-old', 'a'));
    messages.push(toolResult('call-old', bulk));
    for (let i = 0; i < 3; i += 1) {
      messages.push(assistantWithToolCall(`t${i}`, 'small'));
      messages.push(toolResult(`t${i}`, 'ok'));
    }
    const out = await transform(messages);
    const tr = out[2] as { toolCallId?: string; content: Array<{ text?: string }> };
    expect(tr.toolCallId).toBe('call-old');
    expect(tr.content[0]?.text?.startsWith('[tool result dropped')).toBe(true);
    expect(log.info).toHaveBeenCalledWith(
      '[context-prune] step=caps',
      expect.objectContaining({
        reason: 'tool_result_text',
      }),
    );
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

  it('tightens to aggressive caps when HARD_CAP_BYTES is exceeded while preserving trailing toolResults within budget', async () => {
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
        compactedBlocks: expect.any(Number),
        compactedBytes: expect.any(Number),
        reason: expect.stringContaining('assistant_text'),
      }),
    );
  });

  it('compacts pi-ai canonical toolCall.arguments in place while preserving schema keys for older turns outside the window', async () => {
    const log = mockLogger();
    const transform = buildTransformContext(log);
    const bulk = 'z'.repeat(30_000);
    const assistantWithArgs = (toolCallId: string, fileText: string): AgentMessage =>
      ({
        role: 'assistant',
        content: [
          {
            type: 'toolCall',
            id: toolCallId,
            name: 'str_replace_based_edit_tool',
            arguments: { command: 'create', path: 'index.html', file_text: fileText },
          },
        ],
      }) as unknown as AgentMessage;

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
        arguments?: {
          command?: string;
          path?: string;
          file_text?: string;
          _summarized?: boolean;
        };
      }>;
    };
    const tc = oldAssistant.content.find((c) => c.type === 'toolCall');
    expect(tc?.id).toBe('call-args-old');
    expect(tc?.arguments?._summarized).toBeUndefined();
    expect(tc?.arguments?.command).toBe('create');
    expect(tc?.arguments?.path).toBe('index.html');
    expect(tc?.arguments?.file_text).toMatch(/^\[prior argument truncated — 30000B/);
    expect(messages[1]).toBe(original);
    expect(original).toStrictEqual(assistantWithArgs('call-args-old', bulk));
    expect(log.info).toHaveBeenCalledWith(
      '[context-prune] step=caps',
      expect.objectContaining({
        reason: expect.stringContaining('tool_call_input'),
      }),
    );
  });

  it('ignores non-wire toolResult.details when estimating byte cap so preview metadata does not trigger aggressive prune', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);
    const hugeDetailsScreenshot = `data:image/png;base64,${'X'.repeat(400_000)}`;
    const previewResult: AgentMessage = {
      role: 'toolResult',
      toolCallId: 'p1',
      content: [{ type: 'text', text: 'preview ok' }],
      details: { screenshot: hugeDetailsScreenshot },
    } as unknown as AgentMessage;

    const recentBody = 'y'.repeat(12_000);
    const messages: AgentMessage[] = [
      userMsg('build'),
      assistantWithToolCall('p1', 'old'),
      previewResult,
      assistantWithToolCall('p2', 'latest'),
      toolResult('p2', recentBody),
    ];
    const out = await transform(messages);
    expect(onAggressivePrune).not.toHaveBeenCalled();
    const latest = out[4] as { content: Array<{ text?: string }> };
    expect(latest.content[0]?.text).toBe(recentBody);
  });

  it('budgets images by token-equivalent size so real 250KB screenshots and user reference images do not trip aggressive prune', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);
    const userRefImage = 'U'.repeat(300_000);
    const smallAgedImage = 'S'.repeat(2_000);
    const bigPreviewImage = 'P'.repeat(250_000);

    const userWithImage: AgentMessage = {
      role: 'user',
      content: [
        { type: 'text', text: 'Match this poster' },
        { type: 'image', mimeType: 'image/png', data: userRefImage },
      ],
    } as unknown as AgentMessage;

    const imageToolResult = (id: string, toolName: string, data: string): AgentMessage =>
      ({
        role: 'toolResult',
        toolCallId: id,
        toolName,
        content: [
          { type: 'text', text: `${toolName} ok` },
          { type: 'image', mimeType: 'image/png', data },
        ],
      }) as unknown as AgentMessage;

    const messages: AgentMessage[] = [
      userWithImage,
      assistantWithToolCall('img-old-1', 'old'),
      imageToolResult('img-old-1', 'generate_image_asset', smallAgedImage),
      assistantWithToolCall('img-old-2', 'old'),
      imageToolResult('img-old-2', 'preview', bigPreviewImage),
      assistantWithToolCall('mid', 'mid'),
      toolResult('mid', 'ok'),
      assistantWithToolCall('latest-prev', 'latest'),
      imageToolResult('latest-prev', 'preview', bigPreviewImage),
    ];

    const out = await transform(messages);
    // 300KB user attachment + 250KB recent screenshot must NOT falsely trip step=aggressive.
    expect(onAggressivePrune).not.toHaveBeenCalled();

    // User reference image is never modified.
    const outUser = out[0] as { content: Array<{ type: string; data?: string }> };
    expect(outUser.content[1]?.type).toBe('image');
    expect(outUser.content[1]?.data).toBe(userRefImage);

    // Aged non-preview image (< 8KB!) is dropped unconditionally with neutral wording (no "call preview()").
    const agedNonPreview = out[2] as { content: Array<{ type: string; text?: string }> };
    expect(agedNonPreview.content[1]?.type).toBe('text');
    expect(agedNonPreview.content[1]?.text).toBe('[prior tool image dropped — 2000B]');

    // Aged preview image is dropped with preview-specific guidance.
    const agedPreview = out[4] as { content: Array<{ type: string; text?: string }> };
    expect(agedPreview.content[1]?.type).toBe('text');
    expect(agedPreview.content[1]?.text).toBe(
      '[prior preview image dropped — 250000B, call preview() for current render]',
    );

    // Latest preview screenshot inside recent window remains intact.
    const latestPreview = out[8] as { content: Array<{ type: string; data?: string }> };
    expect(latestPreview.content[1]?.type).toBe('image');
    expect(latestPreview.content[1]?.data).toBe(bigPreviewImage);

    // Log telemetry separates token-equivalent compactedBytes from raw wire droppedImageBytes.
    expect(log.info).toHaveBeenCalledWith(
      '[context-prune] step=caps',
      expect.objectContaining({
        reason: 'tool_result_image',
        compactedBlocks: 2,
        keptToolImages: 1,
        droppedImageBytes: 252_000,
      }),
    );
    const capsMeta = (log.info as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as {
      compactedBytes: number;
    };
    expect(capsMeta.compactedBytes).toBeLessThan(10_000);
  });

  it('caps recent toolResult images at 2 in normal pass and preserves the latest trailing screenshot during aggressive prune even behind a user steer message', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);
    const makePreviewImg = (id: string, fill: string): AgentMessage =>
      ({
        role: 'toolResult',
        toolCallId: id,
        toolName: 'preview',
        content: [
          { type: 'text', text: 'preview ok' },
          { type: 'image', mimeType: 'image/png', data: fill.repeat(50_000) },
        ],
      }) as unknown as AgentMessage;

    // Normal pass with 3 images inside RECENT_WINDOW (3 toolResults) -> keeps only newest 2.
    const normalMessages: AgentMessage[] = [
      userMsg('go'),
      assistantWithToolCall('p1', 'a'),
      makePreviewImg('p1', 'A'),
      makePreviewImg('p2', 'B'),
      makePreviewImg('p3', 'C'),
    ];
    const normalOut = await transform(normalMessages);
    expect(onAggressivePrune).not.toHaveBeenCalled();
    expect((normalOut[2] as { content: Array<{ type: string }> }).content[1]?.type).toBe('text');
    expect((normalOut[3] as { content: Array<{ type: string }> }).content[1]?.type).toBe('image');
    expect((normalOut[4] as { content: Array<{ type: string }> }).content[1]?.type).toBe('image');

    // Aggressive pass triggered by large text history + trailing preview screenshot + trailing user steer message.
    const aggressiveMessages: AgentMessage[] = [userMsg('refine')];
    for (let i = 0; i < 40; i += 1) {
      aggressiveMessages.push(assistantText('p'.repeat(6_000)));
      aggressiveMessages.push(assistantWithToolCall(`old-${i}`, 'p'.repeat(10_000)));
      aggressiveMessages.push(toolResult(`old-${i}`, 'p'.repeat(10_000)));
    }
    const freshSlice = `App.jsx · lines 1-120 of 500\n${'const a = 1;\n'.repeat(600)}`;
    aggressiveMessages.push(assistantWithToolCall('latest-batch', 'small'));
    aggressiveMessages.push(toolResult('latest-view', freshSlice));
    aggressiveMessages.push(makePreviewImg('latest-shot', 'Z'));
    aggressiveMessages.push(userMsg('steer: also fix button alignment'));

    const aggressiveOut = await transform(aggressiveMessages);
    expect(onAggressivePrune).toHaveBeenCalledOnce();
    const outView = aggressiveOut[aggressiveOut.length - 3] as {
      content: Array<{ type: string; text?: string }>;
    };
    const outShot = aggressiveOut[aggressiveOut.length - 2] as {
      content: Array<{ type: string; data?: string }>;
    };
    expect(outView.content[0]?.text).toBe(freshSlice);
    expect(outShot.content[1]?.type).toBe('image');
    expect(outShot.content[1]?.data).toBe('Z'.repeat(50_000));
  });

  it('compacts oversized arrays, 500-key objects, and deeply nested toolCall payloads under toolLimit without mutating originals', async () => {
    const transform = buildTransformContext();
    const bigSteps = Array.from({ length: 200 }, (_, i) => ({
      action: 'click',
      selector: `#step-${i}`,
      note: 'x'.repeat(150),
    }));
    const manyKeys: Record<string, string> = { command: 'str_replace', path: 'App.jsx' };
    for (let i = 0; i < 500; i += 1) {
      manyKeys[`key_${String(i).padStart(3, '0')}`] = `value_${i}_short`;
    }
    let deep: Record<string, unknown> = { leaf: 'd'.repeat(500) };
    for (let i = 0; i < 15; i += 1) {
      deep = { nested: deep };
    }
    const deepPayload = { path: 'tokens.json', payload: deep, pad: 'p'.repeat(30_000) };

    const msgSteps: AgentMessage = {
      role: 'assistant',
      content: [
        {
          type: 'toolCall',
          id: 'tc-steps',
          name: 'preview',
          arguments: { path: 'App.jsx', steps: bigSteps },
        },
      ],
    } as unknown as AgentMessage;
    const msgManyKeys: AgentMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-keys', name: 'decompose_to_ui_kit', arguments: manyKeys },
      ],
    } as unknown as AgentMessage;
    const msgDeep: AgentMessage = {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'tc-deep', name: 'custom_tool', arguments: deepPayload }],
    } as unknown as AgentMessage;

    const messages: AgentMessage[] = [
      userMsg('go'),
      msgSteps,
      toolResult('tc-steps', 'ok'),
      msgManyKeys,
      toolResult('tc-keys', 'ok'),
      msgDeep,
      toolResult('tc-deep', 'ok'),
    ];
    // Push all three outside RECENT_WINDOW AND trigger aggressive mode so 2KB cap applies too.
    for (let i = 0; i < 40; i += 1) {
      messages.push(assistantText('q'.repeat(6_000)));
      messages.push(assistantWithToolCall(`pad-${i}`, 'q'.repeat(10_000)));
      messages.push(toolResult(`pad-${i}`, 'q'.repeat(10_000)));
    }

    const out = await transform(messages);
    const outStepsArgs = (
      out[1] as { content: Array<{ arguments?: { path?: string; steps?: unknown[] } }> }
    ).content[0]?.arguments;
    expect(outStepsArgs?.path).toBe('App.jsx');
    expect(Array.isArray(outStepsArgs?.steps)).toBe(true);
    expect(JSON.stringify(outStepsArgs).length).toBeLessThanOrEqual(2 * 1024);

    const outKeysArgs = (out[3] as { content: Array<{ arguments?: Record<string, unknown> }> })
      .content[0]?.arguments;
    expect(outKeysArgs?.['command']).toBe('str_replace');
    expect(outKeysArgs?.['path']).toBe('App.jsx');
    expect(outKeysArgs?.['_summarized']).toBeUndefined();
    expect(JSON.stringify(outKeysArgs).length).toBeLessThanOrEqual(2 * 1024);

    const outDeepArgs = (out[5] as { content: Array<{ arguments?: Record<string, unknown> }> })
      .content[0]?.arguments;
    expect(outDeepArgs?.['path']).toBe('tokens.json');
    expect(JSON.stringify(outDeepArgs).length).toBeLessThanOrEqual(2 * 1024);

    // Originals must remain untouched.
    expect(bigSteps).toHaveLength(200);
    expect(Object.keys(manyKeys)).toHaveLength(502);
  });

  it('bounds parallel trailing toolResults by total 24KB budget during aggressive prune so aggressiveSize never exceeds firstSize', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);
    const messages: AgentMessage[] = [userMsg('audit')];
    for (let i = 0; i < 35; i += 1) {
      messages.push(assistantText('x'.repeat(6_000)));
      messages.push(assistantWithToolCall(`old-${i}`, 'x'.repeat(10_000)));
      messages.push(toolResult(`old-${i}`, 'x'.repeat(10_000)));
    }
    messages.push(assistantWithToolCall('parallel-reads', 'small'));
    // 12 parallel 20KB toolResults at the tail (240KB raw).
    const chunk20k = 'L'.repeat(20_000);
    for (let i = 0; i < 12; i += 1) {
      messages.push(toolResult(`read-${i}`, `${i}:${chunk20k}`));
    }

    const out = await transform(messages);
    expect(onAggressivePrune).toHaveBeenCalledOnce();

    // Only the newest 20KB result fits inside the shared 24KB trailing budget; the other 11 must be compacted.
    const trailingOut = out.slice(out.length - 12) as Array<{ content: Array<{ text?: string }> }>;
    expect(trailingOut[11]?.content[0]?.text).toBe(`11:${chunk20k}`);
    for (let i = 0; i < 11; i += 1) {
      expect(trailingOut[i]?.content[0]?.text?.startsWith('[tool result dropped')).toBe(true);
    }

    const warnCall = (log.warn as ReturnType<typeof vi.fn>).mock.calls.find(
      (call) => call[0] === '[context-prune] step=aggressive',
    );
    expect(warnCall).toBeDefined();
    const meta = warnCall?.[1] as { first: number; after: number };
    expect(meta.after).toBeLessThanOrEqual(meta.first);
  });

  it('exercises Pass B (tightPass) and Pass C (compactToByteBudget) without inflating 65-120B strings or mutating prototypes', async () => {
    const transform = buildTransformContext();
    const mediumPath = 'components/dashboard/analytics/revenue/MonthlyRevenueChartWidget.tsx'; // 68B
    // Triggers Pass B (> 2048B even after firstPass: 16 fields × ~190B ≈ 3.2KB).
    const passBPayload: Record<string, unknown> = {
      path: mediumPath,
      command: 'str_replace',
    };
    for (let i = 0; i < 14; i += 1) {
      passBPayload[`field_${i}`] = `v${i}_${'a'.repeat(185)}`;
    }

    // Triggers Pass C (> 2048B even after tightPass: oversized key names + __proto__ own property).
    const passCPayload: Record<string, unknown> = JSON.parse(
      JSON.stringify({
        path: mediumPath,
        [`huge_key_${'k'.repeat(2_500)}`]: 'x',
        normalKey: 'ok',
      }),
    ) as Record<string, unknown>;
    Object.defineProperty(passCPayload, '__proto__', {
      value: { polluted: true },
      enumerable: true,
      configurable: true,
      writable: true,
    });

    // Top-level array exceeding 2048B even after Pass B (2 items × >1.2KB key) -> exercises Pass C array branch.
    const topArrayPayload = [
      { [`k1_${'a'.repeat(1_200)}`]: 'v1' },
      { [`k2_${'b'.repeat(1_200)}`]: 'v2' },
      { ok: 1 },
    ];
    // Top-level string compacted under 2KB in Pass A.
    const topStringPayload = 's'.repeat(5_000);

    const messages: AgentMessage[] = [
      userMsg('go'),
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'tc-pass-b', name: 'custom', arguments: passBPayload },
          { type: 'toolCall', id: 'tc-pass-c', name: 'custom', arguments: passCPayload },
          { type: 'toolCall', id: 'tc-arr', name: 'custom', arguments: topArrayPayload },
          { type: 'toolCall', id: 'tc-str', name: 'custom', arguments: topStringPayload },
        ],
      } as unknown as AgentMessage,
      toolResult('tc-pass-b', 'ok'),
    ];
    for (let i = 0; i < 40; i += 1) {
      messages.push(assistantText('p'.repeat(6_000)));
      messages.push(assistantWithToolCall(`pad-${i}`, 'p'.repeat(10_000)));
      messages.push(toolResult(`pad-${i}`, 'p'.repeat(10_000)));
    }

    const out = await transform(messages);
    const calls = (out[1] as { content: Array<{ arguments?: unknown }> }).content;

    // Pass B kept <= 2KB AND preserved the 68B path verbatim (zero reverse inflation).
    const outPassB = calls[0]?.arguments as Record<string, unknown>;
    expect(outPassB['path']).toBe(mediumPath);
    expect(outPassB['command']).toBe('str_replace');
    expect(JSON.stringify(outPassB).length).toBeLessThanOrEqual(2 * 1024);

    // Pass C kept <= 2KB, preserved core path, dropped 2.5KB key, and did not pollute prototype.
    const outPassC = calls[1]?.arguments as Record<string, unknown>;
    expect(outPassC['path']).toBe(mediumPath);
    expect(Object.getPrototypeOf(outPassC)).toBe(Object.prototype);
    expect(JSON.stringify(outPassC).length).toBeLessThanOrEqual(2 * 1024);

    // Pass C array branch truncated to 1 item fitting under 2KB; top-level string stays under 2KB.
    expect(Array.isArray(calls[2]?.arguments)).toBe(true);
    expect(calls[2]?.arguments as unknown[]).toHaveLength(1);
    expect(JSON.stringify(calls[2]?.arguments).length).toBeLessThanOrEqual(2 * 1024);
    expect(typeof calls[3]?.arguments).toBe('string');
    expect(JSON.stringify(calls[3]?.arguments).length).toBeLessThanOrEqual(2 * 1024);
  });

  it('handles edge cases: aborted signal, single 50KB trailing result, non-trailing recent image in aggressive prune, multi-image/multi-text results, and malformed image data', async () => {
    const log = mockLogger();
    const onAggressivePrune = vi.fn();
    const transform = buildTransformContext(log, onAggressivePrune);

    // 1. Aborted signal returns messages untouched without firing onAggressivePrune.
    const hugeMessages: AgentMessage[] = [userMsg('go')];
    for (let i = 0; i < 40; i += 1) {
      hugeMessages.push(assistantText('z'.repeat(6_000)));
      hugeMessages.push(assistantWithToolCall(`h-${i}`, 'z'.repeat(10_000)));
      hugeMessages.push(toolResult(`h-${i}`, 'z'.repeat(10_000)));
    }
    const aborted = new AbortController();
    aborted.abort();
    const skipped = await transform(hugeMessages, aborted.signal);
    expect(skipped).toBe(hugeMessages);
    expect(onAggressivePrune).not.toHaveBeenCalled();

    // 2. Single toolResult with 3 images + malformed image data in normal pass keeps only last 2 images.
    const multiImgMsg: AgentMessage = {
      role: 'toolResult',
      toolCallId: 'multi-img',
      toolName: 'preview',
      content: [
        { type: 'image', mimeType: 'image/png', data: undefined },
        { type: 'image', mimeType: 'image/png', data: 'I2'.repeat(5_000) },
        { type: 'image', mimeType: 'image/png', data: 'I3'.repeat(5_000) },
      ],
    } as unknown as AgentMessage;
    const multiOut = await transform([userMsg('go'), assistantWithToolCall('m', 'a'), multiImgMsg]);
    const multiBlocks = (multiOut[2] as { content: Array<{ type: string; text?: string }> })
      .content;
    expect(multiBlocks[0]?.type).toBe('text');
    expect(multiBlocks[0]?.text).toBe(
      '[prior preview image dropped — 0B, call preview() for current render]',
    );
    expect(multiBlocks[1]?.type).toBe('image');
    expect(multiBlocks[2]?.type).toBe('image');

    // 3. Aggressive prune: non-trailing image inside RECENT_WINDOW is dropped; single 50KB trailing result is stubbed;
    // multi-text trailing result under 24KB stays intact.
    const aggWithOldShot: AgentMessage[] = [...hugeMessages];
    aggWithOldShot.push(assistantWithToolCall('older-shot', 'small'));
    aggWithOldShot.push({
      role: 'toolResult',
      toolCallId: 'older-shot',
      toolName: 'preview',
      content: [{ type: 'image', mimeType: 'image/png', data: 'OLD'.repeat(5_000) }],
    } as unknown as AgentMessage);
    aggWithOldShot.push(assistantWithToolCall('huge-tail', 'small'));
    aggWithOldShot.push({
      role: 'toolResult',
      toolCallId: 'huge-tail',
      content: [
        { type: 'text', text: 'A'.repeat(25_000) },
        { type: 'text', text: 'B'.repeat(25_000) },
      ],
    } as unknown as AgentMessage);
    const aggOut = await transform(aggWithOldShot);
    expect(onAggressivePrune).toHaveBeenCalledOnce();
    const droppedOldShot = aggOut[aggOut.length - 3] as { content: Array<{ type: string }> };
    expect(droppedOldShot.content[0]?.type).toBe('text');
    const stubbedHugeTail = aggOut[aggOut.length - 1] as {
      content: Array<{ text?: string }>;
    };
    expect(stubbedHugeTail.content[0]?.text?.startsWith('[tool result dropped')).toBe(true);
    expect(stubbedHugeTail.content[1]?.text?.startsWith('[tool result dropped')).toBe(true);

    // 4. Multi-text trailing toolResult whose combined blocks fit under 24KB stays verbatim in aggressive prune.
    const partA = 'A'.repeat(10_000);
    const partB = 'B'.repeat(10_000);
    const aggMultiText: AgentMessage[] = [
      ...hugeMessages,
      assistantWithToolCall('multi-text', 'small'),
      {
        role: 'toolResult',
        toolCallId: 'multi-text',
        content: [
          { type: 'text', text: partA },
          { type: 'text', text: partB },
        ],
      } as unknown as AgentMessage,
    ];
    const aggMultiOut = await transform(aggMultiText);
    const keptMulti = aggMultiOut[aggMultiOut.length - 1] as {
      content: Array<{ text?: string }>;
    };
    expect(keptMulti.content[0]?.text).toBe(partA);
    expect(keptMulti.content[1]?.text).toBe(partB);
  });
});
