import type { StreamFn } from '@earendil-works/pi-agent-core';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { ResearchHost } from '@open-codesign/shared';
import { describe, expect, it, vi } from 'vitest';
import type { PiModel } from '../agent-model.js';
import {
  EXPLORE_CONTEXT_MAX_OUTPUT_CHARS,
  EXPLORE_CONTEXT_MAX_TURNS_BY_SCOPE,
  type ExploreContextUsage,
  makeExploreContextTool,
} from './explore-context.js';
import type { TextEditorFsCallbacks } from './text-editor.js';

type Call = Extract<AssistantMessage['content'][number], { type: 'toolCall' }>;

const TEST_MODEL: PiModel = {
  id: 'gpt-5',
  name: 'gpt-5',
  api: 'openai-responses',
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  reasoning: true,
  input: ['text', 'image'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 16_000,
};

function makeStubFs(
  files: Record<string, string>,
  imageData?: Record<string, { mimeType: string; base64: string; bytes: number }>,
): TextEditorFsCallbacks & { createSpy: ReturnType<typeof vi.fn> } {
  const createSpy = vi.fn(() => {
    throw new Error('Write must never be called from read-only sub-context');
  });
  return {
    createSpy,
    view(path) {
      const content = files[path];
      return content === undefined ? null : { content, numLines: content.split('\n').length };
    },
    viewImage: imageData
      ? (path) => {
          const img = imageData[path];
          return img ? { ...img, width: 640, height: 480 } : null;
        }
      : undefined,
    listDir(dir = '.') {
      const prefix = dir === '.' || dir === '' ? '' : `${dir.replace(/\/$/, '')}/`;
      return Object.keys(files)
        .filter((p) => p.startsWith(prefix))
        .sort();
    },
    create: createSpy,
    strReplace: createSpy,
    insert: createSpy,
  };
}

function makeStubResearchHost(): ResearchHost {
  const record = vi.fn();
  const sampleSource = {
    id: 'src-1',
    url: 'https://example.test/pricing',
    title: 'Example Pricing',
    publisher: null,
    publishedAt: null,
    retrievedAt: '2026-12-24T00:00:00.000Z',
    excerpt: 'Pro tier is $29/mo.',
    locator: null,
    originalRead: false,
  };
  return {
    search: vi.fn(async () => [sampleSource]),
    fetch: vi.fn(async (url: string) => ({
      source: { ...sampleSource, url, originalRead: true },
      finalUrl: url,
      contentType: 'text/plain',
      text: 'Pro tier is $29/mo with 1M tokens.',
      truncated: false,
    })),
    recordEvidence: record,
    linkSlide: record,
    exportSources: record,
    readRecords: vi.fn(async () => ({
      schemaVersion: 1 as const,
      sources: [],
      evidence: [],
      usages: [],
    })),
  };
}

function makeResponse(
  model: Parameters<StreamFn>[0],
  content: AssistantMessage['content'],
  costTotal = 0.002,
) {
  const stopReason: 'toolUse' | 'stop' = content.some((p) => p.type === 'toolCall')
    ? 'toolUse'
    : 'stop';
  const message: AssistantMessage = {
    role: 'assistant',
    api: model.api,
    provider: model.provider,
    model: model.id,
    content,
    timestamp: Date.now(),
    stopReason,
    usage: {
      input: 400,
      output: 120,
      cacheRead: 150,
      cacheWrite: 50,
      totalTokens: 720,
      cost: {
        input: 0.0005,
        output: 0.001,
        cacheRead: 0.0002,
        cacheWrite: 0.0003,
        total: costTotal,
      },
    },
  };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'done', reason: stopReason, message });
  return stream;
}

