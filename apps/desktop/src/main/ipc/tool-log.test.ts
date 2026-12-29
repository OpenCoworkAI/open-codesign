import type { AgentEvent } from '@open-codesign/core';
import { describe, expect, it } from 'vitest';
import {
  compactToolResultForHistory,
  summarizeToolResultForStream,
  toolExecutionIsErrorForLog,
  toolExecutionStatusForStream,
} from './tool-log';

type ToolExecutionEndEvent = Extract<AgentEvent, { type: 'tool_execution_end' }>;

describe('done diagnostic durability', () => {
  it('bounds large previews without losing total counts on recompaction', () => {
    const result = {
      details: {
        status: 'has_errors',
        path: 'App.jsx',
        summary: '"'.repeat(20_000),
        errors: Array.from({ length: 100 }, () => ({
          message: '\n'.repeat(20_000),
          source: '\\'.repeat(20_000),
        })),
        warnings: Array.from({ length: 100 }, () => ({
          message: '\t'.repeat(20_000),
          source: '"'.repeat(20_000),
        })),
      },
    };
    const compacted = compactToolResultForHistory('done', result);
    expect(compacted).toMatchObject({
      details: {
        errorCount: 100,
        warningCount: 100,
        summary: `${'"'.repeat(1_997)}...`,
        errorsPreview: Array.from({ length: 6 }, () => ({
          message: `${'\n'.repeat(997)}...`,
          source: `${'\\'.repeat(253)}...`,
        })),
        warningsPreview: Array.from({ length: 6 }, () => ({
          message: `${'\t'.repeat(997)}...`,
          source: `${'"'.repeat(253)}...`,
        })),
      },
    });
    expect(JSON.stringify(compacted).length).toBeGreaterThan(16_000);
    expect(compactToolResultForHistory('done', compacted)).toEqual(compacted);
  });

  it('preserves bounded errors and warnings across stream and repeated history compaction', () => {
    const raw = {
      content: [{ type: 'text', text: 'has_errors\nDESIGN.md: invalid typography' }],
      details: {
        status: 'has_errors',
        path: 'App.jsx',
        errors: Array.from({ length: 9 }, (_, index) => ({
          source: 'DESIGN.md',
          message: `error-${index}`,
        })),
        warnings: Array.from({ length: 8 }, (_, index) => ({
          source: 'DESIGN.md',
          message: `extension-${index}`,
        })),
      },
    };
    const streamed = summarizeToolResultForStream('done', raw);
    const stored = compactToolResultForHistory('done', streamed);
    expect(stored).toEqual(streamed);
    expect(compactToolResultForHistory('done', stored)).toEqual(stored);
    expect(stored).toMatchObject({
      details: {
        errorCount: 9,
        warningCount: 8,
        errorsPreview: Array.from({ length: 6 }, (_, index) => ({
          source: 'DESIGN.md',
          message: `error-${index}`,
        })),
        warningsPreview: Array.from({ length: 6 }, (_, index) => ({
          source: 'DESIGN.md',
          message: `extension-${index}`,
        })),
      },
    });
  });

  it('keeps warnings visible without changing successful completion to failure', () => {
    const result = {
      content: [{ type: 'text', text: 'ok\nNon-blocking warnings' }],
      details: {
        status: 'ok',
        path: 'App.jsx',
        errors: [],
        warnings: [{ source: 'DESIGN.md', message: 'minHeight preserved' }],
      },
    };
    const stored = compactToolResultForHistory(
      'done',
      summarizeToolResultForStream('done', result),
    );
    expect(stored).toMatchObject({ details: { status: 'ok', errorCount: 0, warningCount: 1 } });
    expect(
      toolExecutionStatusForStream(toolEnd({ toolName: 'done', isError: false, result: stored })),
    ).toEqual({ status: 'done' });
  });
});

function toolEnd(overrides: Partial<ToolExecutionEndEvent>): ToolExecutionEndEvent {
  return {
    type: 'tool_execution_end',
    toolCallId: 'tool-1',
    toolName: 'set_todos',
    isError: true,
    result: {
      content: [{ type: 'text', text: '[ ] Check work' }],
      details: { items: [{ text: 'Check work', checked: false }] },
    },
    ...overrides,
  } as ToolExecutionEndEvent;
}

