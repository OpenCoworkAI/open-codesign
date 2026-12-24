import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Agent, AgentOptions, StreamFn } from '@earendil-works/pi-agent-core';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateViaAgent } from './agent.js';
import {
  buildHarnessEvalReport,
  compareHarnessReports,
  createHarnessRunRecorder,
  formatHarnessComparisonMarkdown,
  formatHarnessEvalMarkdown,
  HARNESS_EVAL_SCENARIOS,
  type HarnessEvalMetrics,
  type HarnessEvalScenario,
} from './harness-eval.js';
import type { PreviewResult } from './tools/preview.js';
import type { TextEditorFsCallbacks } from './tools/text-editor.js';

const native = vi.hoisted(() => ({ stream: vi.fn<StreamFn>(), agents: [] as Agent[] }));

vi.mock('@earendil-works/pi-agent-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@earendil-works/pi-agent-core')>();
  return {
    ...actual,
    Agent: class extends actual.Agent {
      constructor(options: AgentOptions) {
        super({ ...options, streamFn: native.stream });
        native.agents.push(this);
      }
    },
  };
});

type Call = Extract<AssistantMessage['content'][number], { type: 'toolCall' }>;
const call = (name: string, args: Record<string, unknown>, id: string): Call => ({
  type: 'toolCall',
  name,
  arguments: args,
  id,
});

const VALID_DESIGN_MD = `---
version: alpha
name: Eval Fixture System
colors:
  background: "#0B0D12"
  surface: "#151923"
  text: "#F4F6FA"
  accent: "#3B82F6"
typography:
  body:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 400
rounded:
  control: 8px
spacing:
  unit: 8px
---

## Overview

Deterministic fixture tokens.
`;

const SIMPLE_APP = `const TWEAK_DEFAULTS = { accent: "#3B82F6" };
function App() {
  const [annual, setAnnual] = React.useState(true);
  return (
    <main>
      <h1>Developer API Pricing</h1>
      <button type="button" onClick={() => setAnnual(!annual)}>{annual ? "Annual" : "Monthly"}</button>
    </main>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(<App />);`;

const POLISHED_CJK_APP = `function App() {
  const [loading, setLoading] = React.useState(false);
  const [openModal, setOpenModal] = React.useState(false);
  return (
    <main>
      <style>{\`button:hover { opacity: 0.9; } button:focus-visible { outline: 2px solid #3B82F6; }\`}</style>
      <h1>团队日程看板</h1>
      {loading ? <div className="skeleton">加载中</div> : <div className="empty">暂无日程</div>}
      <button type="button" onClick={() => setOpenModal(true)}>查看详情</button>
      {openModal && <div role="dialog" className="modal">详情弹窗</div>}
    </main>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(<App />);`;

const DECK_WITH_CHART_APP = `function App() {
  return (
    <main>
      <section data-slide-id="summary"><h1>Q4 Revenue Summary</h1></section>
      <section data-slide-id="chart">
        <svg viewBox="0 0 320 160" data-pptx-chart='{"type":"bar","series":[{"name":"ARR","values":[12,18,24]}]}'>
          <rect x="20" y="80" width="40" height="60" />
          <rect x="90" y="50" width="40" height="90" />
          <rect x="160" y="20" width="40" height="120" />
        </svg>
      </section>
      <section data-slide-id="roadmap"><h2>2027 Roadmap</h2></section>
    </main>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(<App />);`;

const PREVIEW_OK: PreviewResult = {
  ok: true,
  consoleErrors: [],
  assetErrors: [],
  metrics: { nodes: 12, width: 1280, height: 800, loadMs: 14 },
};

