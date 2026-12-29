#!/usr/bin/env tsx
/**
 * eval-harness.ts — optional live BYOK harness benchmark runner.
 *
 * Runs the canonical `HARNESS_EVAL_SCENARIOS` from `@open-codesign/core/harness-eval`
 * through the real `generateViaAgent()` runtime, captures per-scenario turns,
 * tool calls, cache hit rate, cost, latency, and warnings, writes JSON +
 * Markdown reports, and optionally diffs against a saved baseline JSON.
 *
 * Usage:
 *   pnpm eval:harness --dry-run
 *   pnpm eval:harness --provider openai --model gpt-5
 *   pnpm eval:harness --provider anthropic --model claude-sonnet-4-5 --scenario single-card-fresh
 *   pnpm eval:harness --provider openai --model gpt-5 --compare .Codex/workspace/baseline.json
 *
 * API keys are read from standard environment variables (OPENAI_API_KEY,
 * ANTHROPIC_API_KEY, OPENROUTER_API_KEY, etc.) or `--api-key-env <VAR>`.
 */

import {
  cpSync,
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
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { CoreLogger, TextEditorFsCallbacks } from '@open-codesign/core';
import {
  buildHarnessEvalReport,
  compareHarnessReports,
  createHarnessRunRecorder,
  formatHarnessComparisonMarkdown,
  formatHarnessEvalMarkdown,
  HARNESS_EVAL_SCENARIOS,
  type HarnessEvalMetrics,
  type HarnessEvalReport,
  type HarnessEvalScenario,
} from '@open-codesign/core/harness-eval';
import type { WireApi } from '@open-codesign/shared';

const ENV_KEY: Record<string, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  atlascloud: 'ATLASCLOUD_API_KEY',
  llmtr: 'LLMTR_API_KEY',
};

function makeWorkspaceFs(root: string): TextEditorFsCallbacks {
  const resolvePath = (rel: string): string => {
    const abs = resolve(root, rel);
    const relCheck = relative(root, abs);
    if (relCheck.startsWith('..') || isAbsolute(relCheck)) {
      throw new Error(`Path escapes workspace: ${rel}`);
    }
    return abs;
  };
  return {
    view(relPath) {
      const abs = resolvePath(relPath);
      if (!existsSync(abs) || !statSync(abs).isFile()) return null;
      const content = readFileSync(abs, 'utf8');
      return { content, numLines: content.split('\n').length };
    },
    create(relPath, content) {
      const abs = resolvePath(relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, 'utf8');
      return { path: relPath };
    },
    strReplace(relPath, oldStr, newStr) {
      const abs = resolvePath(relPath);
      const current = readFileSync(abs, 'utf8');
      const idx = current.indexOf(oldStr);
      if (idx === -1) throw new Error(`old_str not found in ${relPath}`);
      if (current.indexOf(oldStr, idx + 1) !== -1) {
        throw new Error(`old_str matches multiple locations in ${relPath}`);
      }
      writeFileSync(abs, current.slice(0, idx) + newStr + current.slice(idx + oldStr.length));
      return { path: relPath };
    },
    insert(relPath, line, text) {
      const abs = resolvePath(relPath);
      const current = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
      const lines = current.split('\n');
      const at = Math.max(0, Math.min(line, lines.length));
      lines.splice(at, 0, text);
      writeFileSync(abs, lines.join('\n'), 'utf8');
      return { path: relPath };
    },
    listDir(dir = '.') {
      const abs = resolvePath(dir);
      if (!existsSync(abs) || !statSync(abs).isDirectory()) return [];
      const found: string[] = [];
      const walk = (current: string) => {
        for (const entry of readdirSync(current)) {
          const full = join(current, entry);
          const stat = statSync(full);
          if (stat.isDirectory()) {
            walk(full);
          } else if (stat.isFile()) {
            found.push(relative(root, full).replace(/\\/g, '/'));
          }
        }
      };
      walk(abs);
      return found.sort();
    },
  };
}

