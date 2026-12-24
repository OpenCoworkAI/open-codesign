import { describe, expect, it } from 'vitest';
import {
  collectBuiltinCategories,
  formatAnalyzeCodebasePrompt,
  groupDesignSystems,
} from './design-system-actions';

describe('design system choices', () => {
  it('separates builtins and personal drafts without hiding unfinished work', () => {
    const systems = [
      { id: 'builtin:ibm', builtin: true },
      { id: 'mine', builtin: false },
    ];
    expect(groupDesignSystems(systems)).toEqual({ builtin: [systems[0]], personal: [systems[1]] });
  });

  it('collects unique built-in categories in appearance order and ignores personal entries', () => {
    const systems = [
      { id: 'builtin:vercel', builtin: true, category: 'Dev Tools' },
      { id: 'builtin:linear', builtin: true, category: 'Productivity' },
      { id: 'builtin:cursor', builtin: true, category: 'Dev Tools' },
      { id: 'personal-1', builtin: false, category: 'Custom' },
      { id: 'builtin:no-cat', builtin: true },
    ];
    expect(collectBuiltinCategories(systems)).toEqual(['Dev Tools', 'Productivity']);
  });

  it('formats codebase analysis prompt with bounded reference text', () => {
    expect(formatAnalyzeCodebasePrompt({ prompt: 'Analyze', referenceText: '' })).toBe('Analyze');
    expect(formatAnalyzeCodebasePrompt({ prompt: 'Analyze', referenceText: 'excerpt' })).toBe(
      'Analyze\n\nexcerpt',
    );
    const oversized = formatAnalyzeCodebasePrompt({
      prompt: 'Analyze',
      referenceText: 'x'.repeat(40_000),
    });
    expect(oversized.length).toBeLessThanOrEqual(30_000);
    expect(oversized).toContain('...[truncated]');
  });
});
