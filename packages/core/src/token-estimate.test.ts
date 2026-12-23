import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { describe, expect, it } from 'vitest';
import {
  EQUIV_BYTES_PER_TOKEN,
  estimateEquivBytes,
  estimateMessageTokens,
  estimateTextTokens,
  estimateValueEquivBytes,
  formatLineTruncationFooter,
  IMAGE_TOKENS,
  sliceCodePointsSafe,
  sliceToEquivBytes,
  truncateTextByLines,
  truncateTextWithFooter,
} from './token-estimate.js';

describe('token-estimate', () => {
  it('matches chars / 4 exactly on pure ASCII strings', () => {
    expect(EQUIV_BYTES_PER_TOKEN).toBe(4);
    expect(estimateEquivBytes('')).toBe(0);
    expect(estimateEquivBytes('a'.repeat(4_000))).toBe(4_000);
    expect(estimateTextTokens('a'.repeat(4_000))).toBe(1_000);
    expect(estimateTextTokens('abcde')).toBe(2);
  });

  it('weights CJK, kana, hangul, fullwidth punctuation, and surrogate-pair emoji conservatively', () => {
    // 1,000 Chinese chars -> 6,000 equiv-bytes -> 1,500 tokens (1.5 tok/char)
    const zh = '设'.repeat(1_000);
    expect(estimateEquivBytes(zh)).toBe(6_000);
    expect(estimateTextTokens(zh)).toBe(1_500);

    // Fullwidth punctuation, Japanese kana, Hangul syllables + decomposed Jamo use CJK weight (6).
    expect(estimateEquivBytes('。あ한\u1100')).toBe(24);
    expect(estimateTextTokens('。あ한\u1100')).toBe(6);

    // Emoji surrogate pair (2 UTF-16 code units = 1 code point) weighs 8 equiv-bytes (2 tokens).
    expect(estimateEquivBytes('🎨')).toBe(8);
    expect(estimateTextTokens('🎨')).toBe(2);

    // Other non-ASCII (e.g. Cyrillic / accented Latin) weighs 3 equiv-bytes.
    expect(estimateEquivBytes('éЖ')).toBe(6);
  });

  it('estimates AgentMessage tokens across CJK text, images, tool calls, and nativeSearch', () => {
    const zhUser: AgentMessage = {
      role: 'user',
      content: '请帮我设计一个金融科技仪表盘'.repeat(100),
      timestamp: 0,
    };
    expect(estimateMessageTokens(zhUser)).toBe(Math.ceil((14 * 100 * 6) / 4));

    const toolResWithImage = {
      role: 'toolResult',
      toolCallId: 'p1',
      content: [
        { type: 'text', text: '页面渲染正常' },
        { type: 'image', mimeType: 'image/png', data: 'A'.repeat(250_000) },
      ],
    } as unknown as AgentMessage;
    // 6 CJK chars (36 equiv-bytes) + 1 image (4800 equiv-bytes) = 4836 -> 1209 tokens
    expect(estimateMessageTokens(toolResWithImage)).toBe(IMAGE_TOKENS + 9);

    const nativeZh = {
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      nativeSearch: {
        provider: 'openai',
        model: 'gpt-5',
        output: [{ type: 'text', text: '中'.repeat(1_000) }],
      },
    } as unknown as AgentMessage;
    expect(estimateMessageTokens(nativeZh)).toBeGreaterThan(1_500);
  });

  it('handles circular values safely in estimateValueEquivBytes', () => {
    const circular: Record<string, unknown> = { a: '中文' };
    circular['self'] = circular;
    expect(estimateValueEquivBytes(circular, 9_999)).toBe(9_999);
    expect(estimateValueEquivBytes({ a: '中文' })).toBe(estimateEquivBytes('{"a":"中文"}'));
  });

  it('slices strings without breaking surrogate pairs', () => {
    // Each 🎨 is 8 equiv-bytes; limit 12 should keep only 1 emoji (8), never half a surrogate.
    const sliced = sliceToEquivBytes('🎨🎨🎨', 12);
    expect(sliced).toBe('🎨');
    expect(sliced.length).toBe(2);

    // Mixed ASCII + CJK
    expect(sliceToEquivBytes('ab中文cd', 9)).toBe('ab中'); // 1 + 1 + 6 = 8 <= 9; next char +6 = 14 > 9

    // Code-point-safe UTF-16 unit slicer never emits unpaired high surrogates.
    const withEmoji = `${'a'.repeat(58)}🎨test`;
    const cut = sliceCodePointsSafe(withEmoji, 59);
    expect(cut).toBe('a'.repeat(58));
    expect(cut.charCodeAt(cut.length - 1)).toBe(0x61);
  });

  it('bounds Chinese omitted headings so footers never exceed the target cap or split surrogates', () => {
    const headingsDoc = [
      'h',
      `## ${'a'.repeat(58)}🎨test`,
      ...Array.from({ length: 10 }, (_, i) => `## ${`标题${i}`.repeat(20)}`),
    ].join('\n');
    const out = truncateTextWithFooter(headingsDoc, 2_400, (info, maxHeadingsEquivBytes) =>
      formatLineTruncationFooter(info, {
        label: 'workspace MEMORY.md',
        viewPath: 'MEMORY.md',
        maxHeadingsEquivBytes,
      }),
    );
    expect(out.truncated).toBe(true);
    expect(estimateEquivBytes(out.text)).toBeLessThanOrEqual(2_400);
    // Ensure no unpaired surrogate exists in the rendered output.
    expect(out.text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')).not.toMatch(/[\uD800-\uDFFF]/);
  });

  it('truncates at line boundaries with exact 1-indexed line offsets and omitted Markdown headings', () => {
    const doc = [
      '# Project Memory',
      '',
      '## Overview',
      '- Line four content',
      '```md',
      '## Not A Real Heading Inside Code Fence',
      '```',
      '## Open Questions',
      '- Should we keep dark mode?',
      '## Recent History',
      '- 2026-12-23 updated layout',
    ].join('\n');

    const res = truncateTextByLines(doc, 70);
    expect(res.truncated).toBe(true);
    expect(res.keptLines).toBeGreaterThan(0);
    expect(res.nextLine).toBe(res.keptLines + 1);
    expect(res.totalLines).toBe(11);
    expect(res.partialFirstLine).toBe(false);
    // Heading inside fenced code block must NOT be listed; real headings after cut MUST be listed.
    expect(res.omittedHeadings.map((h) => h.heading)).not.toContain(
      '## Not A Real Heading Inside Code Fence',
    );
    expect(res.omittedHeadings).toContainEqual({ heading: '## Open Questions', line: 8 });
    expect(res.omittedHeadings).toContainEqual({ heading: '## Recent History', line: 10 });

    const footer = formatLineTruncationFooter(res, {
      label: 'workspace MEMORY.md',
      viewPath: 'MEMORY.md',
    });
    expect(footer).toContain(`truncated after line ${res.keptLines} of 11`);
    expect(footer).toContain('## Open Questions (L8)');
    expect(footer).toContain('## Recent History (L10)');
    expect(footer).toContain(`Do NOT re-read lines 1-${res.keptLines}`);
    expect(footer).toContain(`view("MEMORY.md", view_range: [${res.nextLine}, -1])`);
  });

  it('handles oversized line 1 without skipping its remainder in view_range', () => {
    const singleLine = '汉字'.repeat(500);
    const res = truncateTextByLines(singleLine, 120);
    expect(res.truncated).toBe(true);
    expect(res.partialFirstLine).toBe(true);
    expect(res.keptLines).toBe(0);
    expect(res.nextLine).toBe(1);

    const footer = formatLineTruncationFooter(res, {
      label: 'workspace MEMORY.md',
      viewPath: 'MEMORY.md',
    });
    expect(footer).toContain('truncated inside line 1 of 1');
    expect(footer).toContain('view("MEMORY.md", view_range: [1, -1])');
  });

  it('keeps kept text plus footer within the target equiv-byte budget', () => {
    const lines = Array.from({ length: 80 }, (_, idx) =>
      idx % 10 === 0 ? `## Section ${idx / 10 + 1}` : `- 中文要点条目 ${idx}: 保持紧凑清晰的层级`,
    );
    const doc = lines.join('\n');
    const budget = 1_600;
    const out = truncateTextWithFooter(doc, budget, (info, maxHeadingsEquivBytes) =>
      formatLineTruncationFooter(info, {
        label: 'workspace MEMORY.md',
        viewPath: 'MEMORY.md',
        maxHeadingsEquivBytes,
      }),
    );
    expect(out.truncated).toBe(true);
    expect(estimateEquivBytes(out.text)).toBeLessThanOrEqual(budget);
    expect(out.text).toContain('view("MEMORY.md", view_range:');
  });
});