async function runLiveScenario(
  scenario: HarnessEvalScenario,
  config: {
    provider: string;
    modelId: string;
    apiKey: string;
    wire?: WireApi | undefined;
    baseUrl?: string | undefined;
    templatesRoot?: string | undefined;
    artifactsOutRoot?: string | undefined;
    disableExploreContext?: boolean | undefined;
  },
): Promise<HarnessEvalMetrics> {
  const workspaceRoot = mkdtempSync(join(tmpdir(), `codesign-harness-eval-${scenario.id}-`));
  for (const [relPath, content] of Object.entries(scenario.initialFiles ?? {})) {
    const abs = resolve(workspaceRoot, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  const { generateViaAgent, inspectWorkspaceFiles } = await import('@open-codesign/core');
  const fs = makeWorkspaceFs(workspaceRoot);
  const recorder = createHarnessRunRecorder();
  const evalLogger: CoreLogger = {
    info(event, data) {
      if (
        event === '[generate] step=build_request.ok' &&
        typeof data?.['systemChars'] === 'number'
      ) {
        recorder.recordSystemPromptChars(data['systemChars']);
      }
    },
    warn() {},
    error() {},
  };
  let savedArtifactDir: string | undefined;
  const saveWorkspaceArtifacts = (): string | undefined => {
    if (!config.artifactsOutRoot) return undefined;
    const dest = join(config.artifactsOutRoot, scenario.id);
    mkdirSync(dest, { recursive: true });
    cpSync(workspaceRoot, dest, { recursive: true });
    return dest;
  };
  const t0 = Date.now();
  try {
    const output = await generateViaAgent(
      {
        prompt: scenario.prompt,
        history: scenario.history ?? [],
        model: { provider: config.provider, modelId: config.modelId },
        apiKey: config.apiKey,
        workspaceRoot,
        logger: evalLogger,
        inspectWorkspace: async () =>
          inspectWorkspaceFiles(
            fs.listDir('.').map((file) => ({ file, contents: fs.view(file)?.content })),
          ),
        ...(config.wire ? { wire: config.wire } : {}),
        ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
        ...(config.templatesRoot ? { templatesRoot: config.templatesRoot } : {}),
        ...(scenario.projectContext ? { projectContext: scenario.projectContext } : {}),
        ...(scenario.workspaceChangesContext
          ? { workspaceChangesContext: scenario.workspaceChangesContext }
          : {}),
        ...(scenario.attachments ? { attachments: scenario.attachments } : {}),
        ...(scenario.contextWindow ? { contextWindow: scenario.contextWindow } : {}),
      },
      {
        fs,
        ...(config.disableExploreContext ? { disableExploreContext: true } : {}),
        // Static done() checks run directly; headless Electron preview is skipped in CLI mode.
        runtimeVerify: async () => ({ errors: [], warnings: [] }),
        onEvent: recorder.onEvent,
      },
    );
    savedArtifactDir = saveWorkspaceArtifacts();
    return recorder.finalize({
      scenarioId: scenario.id,
      durationMs: Date.now() - t0,
      output,
      ...(savedArtifactDir !== undefined ? { artifactDir: savedArtifactDir } : {}),
    });
  } catch (error) {
    savedArtifactDir = saveWorkspaceArtifacts();
    return recorder.finalize({
      scenarioId: scenario.id,
      durationMs: Date.now() - t0,
      ...(savedArtifactDir !== undefined ? { artifactDir: savedArtifactDir } : {}),
      error,
    });
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      provider: { type: 'string', default: 'openai' },
      model: { type: 'string', default: 'gpt-5' },
      wire: { type: 'string' },
      'base-url': { type: 'string' },
      'api-key-env': { type: 'string' },
      scenario: { type: 'string' },
      out: { type: 'string' },
      compare: { type: 'string' },
      'disable-explore-context': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
  });

  const selected = values.scenario
    ? HARNESS_EVAL_SCENARIOS.filter((s) => s.id === values.scenario)
    : [...HARNESS_EVAL_SCENARIOS];
  if (selected.length === 0) {
    const valid = HARNESS_EVAL_SCENARIOS.map((s) => s.id).join(', ');
    throw new Error(`Unknown scenario "${values.scenario}". Available: ${valid}`);
  }

  if (values['dry-run']) {
    console.log(
      `Harness eval dry-run (${selected.length} scenario(s), target ${values.provider}/${values.model}):`,
    );
    for (const s of selected) {
      console.log(`  - ${s.id} [${s.category}]: ${s.title}`);
    }
    return;
  }

  const envName =
    values['api-key-env'] ?? ENV_KEY[values.provider] ?? `${values.provider.toUpperCase()}_API_KEY`;
  const apiKey = process.env[envName]?.trim() ?? '';
  if (apiKey.length === 0) {
    throw new Error(`Missing API key in environment variable ${envName}.`);
  }

  const defaultTemplates = resolve(process.cwd(), 'apps/desktop/resources/templates');
  const templatesRoot = existsSync(defaultTemplates) ? defaultTemplates : undefined;
  const outDir = values.out ? resolve(values.out) : undefined;
  const artifactsOutRoot = outDir ? join(outDir, 'artifacts') : undefined;

  const results: HarnessEvalMetrics[] = [];
  for (const scenario of selected) {
    console.log(`Running ${scenario.id} (${scenario.title})...`);
    const metrics = await runLiveScenario(scenario, {
      provider: values.provider,
      modelId: values.model,
      apiKey,
      wire: values.wire as WireApi | undefined,
      baseUrl: values['base-url'],
      templatesRoot,
      artifactsOutRoot,
      disableExploreContext: values['disable-explore-context'],
    });
    results.push(metrics);
    const toolSummary = Object.entries(metrics.toolCallsByName)
      .map(([name, count]) => `${name}:${count}`)
      .join(', ');
    console.log(
      `  ${metrics.ok ? 'PASS' : 'FAIL'}  turns=${metrics.turns} tools=${metrics.toolCalls} (${toolSummary || 'none'}) in=${metrics.inputTokens} out=${metrics.outputTokens} cacheRead=${metrics.cacheReadTokens} cost=$${metrics.costUsd.toFixed(4)} (${metrics.durationMs}ms)${metrics.error ? ` err=${metrics.error}` : ''}`,
    );
  }

  const report = buildHarnessEvalReport({
    mode: 'live',
    provider: values.provider,
    modelId: values.model,
    results,
  });

  let markdown = formatHarnessEvalMarkdown(report);
  if (values.compare) {
    const baseline = JSON.parse(readFileSync(values.compare, 'utf8')) as HarnessEvalReport;
    const comparison = compareHarnessReports(baseline, report);
    markdown = `${markdown}\n\n${formatHarnessComparisonMarkdown(comparison)}`;
  }

  console.log(`\n${markdown}`);

  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    writeFileSync(join(outDir, 'report.md'), `${markdown}\n`, 'utf8');
    console.log(`\nSaved reports and workspace artifacts to ${outDir}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