function makeDiskFs(root: string): TextEditorFsCallbacks {
  return {
    view(relPath) {
      const full = join(root, relPath);
      if (!existsSync(full) || !statSync(full).isFile()) return null;
      const content = readFileSync(full, 'utf8');
      return { content, numLines: content.split('\n').length };
    },
    listDir(dir = '.') {
      const target = dir === '.' ? root : join(root, dir);
      if (!existsSync(target) || !statSync(target).isDirectory()) return [];
      return readdirSync(target).sort();
    },
    create(relPath, content) {
      const full = join(root, relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
      return { path: relPath };
    },
    strReplace(relPath, oldStr, newStr) {
      const full = join(root, relPath);
      const current = readFileSync(full, 'utf8');
      if (!current.includes(oldStr)) throw new Error(`Missing target in ${relPath}`);
      writeFileSync(full, current.replace(oldStr, newStr), 'utf8');
      return { path: relPath };
    },
    insert(relPath, line, text) {
      const full = join(root, relPath);
      const lines = readFileSync(full, 'utf8').split('\n');
      lines.splice(Math.max(0, Math.min(line, lines.length)), 0, text);
      writeFileSync(full, lines.join('\n'), 'utf8');
      return { path: relPath };
    },
  };
}

function scriptedBatchesFor(scenario: HarnessEvalScenario): Array<Call[] | string> {
  if (scenario.id === 'existing-workspace-edit') {
    return [
      [call('str_replace_based_edit_tool', { command: 'view', path: 'App.jsx' }, 'view-app')],
      [
        call(
          'str_replace_based_edit_tool',
          {
            command: 'str_replace',
            path: 'App.jsx',
            old_str: '<p>Active view: {tab}</p>',
            new_str: '<p>Active view: {tab} (Filter: All / Paid / Overdue)</p>',
          },
          'edit-app',
        ),
      ],
      [call('preview', { path: 'App.jsx' }, 'preview-1')],
      [call('done', { path: 'App.jsx' }, 'done-1')],
      'Added invoice status filter while preserving DESIGN.md tokens.',
    ];
  }

  const appSource =
    scenario.id === 'cjk-ui-polish'
      ? POLISHED_CJK_APP
      : scenario.id === 'pitch-deck-charts'
        ? DECK_WITH_CHART_APP
        : SIMPLE_APP;

  return [
    [call('set_todos', { items: [{ text: `Build ${scenario.id}`, checked: false }] }, 'todos-1')],
    [
      call(
        'str_replace_based_edit_tool',
        { command: 'create', path: 'DESIGN.md', file_text: VALID_DESIGN_MD },
        'create-design',
      ),
      call(
        'str_replace_based_edit_tool',
        { command: 'create', path: 'App.jsx', file_text: appSource },
        'create-app',
      ),
    ],
    [call('preview', { path: 'App.jsx' }, 'preview-1')],
    [call('done', { path: 'App.jsx' }, 'done-1')],
    `Completed ${scenario.id}.`,
  ];
}

function makeTurnResponse(
  model: Parameters<StreamFn>[0],
  content: AssistantMessage['content'],
  turnNumber: number,
) {
  const stopReason: 'toolUse' | 'stop' = content.some((part) => part.type === 'toolCall')
    ? 'toolUse'
    : 'stop';
  const isFirstTurn = turnNumber === 0;
  const message: AssistantMessage = {
    role: 'assistant',
    api: model.api,
    provider: model.provider,
    model: model.id,
    content,
    timestamp: Date.now(),
    stopReason,
    usage: {
      input: isFirstTurn ? 1200 : 240,
      output: 180,
      cacheRead: isFirstTurn ? 0 : 1100,
      cacheWrite: isFirstTurn ? 1100 : 0,
      totalTokens: isFirstTurn ? 2480 : 1520,
      cost: { input: 0.001, output: 0.002, cacheRead: 0.0001, cacheWrite: 0.0005, total: 0.0036 },
    },
  };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'done', reason: stopReason, message });
  return stream;
}

