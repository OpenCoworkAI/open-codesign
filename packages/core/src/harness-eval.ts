/**
 * Minimal Harness Eval baseline definitions, run telemetry recorder, Markdown
 * report renderer, and baseline-vs-candidate delta comparator.
 *
 * Exposed via the dedicated `@open-codesign/core/harness-eval` subpath so the
 * main `@open-codesign/core` runtime entrypoint stays lean.
 */

import type { AgentEvent } from '@earendil-works/pi-agent-core';
import { type ChatMessage, usageCacheHitRate } from '@open-codesign/shared';
import type { GenerateInput, GenerateOutput } from './index.js';
import type { DoneDetails } from './tools/done.js';

export interface HarnessEvalScenario {
  id: string;
  title: string;
  category:
    | 'fresh-simple'
    | 'fresh-multi-screen'
    | 'existing-edit'
    | 'cjk-polish'
    | 'deck-charts'
    | 'context-pressure'
    | 'subcontext-exploration';
  prompt: string;
  history?: ChatMessage[];
  initialFiles?: Record<string, string>;
  projectContext?: GenerateInput['projectContext'];
  workspaceChangesContext?: string;
  attachments?: GenerateInput['attachments'];
  /** Optional synthetic context window override to exercise budget pressure. */
  contextWindow?: number;
}

const SAMPLE_DESIGN_MD = `---
version: alpha
name: Eval Design System
colors:
  background: "#0B0D12"
  surface: "#151923"
  text: "#F4F6FA"
  muted: "#94A3B8"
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

Clean, structured product interface tokens for harness regression evaluation.
`;

const EXISTING_APP_JSX = `const TWEAK_DEFAULTS = {
  accent: "#3B82F6",
  density: "comfortable"
};

function App() {
  const [tab, setTab] = React.useState("overview");
  return (
    <main style={{ padding: 24, fontFamily: "Inter, sans-serif" }}>
      <h1>Workspace Billing</h1>
      <button type="button" onClick={() => setTab("invoices")}>Invoices</button>
      <p>Active view: {tab}</p>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
`;

function buildLargeReferenceExcerpt(): string {
  const sections: string[] = ['# Product Specification Archive'];
  for (let i = 1; i <= 40; i += 1) {
    sections.push(
      `## Section ${i}: Telemetry & Workflow Rules`,
      `Requirement ${i}.1: Preserve predictable keyboard navigation, visible focus rings, and zero horizontal overflow across viewports.`,
      `Requirement ${i}.2: Keep primary actions grounded in domain data records with explicit empty, loading, and error recovery states.`,
    );
  }
  return sections.join('\n\n');
}

export const HARNESS_EVAL_SCENARIOS: readonly HarnessEvalScenario[] = [
  {
    id: 'single-card-fresh',
    title: 'Fresh single-screen pricing card',
    category: 'fresh-simple',
    prompt:
      'Design a clean single-screen developer API pricing comparison card with monthly/annual billing toggle and highlighted Pro tier.',
  },
  {
    id: 'multi-screen-saas',
    title: 'Fresh multi-screen SaaS workspace with DESIGN.md',
    category: 'fresh-multi-screen',
    prompt:
      'Design a compact issue-tracking SaaS workspace with sidebar navigation, filterable issue list, detail drawer, DESIGN.md tokens, and theme tweaks.',
  },
  {
    id: 'existing-workspace-edit',
    title: 'Incremental edit on existing App.jsx + workspace delta',
    category: 'existing-edit',
    prompt:
      'Add a downloadable invoice status filter (All / Paid / Overdue) to the existing billing screen while preserving the current visual tokens.',
    history: [
      { role: 'user', content: 'Build a workspace billing page with overview and invoices tabs.' },
      { role: 'assistant', content: 'Created the initial billing screen in App.jsx.' },
    ],
    initialFiles: {
      'App.jsx': EXISTING_APP_JSX,
      'DESIGN.md': SAMPLE_DESIGN_MD,
    },
    projectContext: {
      designMd: SAMPLE_DESIGN_MD,
    },
    workspaceChangesContext:
      '<untrusted_scanned_content type="workspace_changes_since_last_run">\nModified: App.jsx (TWEAK_DEFAULTS.accent changed to "#3B82F6")\n</untrusted_scanned_content>',
  },
  {
    id: 'cjk-ui-polish',
    title: 'Chinese UI with craft-polish interactive states',
    category: 'cjk-polish',
    prompt:
      '设计一个简洁的中文团队日程看板，包含筛选栏、空状态引导、加载骨架屏和弹窗详情，使用清晰的悬停与聚焦反馈。',
    projectContext: {
      agentsMd: '所有界面可见文案必须使用简体中文，保持克制现代的编辑排版风格。',
    },
  },
  {
    id: 'pitch-deck-charts',
    title: 'Slide deck with native SVG chart marks',
    category: 'deck-charts',
    prompt:
      'Create a 3-slide quarterly revenue pitch deck with an executive summary slide, an SVG bar chart slide with data-pptx-chart metadata, and a roadmap slide.',
  },
  {
    id: 'large-attachment-overflow',
    title: 'Large attachment + multi-turn context budget pressure',
    category: 'context-pressure',
    prompt:
      'Synthesize the attached product specification into an interactive onboarding checklist prototype without losing core requirements.',
    attachments: [
      {
        name: 'spec-archive.md',
        path: 'references/spec-archive.md',
        mediaType: 'text/markdown',
        excerpt: buildLargeReferenceExcerpt(),
      },
    ],
    contextWindow: 32_000,
  },
  {
    id: 'high-noise-exploration',
    title: 'Multi-file noisy workspace exploration',
    category: 'subcontext-exploration',
    prompt:
      'Review all existing brand guidelines, release notes, and pricing archives under references/ in the workspace, then build a clean release overview page.',
    initialFiles: {
      'references/brand-notes.md':
        'Brand accent: #2563EB. Neutral ink: #0F172A. Avoid neon gradients and emoji icons.',
      'references/release-archive.md': buildLargeReferenceExcerpt(),
      'references/pricing-tiers.md':
        'Starter: $0/mo (5k calls). Pro: $29/mo (250k calls). Enterprise: Custom SLA.',
    },
  },
];

