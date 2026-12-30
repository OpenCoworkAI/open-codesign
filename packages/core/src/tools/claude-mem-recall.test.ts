import { CLAUDE_MEM_HTTP_SCHEMA_VERSION, type ClaudeMemRecallHost } from '@open-codesign/shared';
import { describe, expect, it, vi } from 'vitest';
import { makeClaudeMemRecallTool } from './claude-mem-recall';

function makeStubHost(): ClaudeMemRecallHost {
  return {
    schemaVersion: CLAUDE_MEM_HTTP_SCHEMA_VERSION,
    health: vi.fn(async () => ({
      schemaVersion: CLAUDE_MEM_HTTP_SCHEMA_VERSION,
      ok: true,
      status: 'ok',
    })),
    search: vi.fn(async (params) => ({
      schemaVersion: CLAUDE_MEM_HTTP_SCHEMA_VERSION,
      ok: true,
      project: params.project,
      query: params.query,
      observations: [
        {
          id: '101',
          title: 'Design system tokens',
          type: 'decision',
          project: params.project,
          createdAt: '2026-12-28T00:00:00Z',
          facts: ['Primary color #1a1a1a'],
          narrative: 'Locked palette',
          text: null,
        },
      ],
      total: 1,
      redactedCount: 0,
    })),
    timeline: vi.fn(async (params) => ({
      schemaVersion: CLAUDE_MEM_HTTP_SCHEMA_VERSION,
      ok: true,
      project: params.project,
      anchorId: params.anchor !== undefined ? String(params.anchor) : '101',
      observationIds: ['100', '101', '102'],
      rawSummary: '| #101 | 10:00 | decision | Design system tokens | ~20 |',
      redactedCount: 0,
    })),
    observationsBatch: vi.fn(async (params) => ({
      schemaVersion: CLAUDE_MEM_HTTP_SCHEMA_VERSION,
      ok: true,
      project: params.project,
      observations: params.ids.map((id: string | number) => ({
        id: String(id),
        title: `Obs ${id}`,
        type: 'discovery',
        project: params.project,
        createdAt: '2026-12-28T00:00:00Z',
        facts: ['fact'],
        narrative: 'narrative',
        text: 'body',
      })),
      redactedCount: 0,
    })),
  };
}

describe('claude_mem_recall tool', () => {
  it('supports search -> timeline -> observations progressive disclosure with untrusted framing', async () => {
    const host = makeStubHost();
    const tool = makeClaudeMemRecallTool(host, { defaultProject: 'open-codesign' });

    const searchRes = await tool.execute('call-1', {
      action: 'search',
      query: 'design system',
      obsType: 'decision',
      limit: 5,
    });
    expect(searchRes.content[0]?.type).toBe('text');
    expect((searchRes.content[0] as { text: string }).text).toContain(
      'UNTRUSTED CLAUDE-MEM REFERENCE CONTEXT (claude-mem@17.18.1',
    );
    expect(host.search).toHaveBeenCalledWith(
      { project: 'open-codesign', query: 'design system', obsType: 'decision', limit: 5 },
      undefined,
    );

    await tool.execute('call-2', {
      action: 'timeline',
      anchor: 101,
      depthBefore: 2,
      depthAfter: 2,
    });
    expect(host.timeline).toHaveBeenCalledWith(
      { project: 'open-codesign', anchor: '101', depthBefore: 2, depthAfter: 2 },
      undefined,
    );

    await tool.execute('call-3', {
      action: 'observations',
      ids: [101, '12345678901234567890'],
    });
    expect(host.observationsBatch).toHaveBeenCalledWith(
      { project: 'open-codesign', ids: ['101', '12345678901234567890'] },
      undefined,
    );
  });

  it('preserves 20-digit structural IDs across timeline and observations and rejects >20-digit IDs', async () => {
    const host = makeStubHost();
    const tool = makeClaudeMemRecallTool(host, { defaultProject: 'open-codesign' });
    const twentyDigit = '12345678901234567890';

    await tool.execute('long-1', {
      action: 'timeline',
      anchor: twentyDigit,
    });
    expect(host.timeline).toHaveBeenCalledWith(
      { project: 'open-codesign', anchor: twentyDigit },
      undefined,
    );

    await tool.execute('long-2', {
      action: 'observations',
      ids: [twentyDigit],
    });
    expect(host.observationsBatch).toHaveBeenCalledWith(
      { project: 'open-codesign', ids: [twentyDigit] },
      undefined,
    );

    await expect(
      tool.execute('long-bad', {
        action: 'observations',
        ids: ['123456789012345678901'],
      }),
    ).rejects.toThrow(/1 to 20 positive decimal digits/i);
  });

  it('enforces anchor XOR query on timeline and fail-closed project isolation', async () => {
    const host = makeStubHost();
    const tool = makeClaudeMemRecallTool(host, { defaultProject: 'open-codesign' });

    await expect(
      tool.execute('bad-1', { action: 'timeline', anchor: 10, query: 'both' }),
    ).rejects.toThrow(/exactly one of anchor or query/i);

    await expect(tool.execute('bad-2', { action: 'timeline' })).rejects.toThrow(
      /exactly one of anchor or query/i,
    );

    await expect(
      tool.execute('bad-3', {
        action: 'search',
        project: 'other-workspace',
        query: 'secrets',
      }),
    ).rejects.toThrow(/project mismatch/i);
  });
});