describe('toolExecutionIsErrorForLog', () => {
  it('suppresses only the known successful set_todos false-positive shape', () => {
    expect(toolExecutionIsErrorForLog(toolEnd({}))).toBe(false);
  });

  it('preserves genuine set_todos errors when the result includes an error signal', () => {
    expect(
      toolExecutionIsErrorForLog(
        toolEnd({
          result: {
            content: [{ type: 'text', text: '[ ] Check work' }],
            details: { items: [{ text: 'Check work', checked: false }] },
            errorMessage: 'Failed to persist todos',
          },
        }),
      ),
    ).toBe(true);
  });

  it('preserves set_todos errors when the result shape is not the tool success payload', () => {
    expect(
      toolExecutionIsErrorForLog(
        toolEnd({
          result: {
            content: [{ type: 'text', text: '[ ] Check work' }],
            details: { items: [{ text: 'Check work', checked: 'no' }] },
          },
        }),
      ),
    ).toBe(true);
  });

  it('leaves non-set_todos tool errors untouched', () => {
    expect(toolExecutionIsErrorForLog(toolEnd({ toolName: 'read' }))).toBe(true);
  });
});

describe('toolExecutionStatusForStream', () => {
  it('marks recoverable blocked tool results as error for the renderer', () => {
    const status = toolExecutionStatusForStream(
      toolEnd({
        toolName: 'str_replace_based_edit_tool',
        isError: false,
        result: {
          content: [
            {
              type: 'text',
              text: 'Tool call was blocked by workspace policy.',
            },
          ],
          details: {
            status: 'blocked',
            reason: 'workspace_policy',
            command: 'create',
            path: 'App.jsx',
          },
        },
      }),
    );

    expect(status).toEqual({
      status: 'error',
      errorMessage: 'Tool call was blocked by workspace policy.',
    });
  });

  it('marks nested blocked tool results as error even when the tool call itself succeeded', () => {
    const status = toolExecutionStatusForStream(
      toolEnd({
        toolName: 'str_replace_based_edit_tool',
        isError: false,
        result: {
          content: [{ type: 'text', text: 'Tool call was blocked by workspace policy.' }],
          details: {
            command: 'create',
            path: 'App.jsx',
            result: { blocked: true, reason: 'workspace_policy' },
          },
        },
      }),
    );

    expect(status.status).toBe('error');
    expect(status.errorMessage).toContain('workspace policy');
  });
});

