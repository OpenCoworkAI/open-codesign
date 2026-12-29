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
import { estimateMessageTokens, estimateTextTokens } from './token-estimate.js';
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
  if (scenario.id === 'high-noise-exploration') {
    return [
      [
        call(
          'explore_context',
          {
            goal: 'Extract brand colors, pricing tiers, and key workflow rules from references/',
            scope: 'workspace',
            focusPaths: [
              'references/brand-notes.md',
              'references/pricing-tiers.md',
              'references/release-archive.md',
            ],
            outputFormat: 'design-cues',
          },
          'explore-1',
        ),
      ],
      [
        call(
          'str_replace_based_edit_tool',
          { command: 'create', path: 'DESIGN.md', file_text: VALID_DESIGN_MD },
          'create-design',
        ),
        call(
          'str_replace_based_edit_tool',
          { command: 'create', path: 'App.jsx', file_text: SIMPLE_APP },
          'create-app',
        ),
      ],
      [call('preview', { path: 'App.jsx' }, 'preview-1')],
      [call('done', { path: 'App.jsx' }, 'done-1')],
      'Synthesized workspace references via explore_context and built the release overview.',
    ];
  }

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
  isSubcontext = false,
) {
  const stopReason: 'toolUse' | 'stop' = content.some((part) => part.type === 'toolCall')
    ? 'toolUse'
    : 'stop';
  const isFirstTurn = turnNumber === 0;
  const baseInput = isSubcontext ? (isFirstTurn ? 320 : 80) : isFirstTurn ? 1200 : 240;
  const baseCache = isSubcontext ? 260 : 1100;
  const costTotal = isSubcontext ? 0.0012 : 0.0036;
  const message: AssistantMessage = {
    role: 'assistant',
    api: model.api,
    provider: model.provider,
    model: model.id,
    content,
    timestamp: Date.now(),
    stopReason,
    usage: {
      input: baseInput,
      output: isSubcontext ? 90 : 180,
      cacheRead: isFirstTurn ? 0 : baseCache,
      cacheWrite: isFirstTurn ? baseCache : 0,
      totalTokens: baseInput + baseCache + (isSubcontext ? 90 : 180),
      cost: {
        input: 0.001,
        output: 0.002,
        cacheRead: 0.0001,
        cacheWrite: 0.0005,
        total: costTotal,
      },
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
    lastParentSerializedMessages: string;
  }> {
    const root = mkdtempSync(join(tmpdir(), `codesign-eval-${scenario.id}-`));
    tempDirs.push(root);
    for (const [relPath, content] of Object.entries(scenario.initialFiles ?? {})) {
      const full = join(root, relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
    }

    const batches = scriptedBatchesFor(scenario);
    const subBatches: Array<Call[] | string> =
      scenario.id === 'high-noise-exploration'
        ? [
            [
              call('view_file', { path: 'references/brand-notes.md' }, 'sub-view-1'),
              call('view_file', { path: 'references/pricing-tiers.md' }, 'sub-view-2'),
            ],
            '## Findings\n- Accent `#2563EB`, ink `#0F172A` (`references/brand-notes.md:1`).\n- Tiers: Starter $0, Pro $29, Enterprise Custom (`references/pricing-tiers.md:1`).',
          ]
        : [];
    const recorder = createHarnessRunRecorder();
    const systemPrompts: string[] = [];
    let lastParentSerializedMessages = '';
    let turnNumber = 0;
    let subTurnNumber = 0;

    native.stream.mockImplementation((model, context) => {
      const isSubcontext =
        typeof context.systemPrompt === 'string' &&
        context.systemPrompt.includes('isolated, strictly read-only exploration sub-context');
      if (isSubcontext) {
        const subBatch = subBatches.shift();
        if (subBatch === undefined)
          throw new Error(`Unexpected extra sub-context turn for ${scenario.id}`);
        const content =
          typeof subBatch === 'string' ? [{ type: 'text' as const, text: subBatch }] : subBatch;
        return makeTurnResponse(model, content, subTurnNumber++, true);
      }
      if (typeof context.systemPrompt === 'string') {
        systemPrompts.push(context.systemPrompt);
        recorder.recordSystemPrompt(context.systemPrompt);
      }
      lastParentSerializedMessages = JSON.stringify(context.messages);
      const batch = batches.shift();
      if (batch === undefined) throw new Error(`Unexpected extra turn for ${scenario.id}`);
      const content = typeof batch === 'string' ? [{ type: 'text' as const, text: batch }] : batch;
      return makeTurnResponse(model, content, turnNumber++, false);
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
        lastParentSerializedMessages,
      };
    } catch (error) {
      return {
        metrics: recorder.finalize({
          scenarioId: scenario.id,
          durationMs: Date.now() - t0,
          error,
        }),
        systemPrompts,
        lastParentSerializedMessages,
      };
    }
  }

  it('passes all 7 canonical harness scenarios with byte-stable system prompt prefixes and accurate cache telemetry', async () => {
    const results: HarnessEvalMetrics[] = [];
    const promptByScenario = new Map<string, string>();
    const parentMessagesByScenario = new Map<string, string>();

    for (const scenario of HARNESS_EVAL_SCENARIOS) {
      const { metrics, systemPrompts, lastParentSerializedMessages } = await runScenario(scenario);
      results.push(metrics);
      parentMessagesByScenario.set(scenario.id, lastParentSerializedMessages);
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
    expect(markdown).toContain('`high-noise-exploration`');

    const explorationResult = results.find((r) => r.scenarioId === 'high-noise-exploration');
    expect(explorationResult?.toolCallsByName['explore_context']).toBe(1);
    // Parent (5 turns * $0.0036) + sub-context (2 turns * $0.0012) = $0.0204 rolled up transparently.
    expect(explorationResult?.costUsd).toBeCloseTo(0.0204, 6);
    // Raw reference archive contents stay isolated in the sub-context, never bloating parent messages.
    expect(parentMessagesByScenario.get('high-noise-exploration')).not.toContain(
      '## Section 40: Telemetry & Workflow Rules',
    );
    expect(parentMessagesByScenario.get('high-noise-exploration')).toContain('#2563EB');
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

  it('A/B compares high-noise exploration with vs without explore_context using real token estimates', async () => {
    const foundScenario = HARNESS_EVAL_SCENARIOS.find((s) => s.id === 'high-noise-exploration');
    if (!foundScenario) throw new Error('expected high-noise-exploration scenario');
    const scenario = foundScenario;

    // Realistic Sonnet-class pricing ($/token) for apples-to-apples prefix-cache accounting.
    const PRICE_INPUT = 3 / 1_000_000;
    const PRICE_CACHE_READ = 0.3 / 1_000_000;
    const PRICE_CACHE_WRITE = 3.75 / 1_000_000;
    const PRICE_OUTPUT = 15 / 1_000_000;

    async function runArm(mode: 'without-subagent' | 'with-subagent') {
      const root = mkdtempSync(join(tmpdir(), `codesign-eval-ab-${mode}-`));
      tempDirs.push(root);
      for (const [relPath, content] of Object.entries(scenario.initialFiles ?? {})) {
        const full = join(root, relPath);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, content, 'utf8');
      }

      const parentBatches: Array<Call[] | string> =
        mode === 'without-subagent'
          ? [
              [
                call(
                  'str_replace_based_edit_tool',
                  { command: 'view', path: 'references/brand-notes.md' },
                  'v1',
                ),
                call(
                  'str_replace_based_edit_tool',
                  { command: 'view', path: 'references/pricing-tiers.md' },
                  'v2',
                ),
                call(
                  'str_replace_based_edit_tool',
                  { command: 'view', path: 'references/release-archive.md' },
                  'v3',
                ),
              ],
              [
                call(
                  'str_replace_based_edit_tool',
                  { command: 'create', path: 'DESIGN.md', file_text: VALID_DESIGN_MD },
                  'c1',
                ),
                call(
                  'str_replace_based_edit_tool',
                  { command: 'create', path: 'App.jsx', file_text: SIMPLE_APP },
                  'c2',
                ),
              ],
              [call('preview', { path: 'App.jsx' }, 'p1')],
              [
                call(
                  'str_replace_based_edit_tool',
                  {
                    command: 'str_replace',
                    path: 'App.jsx',
                    old_str: 'Developer API Pricing',
                    new_str: 'Release Overview & Pricing',
                  },
                  'e1',
                ),
              ],
              [call('preview', { path: 'App.jsx' }, 'p2')],
              [call('done', { path: 'App.jsx' }, 'd1')],
              'Built the release overview page from workspace references.',
            ]
          : [
              [
                call(
                  'explore_context',
                  {
                    goal: 'Extract brand tokens, pricing tiers, and key workflow rules from references/',
                    scope: 'workspace',
                    focusPaths: [
                      'references/brand-notes.md',
                      'references/pricing-tiers.md',
                      'references/release-archive.md',
                    ],
                    outputFormat: 'design-cues',
                  },
                  'exp1',
                ),
              ],
              [
                call(
                  'str_replace_based_edit_tool',
                  { command: 'create', path: 'DESIGN.md', file_text: VALID_DESIGN_MD },
                  'c1',
                ),
                call(
                  'str_replace_based_edit_tool',
                  { command: 'create', path: 'App.jsx', file_text: SIMPLE_APP },
                  'c2',
                ),
              ],
              [call('preview', { path: 'App.jsx' }, 'p1')],
              [
                call(
                  'str_replace_based_edit_tool',
                  {
                    command: 'str_replace',
                    path: 'App.jsx',
                    old_str: 'Developer API Pricing',
                    new_str: 'Release Overview & Pricing',
                  },
                  'e1',
                ),
              ],
              [call('preview', { path: 'App.jsx' }, 'p2')],
              [call('done', { path: 'App.jsx' }, 'd1')],
              'Built the release overview page from explore_context cues.',
            ];

      const subBatches: Array<Call[] | string> =
        mode === 'with-subagent'
          ? [
              [
                call('view_file', { path: 'references/brand-notes.md' }, 'sv1'),
                call('view_file', { path: 'references/pricing-tiers.md' }, 'sv2'),
                call('view_file', { path: 'references/release-archive.md' }, 'sv3'),
              ],
              '## Findings\n- Brand accent `#2563EB`, neutral ink `#0F172A`, avoid neon gradients & emoji icons (`references/brand-notes.md:1`).\n- Pricing tiers: Starter $0/mo (5k calls), Pro $29/mo (250k calls), Enterprise Custom SLA (`references/pricing-tiers.md:1`).\n- Workflow rules: keyboard navigation, focus rings, zero horizontal overflow, empty/loading/error states (`references/release-archive.md:1-120`).',
            ]
          : [];

      const recorder = createHarnessRunRecorder();
      let prevParentPrefixTokens = 0;
      let prevSubPrefixTokens = 0;
      let peakParentMsgTokens = 0;
      let peakParentMsgChars = 0;
      let totalParentContextTokens = 0;
      let totalSubContextTokens = 0;

      native.stream.mockImplementation((model, context) => {
        const isSub =
          typeof context.systemPrompt === 'string' &&
          context.systemPrompt.includes('isolated, strictly read-only exploration sub-context');
        const sysTokens = estimateTextTokens(context.systemPrompt ?? '');
        const msgTokens = context.messages.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
        const totalPromptTokens = sysTokens + msgTokens;

        if (!isSub) {
          if (typeof context.systemPrompt === 'string') {
            recorder.recordSystemPrompt(context.systemPrompt);
          }
          peakParentMsgTokens = Math.max(peakParentMsgTokens, msgTokens);
          peakParentMsgChars = Math.max(
            peakParentMsgChars,
            JSON.stringify(context.messages).length,
          );
          totalParentContextTokens += totalPromptTokens;
        } else {
          totalSubContextTokens += totalPromptTokens;
        }

        const prevPrefix = isSub ? prevSubPrefixTokens : prevParentPrefixTokens;
        const cacheRead = prevPrefix;
        const deltaTokens = Math.max(0, totalPromptTokens - prevPrefix);
        const cacheWrite = prevPrefix === 0 ? totalPromptTokens : 0;
        const uncachedInput = prevPrefix === 0 ? 0 : deltaTokens;
        if (isSub) prevSubPrefixTokens = totalPromptTokens;
        else prevParentPrefixTokens = totalPromptTokens;

        const batch = isSub ? subBatches.shift() : parentBatches.shift();
        if (batch === undefined) throw new Error(`Unexpected extra turn in ${mode} (sub=${isSub})`);
        const content =
          typeof batch === 'string' ? [{ type: 'text' as const, text: batch }] : batch;
        const stopReason: 'toolUse' | 'stop' = content.some((p) => p.type === 'toolCall')
          ? 'toolUse'
          : 'stop';
        const outputTokens = estimateTextTokens(JSON.stringify(content));
        const costTotal =
          uncachedInput * PRICE_INPUT +
          cacheRead * PRICE_CACHE_READ +
          cacheWrite * PRICE_CACHE_WRITE +
          outputTokens * PRICE_OUTPUT;

        const message: AssistantMessage = {
          role: 'assistant',
          api: model.api,
          provider: model.provider,
          model: model.id,
          content,
          timestamp: Date.now(),
          stopReason,
          usage: {
            input: uncachedInput,
            output: outputTokens,
            cacheRead,
            cacheWrite,
            totalTokens: uncachedInput + cacheRead + cacheWrite + outputTokens,
            cost: {
              input: uncachedInput * PRICE_INPUT,
              output: outputTokens * PRICE_OUTPUT,
              cacheRead: cacheRead * PRICE_CACHE_READ,
              cacheWrite: cacheWrite * PRICE_CACHE_WRITE,
              total: costTotal,
            },
          },
        };
        const stream = createAssistantMessageEventStream();
        stream.push({ type: 'done', reason: stopReason, message });
        return stream;
      });

      const t0 = Date.now();
      const output = await generateViaAgent(
        {
          prompt: scenario.prompt,
          history: [],
          model: { provider: 'openai', modelId: 'gpt-5' },
          apiKey: 'synthetic-only',
          runPreview: async () => PREVIEW_OK,
        },
        {
          fs: makeDiskFs(root),
          runtimeVerify: async () => ({ errors: [], warnings: [] }),
          onEvent: recorder.onEvent,
        },
      );
      const metrics = recorder.finalize({
        scenarioId: scenario.id,
        durationMs: Date.now() - t0,
        output,
      });
      return {
        metrics,
        peakParentMsgTokens,
        peakParentMsgChars,
        totalParentContextTokens,
        totalSubContextTokens,
      };
    }

    const baselineArm = await runArm('without-subagent');
    const candidateArm = await runArm('with-subagent');

    const baseReport = buildHarnessEvalReport({
      mode: 'deterministic',
      provider: 'openai',
      modelId: 'gpt-5',
      results: [baselineArm.metrics],
      createdAt: '2026-12-24T00:00:00.000Z',
    });
    const candReport = buildHarnessEvalReport({
      mode: 'deterministic',
      provider: 'openai',
      modelId: 'gpt-5',
      results: [candidateArm.metrics],
      createdAt: '2026-12-24T00:01:00.000Z',
    });
    const comparison = compareHarnessReports(baseReport, candReport);

    expect(comparison.hasRegressions).toBe(false);
    // Peak parent message payload drops dramatically when noisy reference files stay in sub-context.
    expect(candidateArm.peakParentMsgTokens).toBeLessThan(baselineArm.peakParentMsgTokens * 0.5);
    expect(candidateArm.peakParentMsgChars).toBeLessThan(baselineArm.peakParentMsgChars * 0.5);
    // Even after counting the sub-context's own context tokens, total processed context tokens shrink.
    expect(candidateArm.totalParentContextTokens + candidateArm.totalSubContextTokens).toBeLessThan(
      baselineArm.totalParentContextTokens,
    );
    // Parent tool call count drops (1 explore_context call replaces 3 noisy view calls).
    expect(comparison.summary.toolCallsDelta).toBeLessThan(0);
  });
});