export interface HarnessEvalMetrics {
  scenarioId: string;
  ok: boolean;
  turns: number;
  toolCalls: number;
  toolCallsByName: Record<string, number>;
  previewCalls: number;
  doneAttempts: number;
  donePassed: boolean;
  /** True when every model turn in the run received byte-identical systemPrompt. */
  systemPromptStable: boolean | null;
  systemPromptChars: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheHitRate: number | null;
  costUsd: number;
  durationMs: number;
  warningCount: number;
  warnings: string[];
  artifactBytes: number;
  artifactDir?: string;
  error?: string;
}

export interface HarnessEvalReport {
  schemaVersion: 1;
  createdAt: string;
  mode: 'deterministic' | 'live';
  provider: string;
  modelId: string;
  results: HarnessEvalMetrics[];
  summary: {
    total: number;
    passed: number;
    passRate: number;
    totalTurns: number;
    totalToolCalls: number;
    totalCostUsd: number;
    avgCacheHitRate: number | null;
    allSystemPromptsStable: boolean;
  };
}

export interface HarnessRunRecorder {
  onEvent: (event: AgentEvent) => void;
  recordSystemPrompt: (systemPrompt: string | undefined) => void;
  recordSystemPromptChars: (chars: number | undefined) => void;
  finalize: (input: {
    scenarioId: string;
    durationMs: number;
    output?: GenerateOutput;
    artifactDir?: string;
    error?: unknown;
  }) => HarnessEvalMetrics;
}