describe('summarizeToolResultForStream', () => {
  it('summarizes loaded skill bodies for the chat stream', () => {
    const summarized = summarizeToolResultForStream('skill', {
      content: [{ type: 'text', text: `# huge skill body\n${'x'.repeat(20_000)}` }],
      details: {
        name: 'frontend-design-anti-slop',
        status: 'loaded',
        description: 'Creates distinctive, production-grade frontend interfaces.',
      },
    }) as { content?: Array<{ type?: string; text?: string }> };

    expect(summarized.content).toEqual([
      {
        type: 'text',
        text: 'Loaded skill frontend-design-anti-slop: Creates distinctive, production-grade frontend interfaces.',
      },
    ]);
  });

  it('caps oversized non-skill tool text while preserving generic details', () => {
    const summarized = summarizeToolResultForStream('inspect_workspace', {
      content: [{ type: 'text', text: 'x'.repeat(9000) }],
      details: { foo: 'bar' },
    }) as { content?: Array<{ type?: string; text?: string }>; details?: { foo?: string } };

    expect(summarized.content?.[0]?.text?.length ?? 0).toBeLessThanOrEqual(8 * 1024);
    expect(summarized.details?.foo).toBe('bar');
  });

  it('strips preview screenshots and caps preview detail arrays for history', () => {
    const compacted = compactToolResultForHistory('preview', {
      content: [{ type: 'text', text: 'preview ok' }],
      details: {
        ok: true,
        screenshot: `data:image/png;base64,${'x'.repeat(50_000)}`,
        domOutline: 'd'.repeat(10_000),
        consoleErrors: Array.from({ length: 20 }, (_, index) => ({
          level: 'error',
          message: `console ${index}`,
        })),
        assetErrors: Array.from({ length: 20 }, (_, index) => ({
          url: `https://cdn.example/${index}`,
          status: 404,
        })),
        metrics: { nodes: 10, width: 100, height: 100, loadMs: 50 },
      },
    }) as { details?: Record<string, unknown> };

    expect(compacted.details?.['screenshot']).toBe('[stripped for chat history]');
    expect((compacted.details?.['consoleErrors'] as unknown[])?.length).toBe(10);
    expect((compacted.details?.['assetErrors'] as unknown[])?.length).toBe(10);
    expect(String(compacted.details?.['domOutline']).length).toBeLessThan(2500);
  });

  it('compacts done details to a short structured summary', () => {
    const compacted = compactToolResultForHistory('done', {
      content: [{ type: 'text', text: `has_errors\n${'x'.repeat(20_000)}` }],
      details: {
        status: 'has_errors',
        path: 'App.jsx',
        errors: Array.from({ length: 12 }, (_, index) => ({
          message: `error ${index}`,
          source: 'syntax',
          lineno: index + 1,
        })),
        summary: 'repair me',
      },
    }) as { details?: Record<string, unknown>; content?: Array<{ text?: string }> };

    expect(compacted.content?.[0]?.text?.length ?? 0).toBeLessThanOrEqual(8 * 1024);
    expect(compacted.details).toMatchObject({
      status: 'has_errors',
      path: 'App.jsx',
      errorCount: 12,
      summary: 'repair me',
      summarized: true,
    });
    expect((compacted.details?.['errorsPreview'] as unknown[])?.length).toBe(6);
  });

  it('strips inline image and image_url content blocks before persisting tool history', () => {
    const raw = {
      content: [
        { type: 'text', text: 'preview ok: 12 nodes, 0 console errors, 0 asset errors' },
        { type: 'image', mimeType: 'image/jpeg', data: 'A'.repeat(100_000) },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${'B'.repeat(50_000)}` } },
      ],
      details: {
        ok: true,
        path: 'App.jsx',
        viewport: { width: 1280, height: 800 },
        imageSize: { width: 1280, height: 800 },
        screenshot: `data:image/jpeg;base64,${'A'.repeat(100_000)}`,
        consoleErrors: [],
        assetErrors: [],
        metrics: { nodes: 12, width: 1280, height: 800, loadMs: 25 },
      },
    };

    const compacted = compactToolResultForHistory('preview', raw) as {
      content?: Array<{ type?: string; text?: string; data?: string }>;
      details?: Record<string, unknown>;
    };
    expect(compacted.content).toEqual([
      { type: 'text', text: 'preview ok: 12 nodes, 0 console errors, 0 asset errors' },
      { type: 'text', text: '[image/jpeg stripped for chat history]' },
      { type: 'text', text: '[image stripped for chat history]' },
    ]);
    expect(compacted.details?.['path']).toBe('App.jsx');
    expect(compacted.details?.['viewport']).toEqual({ width: 1280, height: 800 });
    expect(JSON.stringify(compacted)).not.toContain('AAAA');
    expect(JSON.stringify(compacted)).not.toContain('BBBB');
  });

  it('redacts read-only virtual reference page bodies before durable history persistence', () => {
    const compacted = compactToolResultForHistory('str_replace_based_edit_tool', {
      content: [{ type: 'text', text: 'CONFIDENTIAL PRD BODY '.repeat(200) }],
      details: {
        command: 'view',
        path: 'references/_extracted/prd.txt',
        result: {
          virtualReference: true,
          numLines: 120,
          viewRange: [1, 25],
          truncated: true,
          sourceLabel: 'prd.docx',
        },
      },
    }) as { content?: Array<{ type?: string; text?: string }> };

    expect(compacted.content).toEqual([
      {
        type: 'text',
        text: 'Viewed read-only extracted reference references/_extracted/prd.txt lines 1-25 of 120 (prd.docx); body omitted from chat history.',
      },
    ]);
    expect(JSON.stringify(compacted)).not.toContain('CONFIDENTIAL PRD BODY');
  });

  it('strips preview filmstrip base64 while retaining compact motionStages metadata', () => {
    const compacted = compactToolResultForHistory('preview', {
      content: [
        { type: 'text', text: 'preview ok: 12 nodes, 1 motion stage (4-frame filmstrip attached)' },
        { type: 'image', mimeType: 'image/jpeg', data: 'SCREENSHOT_B64_DATA' },
        { type: 'image', mimeType: 'image/jpeg', data: 'FILMSTRIP_B64_DATA' },
      ],
      details: {
        ok: true,
        path: 'App.jsx',
        screenshot: 'data:image/jpeg;base64,SCREENSHOT_B64_DATA',
        filmstrip: 'data:image/jpeg;base64,FILMSTRIP_B64_DATA',
        motionStages: [
          {
            stageId: 'poster-visual',
            mode: 'embedded',
            width: 688,
            height: 460,
            fps: 30,
            durationInFrames: 180,
            posterFrame: 90,
          },
        ],
      },
    }) as { details?: Record<string, unknown> };

    expect(compacted.details?.['filmstrip']).toBe('[stripped for chat history]');
    expect(compacted.details?.['motionStages']).toHaveLength(1);
    expect(JSON.stringify(compacted)).not.toContain('SCREENSHOT_B64_DATA');
    expect(JSON.stringify(compacted)).not.toContain('FILMSTRIP_B64_DATA');
  });
});