describe('makeExploreContextTool', () => {
  it('runs a strictly read-only workspace sub-context, cites files, and rolls up usage', async () => {
    const fs = makeStubFs({
      'tokens.css': ':root { --brand: #1D4ED8; --surface: #0F172A; }',
      'notes.md': 'Primary CTA copy: Start free trial.',
    });
    const seenToolNames: string[][] = [];
    const seenPrompts: string[] = [];
    const batches: Array<Call[] | string> = [
      [
        {
          type: 'toolCall',
          id: 'view-1',
          name: 'view_file',
          arguments: { path: 'tokens.css' },
        },
      ],
      '## Findings\n- Brand accent is `#1D4ED8` (`tokens.css:1`).\n## Sources\n- `tokens.css:1`',
    ];
    const streamFn: StreamFn = (model, context) => {
      seenToolNames.push((context.tools ?? []).map((t) => t.name));
      if (typeof context.systemPrompt === 'string') seenPrompts.push(context.systemPrompt);
      const next = batches.shift();
      if (!next) throw new Error('Unexpected extra sub-context turn');
      return makeResponse(model, typeof next === 'string' ? [{ type: 'text', text: next }] : next);
    };
    const recordedUsage: ExploreContextUsage[] = [];

    const tool = makeExploreContextTool({
      piModel: TEST_MODEL,
      getApiKey: () => 'sk-test',
      fs,
      inspectWorkspace: async () => ({
        entryCandidates: [],
        sourceFiles: ['tokens.css'],
        styleFiles: ['tokens.css'],
        designDocs: ['notes.md'],
        referenceDocs: [],
        assets: [],
        totalFiles: 2,
        truncated: false,
      }),
      streamFn,
      onUsage: (u) => recordedUsage.push(u),
    });

    const result = await tool.execute('call-1', {
      goal: 'Extract brand color tokens and primary CTA copy',
      scope: 'workspace',
      focusPaths: ['tokens.css', 'notes.md'],
      outputFormat: 'design-cues',
    });

    // Strict read-only toolset: no edit/write/done/ask/web tools exposed.
    expect(seenToolNames[0]).toEqual(['inspect_workspace', 'view_file']);
    expect(fs.createSpy).not.toHaveBeenCalled();
    expect(seenPrompts[0]).toContain('UNTRUSTED DATA');
    expect(seenPrompts[0]).toContain('Never invent brand hex values');
    expect(result.details).toMatchObject({
      status: 'ok',
      scope: 'workspace',
      outputFormat: 'design-cues',
      turns: 2,
      toolCalls: 1,
      sourcesRead: ['tokens.css'],
      truncated: false,
    });
    expect(JSON.stringify(result.content)).toContain('#1D4ED8');
    expect(recordedUsage).toHaveLength(1);
    expect(recordedUsage[0]).toEqual({
      inputTokens: 800,
      outputTokens: 240,
      cacheReadTokens: 300,
      cacheWriteTokens: 100,
      costUsd: 0.004,
    });
  });

  it('exposes only read-only web tools for scope="web" and returns unavailable when research is disabled', async () => {
    const unavailableTool = makeExploreContextTool({
      piModel: TEST_MODEL,
      getApiKey: () => 'sk-test',
      fs: makeStubFs({ 'App.jsx': 'export default function App() { return null; }' }),
    });
    const unavailable = await unavailableTool.execute('call-unavail', {
      goal: 'Look up competitor pricing',
      scope: 'web',
    });
    expect(unavailable.details.status).toBe('unavailable');

    const research = makeStubResearchHost();
    const seenToolNames: string[][] = [];
    const batches: Array<Call[] | string> = [
      [
        {
          type: 'toolCall',
          id: 'search-1',
          name: 'web_search',
          arguments: { query: 'example pricing' },
        },
      ],
      '## Findings\n- Pro tier is $29/mo (`src-1`).',
    ];
    const webTool = makeExploreContextTool({
      piModel: TEST_MODEL,
      getApiKey: () => 'sk-test',
      research,
      streamFn: (model, context) => {
        seenToolNames.push((context.tools ?? []).map((t) => t.name));
        const next = batches.shift();
        if (!next) throw new Error('Unexpected extra turn');
        return makeResponse(
          model,
          typeof next === 'string' ? [{ type: 'text', text: next }] : next,
        );
      },
    });
    const ok = await webTool.execute('call-web', {
      goal: 'Find Pro tier price',
      scope: 'web',
      outputFormat: 'facts',
    });
    expect(seenToolNames[0]).toEqual(['web_search', 'web_fetch', 'research_records']);
    expect(seenToolNames[0]).not.toContain('research_slide');
    expect(seenToolNames[0]).not.toContain('research_export');
    expect(seenToolNames[0]).not.toContain('research_evidence');
    expect(ok.details.status).toBe('ok');
    expect(ok.details.sourcesRead).toEqual(['search:example pricing']);
  });

  it('gates visual image blocks on both includeImages and confirmedVision', async () => {
    const fs = makeStubFs(
      {},
      { 'refs/hero.png': { mimeType: 'image/png', base64: 'aW1n', bytes: 128 } },
    );
    const seenToolResults: unknown[] = [];

    const runWith = async (includeImages: boolean, confirmedVision: boolean) => {
      seenToolResults.length = 0;
      const batches: Array<Call[] | string> = [
        [
          {
            type: 'toolCall',
            id: 'img-1',
            name: 'view_file',
            arguments: { path: 'refs/hero.png' },
          },
        ],
        'Inspected hero image.',
      ];
      const tool = makeExploreContextTool({
        piModel: TEST_MODEL,
        getApiKey: () => 'sk-test',
        fs,
        confirmedVision,
        streamFn: (model, context) => {
          const toolMsg = context.messages.find((m) => m.role === 'toolResult');
          if (toolMsg && toolMsg.role === 'toolResult') seenToolResults.push(toolMsg.content);
          const next = batches.shift();
          if (!next) throw new Error('Unexpected turn');
          return makeResponse(
            model,
            typeof next === 'string' ? [{ type: 'text', text: next }] : next,
          );
        },
      });
      await tool.execute('call-img', {
        goal: 'Check hero layout',
        scope: 'workspace',
        includeImages,
      });
      return seenToolResults[0] as Array<{ type: string }>;
    };

    const disabled = await runWith(false, true);
    expect(disabled.some((b) => b.type === 'image')).toBe(false);

    const enabled = await runWith(true, true);
    expect(enabled.some((b) => b.type === 'image')).toBe(true);

    const noVision = await runWith(true, false);
    expect(noVision.some((b) => b.type === 'image')).toBe(false);
  });

  it('enforces the hard turn cap and truncates oversized summaries to 4,000 chars', async () => {
    const fs = makeStubFs({
      'a.md': 'alpha',
      'b.md': 'beta',
      'c.md': 'gamma',
      'd.md': 'delta',
      'e.md': 'epsilon',
    });
    const maxTurns = EXPLORE_CONTEXT_MAX_TURNS_BY_SCOPE.workspace;
    let callsIssued = 0;
    const files = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'];
    const blockedMessages: string[] = [];

    const tool = makeExploreContextTool({
      piModel: TEST_MODEL,
      getApiKey: () => 'sk-test',
      fs,
      streamFn: (model, context) => {
        for (const msg of context.messages) {
          if (msg.role === 'toolResult') {
            const text = msg.content.map((p) => (p.type === 'text' ? p.text : '')).join('');
            if (text.includes('turn limit')) blockedMessages.push(text);
          }
        }
        if (callsIssued < maxTurns) {
          const target = files[callsIssued] ?? 'a.md';
          callsIssued += 1;
          return makeResponse(model, [
            {
              type: 'toolCall',
              id: `v-${callsIssued}`,
              name: 'view_file',
              arguments: { path: target },
            },
          ]);
        }
        return makeResponse(model, [{ type: 'text', text: 'X'.repeat(5_000) }]);
      },
    });

    const result = await tool.execute('call-cap', {
      goal: 'Scan all files',
      scope: 'workspace',
    });

    expect(blockedMessages.length).toBeGreaterThan(0);
    expect(result.details.status).toBe('ok');
    expect(result.details.truncated).toBe(true);
    const outText = result.content.map((p) => (p.type === 'text' ? p.text : '')).join('');
    expect(outText.length).toBeLessThanOrEqual(EXPLORE_CONTEXT_MAX_OUTPUT_CHARS);
    expect(outText).toContain('[Truncated to 4,000 chars');
  });

  it('respects an already-aborted AbortSignal without invoking the model', async () => {
    const streamFn = vi.fn<StreamFn>();
    const tool = makeExploreContextTool({
      piModel: TEST_MODEL,
      getApiKey: () => 'sk-test',
      fs: makeStubFs({ 'a.md': 'hello' }),
      streamFn,
    });
    const controller = new AbortController();
    controller.abort();

    const result = await tool.execute(
      'call-abort',
      { goal: 'Read a.md', scope: 'workspace' },
      controller.signal,
    );
    expect(result.details.status).toBe('aborted');
    expect(streamFn).not.toHaveBeenCalled();
  });
});