describe('harness eval deterministic baseline', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    native.stream.mockReset();
    native.agents.length = 0;
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  async function runScenario(scenario: HarnessEvalScenario): Promise<{
    metrics: HarnessEvalMetrics;
    systemPrompts: string[];
  }> {
    const root = mkdtempSync(join(tmpdir(), `codesign-eval-${scenario.id}-`));
    tempDirs.push(root);
    for (const [relPath, content] of Object.entries(scenario.initialFiles ?? {})) {
      const full = join(root, relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
    }

    const batches = scriptedBatchesFor(scenario);
    const recorder = createHarnessRunRecorder();
    const systemPrompts: string[] = [];
    let turnNumber = 0;

    native.stream.mockImplementation((model, context) => {
      if (typeof context.systemPrompt === 'string') {
        systemPrompts.push(context.systemPrompt);
        recorder.recordSystemPrompt(context.systemPrompt);
      }
      const batch = batches.shift();
      if (batch === undefined) throw new Error(`Unexpected extra turn for ${scenario.id}`);
      const content = typeof batch === 'string' ? [{ type: 'text' as const, text: batch }] : batch;
      return makeTurnResponse(model, content, turnNumber++);
    });

    const t0 = Date.now();
    try {
      const output = await generateViaAgent(
        {
          prompt: scenario.prompt,
          history: scenario.history ?? [],
          model: { provider: 'openai', modelId: 'gpt-5' },
          apiKey: 'synthetic-only',
          ...(scenario.projectContext ? { projectContext: scenario.projectContext } : {}),
          ...(scenario.workspaceChangesContext
            ? { workspaceChangesContext: scenario.workspaceChangesContext }
            : {}),
          ...(scenario.attachments ? { attachments: scenario.attachments } : {}),
          ...(scenario.contextWindow ? { contextWindow: scenario.contextWindow } : {}),
          runPreview: async () => PREVIEW_OK,
        },
        {
          fs: makeDiskFs(root),
          runtimeVerify: async () => ({ errors: [], warnings: [] }),
          onEvent: recorder.onEvent,
        },
      );
      return {
        metrics: recorder.finalize({
          scenarioId: scenario.id,
          durationMs: Date.now() - t0,
          output,
        }),
        systemPrompts,
      };
    } catch (error) {
      return {
        metrics: recorder.finalize({
          scenarioId: scenario.id,
          durationMs: Date.now() - t0,
          error,
        }),
        systemPrompts,
      };
    }
  }

  it('passes all 6 canonical harness scenarios with byte-stable system prompt prefixes and accurate cache telemetry', async () => {
    const results: HarnessEvalMetrics[] = [];
    const promptByScenario = new Map<string, string>();

    for (const scenario of HARNESS_EVAL_SCENARIOS) {
      const { metrics, systemPrompts } = await runScenario(scenario);
      results.push(metrics);
      expect(metrics.ok, `${scenario.id}: ${metrics.error ?? 'failed'}`).toBe(true);
      expect(metrics.donePassed, `${scenario.id} donePassed`).toBe(true);
      expect(metrics.previewCalls, `${scenario.id} previewCalls`).toBe(1);
      expect(metrics.doneAttempts, `${scenario.id} doneAttempts`).toBe(1);
      expect(metrics.systemPromptStable, `${scenario.id} KV prefix stability`).toBe(true);
      expect(metrics.cacheReadTokens, `${scenario.id} cacheReadTokens`).toBeGreaterThan(0);
      expect(metrics.cacheHitRate, `${scenario.id} cacheHitRate`).toBeGreaterThan(0.5);
      expect(metrics.costUsd, `${scenario.id} costUsd`).toBeGreaterThan(0);
      expect(metrics.artifactBytes, `${scenario.id} artifactBytes`).toBeGreaterThan(0);
      expect(systemPrompts.length).toBe(metrics.turns);
      const firstPrompt = systemPrompts[0];
      expect(firstPrompt).toBeDefined();
      if (firstPrompt !== undefined) promptByScenario.set(scenario.id, firstPrompt);
    }

    // Two distinct fresh prompts with the same project context must share an identical
    // static system prompt prefix so provider KV caches are reusable across runs.
    expect(promptByScenario.get('single-card-fresh')).toBe(
      promptByScenario.get('multi-screen-saas'),
    );
    expect(promptByScenario.get('single-card-fresh')).toBe(
      promptByScenario.get('pitch-deck-charts'),
    );

    const report = buildHarnessEvalReport({
      mode: 'deterministic',
      provider: 'openai',
      modelId: 'gpt-5',
      results,
    });
    expect(report.summary.passed).toBe(HARNESS_EVAL_SCENARIOS.length);
    expect(report.summary.allSystemPromptsStable).toBe(true);
    expect(report.summary.avgCacheHitRate).toBeGreaterThan(0.5);

    const markdown = formatHarnessEvalMarkdown(report);
    expect(markdown).toContain('# Harness Eval Report (deterministic)');
    expect(markdown).toContain('`single-card-fresh`');
    expect(markdown).toContain('`large-attachment-overflow`');
  });

  it('detects status and KV-prefix regressions when comparing baseline and candidate reports', () => {
    const baseMetrics: HarnessEvalMetrics = {
      scenarioId: 'single-card-fresh',
      ok: true,
      turns: 5,
      toolCalls: 5,
      toolCallsByName: { set_todos: 1, str_replace_based_edit_tool: 2, preview: 1, done: 1 },
      previewCalls: 1,
      doneAttempts: 1,
      donePassed: true,
      systemPromptStable: true,
      systemPromptChars: 12_000,
      inputTokens: 2160,
      outputTokens: 900,
      cacheReadTokens: 4400,
      cacheWriteTokens: 1100,
      cacheHitRate: 0.574,
      costUsd: 0.018,
      durationMs: 40,
      warningCount: 0,
      warnings: [],
      artifactBytes: 420,
    };
    const baseline = buildHarnessEvalReport({
      mode: 'deterministic',
      provider: 'openai',
      modelId: 'gpt-5',
      results: [baseMetrics],
      createdAt: '2026-12-24T00:00:00.000Z',
    });
    const candidate = buildHarnessEvalReport({
      mode: 'deterministic',
      provider: 'openai',
      modelId: 'gpt-5',
      results: [
        {
          ...baseMetrics,
          turns: 4,
          toolCalls: 4,
          cacheHitRate: 0.71,
          costUsd: 0.014,
          systemPromptStable: false,
        },
      ],
      createdAt: '2026-12-24T01:00:00.000Z',
    });

    const comparison = compareHarnessReports(baseline, candidate);
    expect(comparison.hasRegressions).toBe(true);
    expect(comparison.summary.turnsDelta).toBe(-1);
    expect(comparison.summary.toolCallsDelta).toBe(-1);
    expect(comparison.deltas[0]?.prefixRegressed).toBe(true);
    expect(comparison.deltas[0]?.cacheHitRateDelta).toBe(0.136);

    const diffMarkdown = formatHarnessComparisonMarkdown(comparison);
    expect(diffMarkdown).toContain('Regressions detected: **YES**');
    expect(diffMarkdown).toContain('REGRESSED');
    expect(diffMarkdown).toContain('+13.6%');
  });

  it('records systemPromptChars from host telemetry without fabricating per-turn stability', () => {
    const recorder = createHarnessRunRecorder();
    recorder.recordSystemPromptChars(14_200);
    const metrics = recorder.finalize({
      scenarioId: 'single-card-fresh',
      durationMs: 120,
      artifactDir: '/tmp/eval/artifacts/single-card-fresh',
    });
    expect(metrics.systemPromptChars).toBe(14_200);
    expect(metrics.systemPromptStable).toBeNull();
    expect(metrics.artifactDir).toBe('/tmp/eval/artifacts/single-card-fresh');
  });
});