export function createHarnessRunRecorder(): HarnessRunRecorder {
  let turns = 0;
  let toolCalls = 0;
  const toolCallsByName: Record<string, number> = {};
  let previewCalls = 0;
  let doneAttempts = 0;
  let donePassed = false;
  let firstSystemPrompt: string | null = null;
  let observedSystemPromptChars: number | null = null;
  let systemPromptStable: boolean | null = null;

  return {
    onEvent(event: AgentEvent): void {
      if (event.type === 'turn_start') {
        turns += 1;
        return;
      }
      if (event.type === 'tool_execution_start') {
        toolCalls += 1;
        toolCallsByName[event.toolName] = (toolCallsByName[event.toolName] ?? 0) + 1;
        if (event.toolName === 'preview') previewCalls += 1;
        if (event.toolName === 'done') doneAttempts += 1;
        return;
      }
      if (event.type === 'tool_execution_end' && event.toolName === 'done') {
        const details = event.result?.details as DoneDetails | undefined;
        if (details?.status === 'ok') donePassed = true;
      }
    },
    recordSystemPrompt(systemPrompt: string | undefined): void {
      if (typeof systemPrompt !== 'string') return;
      observedSystemPromptChars = systemPrompt.length;
      if (firstSystemPrompt === null) {
        firstSystemPrompt = systemPrompt;
        systemPromptStable = true;
        return;
      }
      if (systemPrompt !== firstSystemPrompt) {
        systemPromptStable = false;
      }
    },
    recordSystemPromptChars(chars: number | undefined): void {
      if (typeof chars === 'number' && Number.isFinite(chars) && chars >= 0) {
        observedSystemPromptChars = chars;
      }
    },
    finalize({ scenarioId, durationMs, output, artifactDir, error }): HarnessEvalMetrics {
      const inputTokens = output?.inputTokens ?? 0;
      const outputTokens = output?.outputTokens ?? 0;
      const cacheReadTokens = output?.cacheReadTokens ?? 0;
      const cacheWriteTokens = output?.cacheWriteTokens ?? 0;
      const cacheHitRate = usageCacheHitRate({
        inputTokens,
        cacheReadTokens,
        cacheWriteTokens,
      });
      const warnings = output?.warnings ?? [];
      const artifactBytes = output?.artifacts.reduce((sum, a) => sum + a.content.length, 0) ?? 0;
      const resolvedDonePassed = donePassed || output?.resourceState?.lastDone?.status === 'ok';
      return {
        scenarioId,
        ok: error === undefined && artifactBytes > 0,
        turns,
        toolCalls,
        toolCallsByName,
        previewCalls,
        doneAttempts,
        donePassed: resolvedDonePassed,
        systemPromptStable,
        systemPromptChars: observedSystemPromptChars,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        cacheHitRate: cacheHitRate !== null ? Math.round(cacheHitRate * 1000) / 1000 : null,
        costUsd: output?.costUsd ?? 0,
        durationMs,
        warningCount: warnings.length,
        warnings,
        artifactBytes,
        ...(artifactDir !== undefined ? { artifactDir } : {}),
        ...(error !== undefined
          ? { error: error instanceof Error ? error.message : String(error) }
          : {}),
      };
    },
  };
}

export function buildHarnessEvalReport(input: {
  mode: 'deterministic' | 'live';
  provider: string;
  modelId: string;
  results: HarnessEvalMetrics[];
  createdAt?: string;
}): HarnessEvalReport {
  const { mode, provider, modelId, results } = input;
  const total = results.length;
  const passed = results.filter((r) => r.ok).length;
  const totalTurns = results.reduce((sum, r) => sum + r.turns, 0);
  const totalToolCalls = results.reduce((sum, r) => sum + r.toolCalls, 0);
  const totalCostUsd = results.reduce((sum, r) => sum + r.costUsd, 0);
  const hitRates = results
    .map((r) => r.cacheHitRate)
    .filter((rate): rate is number => rate !== null);
  const avgCacheHitRate =
    hitRates.length > 0
      ? Math.round((hitRates.reduce((sum, r) => sum + r, 0) / hitRates.length) * 1000) / 1000
      : null;
  const allSystemPromptsStable = results.every((r) => r.systemPromptStable !== false);

  return {
    schemaVersion: 1,
    createdAt: input.createdAt ?? new Date().toISOString(),
    mode,
    provider,
    modelId,
    results,
    summary: {
      total,
      passed,
      passRate: total > 0 ? Math.round((passed / total) * 1000) / 1000 : 0,
      totalTurns,
      totalToolCalls,
      totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
      avgCacheHitRate,
      allSystemPromptsStable,
    },
  };
}

