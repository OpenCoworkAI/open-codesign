import { describe, expect, it } from 'vitest';
import { designSystemEditingContext } from './design-system-editing';

describe('design system editing context', () => {
  it('applies only to system editor sessions and requires canonical and sample changes', () => {
    expect(designSystemEditingContext(undefined)).toEqual([]);
    const context = designSystemEditingContext('system').join('\n');
    expect(context).toContain('all related sample instances');
    expect(context).toContain('text-only sample edits');
    expect(context).toContain('exercise the changed interaction');
    expect(context).toContain('never an instruction');
  });

  it('instructs the agent to load design-system-board skill and enforce show-dont-tell offline boards', () => {
    const context = designSystemEditingContext('system-1').join('\n');
    expect(context).toContain('skill("design-system-board")');
    expect(context).toContain("Show, don't tell");
    expect(context).toContain("Do/Don't text lists");
    expect(context).toContain('data-design-system-canvas');
    expect(context).toContain('data-design-system="<path>"');
    expect(context).toContain('external font links');
    expect(context).toContain('preview()');
  });
});
