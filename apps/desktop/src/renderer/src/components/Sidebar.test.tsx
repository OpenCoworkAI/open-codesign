import { i18n, initI18n } from '@open-codesign/i18n';
import type { LocalInputFile, OnboardingState } from '@open-codesign/shared';
import { describe, expect, it } from 'vitest';
import { buildComposerContextItems, formatDesignUsageBreakdown } from './Sidebar';

function file(path: string, name: string): LocalInputFile {
  return { path, name, size: 128 };
}

describe('buildComposerContextItems', () => {
  it('includes attached files, reference URL, and design system when present', () => {
    const config = {
      designSystem: {
        rootPath: 'D:/repo/design-system',
        summary: 'Tokens + components',
        colors: [],
        fonts: [],
        spacing: [],
        radius: [],
        shadows: [],
        sourceFiles: [],
      },
    } as OnboardingState;

    const items = buildComposerContextItems({
      inputFiles: [
        file('D:/repo/brief.md', 'brief.md'),
        file('D:/repo/tokens.json', 'tokens.json'),
      ],
      referenceUrl: 'https://example.com/spec',
      config,
    });

    expect(items.map((item) => item.icon)).toEqual(['file', 'file', 'url', 'designSystem']);
    expect(items.map((item) => item.label)).toEqual([
      'brief.md',
      'tokens.json',
      'https://example.com/spec',
      'Tokens + components',
    ]);
  });

  it('omits empty URL and missing design system', () => {
    const items = buildComposerContextItems({
      inputFiles: [file('D:/repo/brief.md', 'brief.md')],
      referenceUrl: '   ',
      config: null,
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.icon).toBe('file');
    expect(items[0]?.label).toBe('brief.md');
  });
});

describe('formatDesignUsageBreakdown', () => {
  const t = (key: string, options?: Record<string, string>) => i18n.t(key, options);

  it('returns null when no tokens have been spent', async () => {
    await initI18n('en');
    expect(formatDesignUsageBreakdown({ inputTokens: 0, outputTokens: 0, costUsd: 0 }, t)).toBe(
      null,
    );
  });

  it('formats input and output breakdown when no cache tokens exist', async () => {
    await initI18n('en');
    expect(
      formatDesignUsageBreakdown({ inputTokens: 2100, outputTokens: 700, costUsd: 0.01 }, t),
    ).toBe('Input 2,100 · Output 700');
  });

  it('formats full cache breakdown with hit rate in English and Chinese', async () => {
    const usage = {
      inputTokens: 2100,
      outputTokens: 700,
      cacheReadTokens: 9100,
      cacheWriteTokens: 500,
      costUsd: 0.04,
    };

    await initI18n('en');
    expect(formatDesignUsageBreakdown(usage, t)).toBe(
      'Input 2,100 · Cached 9,100 (78%) · Cache write 500 · Output 700',
    );

    await initI18n('zh-CN');
    expect(formatDesignUsageBreakdown(usage, t)).toBe(
      '输入 2,100 · 缓存命中 9,100 (78%) · 缓存写入 500 · 输出 700',
    );
  });
});