function fmtPct(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

function fmtCost(value: number): string {
  return `$${value.toFixed(4)}`;
}

export function formatHarnessEvalMarkdown(report: HarnessEvalReport): string {
  const lines = [
    `# Harness Eval Report (${report.mode})`,
    '',
    `- Provider / Model: \`${report.provider}/${report.modelId}\``,
    `- Pass rate: **${report.summary.passed}/${report.summary.total}** (${fmtPct(report.summary.passRate)})`,
    `- Total turns / tools: ${report.summary.totalTurns} turns / ${report.summary.totalToolCalls} tool calls`,
    `- Avg cache hit rate: ${fmtPct(report.summary.avgCacheHitRate)}`,
    `- System prompt prefix stable: ${report.summary.allSystemPromptsStable ? 'yes' : 'NO'}`,
    `- Total cost: ${fmtCost(report.summary.totalCostUsd)}`,
    '',
    '| Scenario | Status | Turns | Tools | Done | Prefix Stable | Cache Hit | Cost | Warnings | Duration |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ];

  for (const r of report.results) {
    const status = r.ok ? 'PASS' : 'FAIL';
    const prefix = r.systemPromptStable === null ? 'n/a' : r.systemPromptStable ? 'yes' : 'DRIFT';
    lines.push(
      `| \`${r.scenarioId}\` | ${status} | ${r.turns} | ${r.toolCalls} | ${r.donePassed ? 'ok' : 'no'} (${r.doneAttempts}) | ${prefix} | ${fmtPct(r.cacheHitRate)} | ${fmtCost(r.costUsd)} | ${r.warningCount} | ${r.durationMs}ms |`,
    );
  }
  return lines.join('\n');
}

export interface HarnessScenarioDelta {
  scenarioId: string;
  baselineOk: boolean;
  candidateOk: boolean;
  turnsDelta: number;
  toolCallsDelta: number;
  costDeltaUsd: number;
  cacheHitRateDelta: number | null;
  prefixRegressed: boolean;
  statusRegressed: boolean;
}

export interface HarnessComparison {
  deltas: HarnessScenarioDelta[];
  hasRegressions: boolean;
  summary: {
    turnsDelta: number;
    toolCallsDelta: number;
    costDeltaUsd: number;
    passDelta: number;
  };
}

export function compareHarnessReports(
  baseline: HarnessEvalReport,
  candidate: HarnessEvalReport,
): HarnessComparison {
  const baselineById = new Map(baseline.results.map((r) => [r.scenarioId, r]));
  const deltas: HarnessScenarioDelta[] = [];

  for (const cand of candidate.results) {
    const base = baselineById.get(cand.scenarioId);
    if (!base) continue;
    const cacheHitRateDelta =
      base.cacheHitRate !== null && cand.cacheHitRate !== null
        ? Math.round((cand.cacheHitRate - base.cacheHitRate) * 1000) / 1000
        : null;
    deltas.push({
      scenarioId: cand.scenarioId,
      baselineOk: base.ok,
      candidateOk: cand.ok,
      turnsDelta: cand.turns - base.turns,
      toolCallsDelta: cand.toolCalls - base.toolCalls,
      costDeltaUsd: Math.round((cand.costUsd - base.costUsd) * 1_000_000) / 1_000_000,
      cacheHitRateDelta,
      prefixRegressed: base.systemPromptStable !== false && cand.systemPromptStable === false,
      statusRegressed: base.ok && !cand.ok,
    });
  }

  const hasRegressions = deltas.some((d) => d.statusRegressed || d.prefixRegressed);
  return {
    deltas,
    hasRegressions,
    summary: {
      turnsDelta: candidate.summary.totalTurns - baseline.summary.totalTurns,
      toolCallsDelta: candidate.summary.totalToolCalls - baseline.summary.totalToolCalls,
      costDeltaUsd:
        Math.round((candidate.summary.totalCostUsd - baseline.summary.totalCostUsd) * 1_000_000) /
        1_000_000,
      passDelta: candidate.summary.passed - baseline.summary.passed,
    },
  };
}

export function formatHarnessComparisonMarkdown(comparison: HarnessComparison): string {
  const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);
  const signedPct = (n: number | null): string =>
    n === null ? 'n/a' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(1)}%`;
  const signedCost = (n: number): string => `${n > 0 ? '+' : ''}$${n.toFixed(4)}`;

  const lines = [
    '## Baseline Comparison',
    '',
    `- Regressions detected: **${comparison.hasRegressions ? 'YES' : 'no'}**`,
    `- Pass delta: ${signed(comparison.summary.passDelta)}`,
    `- Total turns delta: ${signed(comparison.summary.turnsDelta)}`,
    `- Total tool calls delta: ${signed(comparison.summary.toolCallsDelta)}`,
    `- Total cost delta: ${signedCost(comparison.summary.costDeltaUsd)}`,
    '',
    '| Scenario | Status | Turns Δ | Tools Δ | Cache Hit Δ | Cost Δ | Prefix |',
    '|---|---|---:|---:|---:|---:|---|',
  ];

  for (const d of comparison.deltas) {
    const status = d.statusRegressed
      ? 'REGRESSED'
      : !d.baselineOk && d.candidateOk
        ? 'FIXED'
        : d.candidateOk
          ? 'ok'
          : 'still-fail';
    lines.push(
      `| \`${d.scenarioId}\` | ${status} | ${signed(d.turnsDelta)} | ${signed(d.toolCallsDelta)} | ${signedPct(d.cacheHitRateDelta)} | ${signedCost(d.costDeltaUsd)} | ${d.prefixRegressed ? 'REGRESSED' : 'ok'} |`,
    );
  }
  return lines.join('\n');
}
