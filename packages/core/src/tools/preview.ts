import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { ImageContent, TextContent } from '@earendil-works/pi-ai';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { type Static, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { estimateEquivBytes, sliceToEquivBytes } from '../token-estimate.js';

/**
 * `preview` tool (T3.4). Renders a workspace artifact and returns a
 * structured report. Splitting the preview pipeline out of `done` so
 * the agent can self-check intermediate states without ending the turn.
 *
 * Capability-driven output (T3.6 dispatches based on session model):
 *   - vision-capable model -> includes screenshot (data URL or path).
 *   - text-only model -> returns DOM outline + metrics + console errors.
 *
 * Execution lives in the host's isolated preview browser; this module owns
 * the wire schema + budget caps (asset errors ≤20, console ≤50).
 */

const Selector = Type.String({ minLength: 1, maxLength: 256 });
const BoundedText = Type.String({ maxLength: 2000 });
export const MAX_PREVIEW_STEPS = 16;
const STEP_BUDGET_GUIDANCE =
  `HARD LIMIT: ${MAX_PREVIEW_STEPS} steps per call, counting every action AND assertion. ` +
  'Count before calling. Check one short journey from the initial screen, including setup and outcome assertions. ' +
  'For a longer product, use independent short journeys; every preview call starts a fresh document. ' +
  'Repeat required setup in each call; never send only the remaining tail expecting prior navigation or state. ' +
  'If steps exceed the limit, the entire call is rejected before rendering or running any steps. ' +
  `Correct the arguments and retry with at most ${MAX_PREVIEW_STEPS} steps; this validation error is recoverable. ` +
  'Combine compatible visible/text/value assertions for the same selector in one assert step. ' +
  'Keep critical outcome/shared-state assertions; do not blindly truncate a journey or remove checks to fit. ' +
  'Report any untested remainder instead of claiming complete interaction coverage.';
export const PreviewStep = Type.Union([
  Type.Object(
    { action: Type.Literal('click'), selector: Selector },
    { additionalProperties: false },
  ),
  Type.Object(
    { action: Type.Literal('fill'), selector: Selector, value: BoundedText },
    { additionalProperties: false },
  ),
  Type.Object(
    { action: Type.Literal('select'), selector: Selector, value: BoundedText },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      action: Type.Literal('press'),
      selector: Selector,
      key: Type.Union([Type.Literal('Enter'), Type.Literal('Escape'), Type.Literal('Tab')]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      action: Type.Literal('assert'),
      selector: Selector,
      visible: Type.Optional(Type.Boolean()),
      text: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
      value: Type.Optional(BoundedText),
    },
    {
      additionalProperties: false,
      anyOf: [{ required: ['visible'] }, { required: ['text'] }, { required: ['value'] }],
    },
  ),
]);
export type PreviewStep = Static<typeof PreviewStep>;

export const PreviewInput = Type.Object({
  path: Type.String({ description: 'Workspace-relative artifact path.' }),
  vision: Type.Optional(Type.Boolean()),
  motionSample: Type.Optional(
    Type.Boolean({
      description:
        'When true on vision-capable models and the artifact contains motion stages, also attach a single 4-frame horizontal JPEG filmstrip (0%, 33%, 66%, 95%) for motion self-check.',
    }),
  ),
  motionStageId: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 120,
      description:
        'Optional MotionStage id to sample when motionSample is true; defaults to the primary stage.',
    }),
  ),
  viewport: Type.Optional(
    Type.Object(
      {
        width: Type.Integer({ minimum: 240, maximum: 2560 }),
        height: Type.Integer({ minimum: 240, maximum: 1600 }),
      },
      { additionalProperties: false },
    ),
  ),
  steps: Type.Optional(
    Type.Array(PreviewStep, {
      maxItems: MAX_PREVIEW_STEPS,
      description: STEP_BUDGET_GUIDANCE,
    }),
  ),
});
export type PreviewInput = Static<typeof PreviewInput>;

export function validatePreviewInput(input: unknown): void {
  if (!Value.Check(PreviewInput, input)) {
    const error = Value.Errors(PreviewInput, input).First();
    throw new Error(`Invalid preview input${error ? ` at ${error.path}: ${error.message}` : ''}`);
  }
  for (const [index, step] of (input.steps ?? []).entries()) {
    if (
      step.action === 'assert' &&
      step.visible === undefined &&
      step.text === undefined &&
      step.value === undefined
    ) {
      throw new Error(
        `Invalid preview input at /steps/${index}: assert requires visible, text, or value`,
      );
    }
  }
}

export const ConsoleEntry = Type.Object({
  level: Type.Union([
    Type.Literal('log'),
    Type.Literal('warn'),
    Type.Literal('error'),
    Type.Literal('info'),
  ]),
  message: Type.String(),
});

export const AssetError = Type.Object({
  url: Type.String(),
  status: Type.Number(),
  type: Type.Optional(Type.String()),
});

/** Warnings a preview result carries; the ones past it are cut. */
export const MAX_PREVIEW_WARNINGS = 5;

/** Layout and accessibility findings are advice: they never change `ok` or the `done` status. */
export const MAX_LAYOUT_ISSUES = 20;

export const LayoutIssue = Type.Object({
  check: Type.Union([
    Type.Literal('horizontal-overflow'),
    Type.Literal('clipped-text'),
    Type.Literal('low-contrast'),
    Type.Literal('small-target'),
    Type.Literal('missing-name'),
  ]),
  /** Width of the viewport the page was measured at. */
  viewportWidth: Type.Integer(),
  /** A short CSS-style path to the element, for the agent to find it in the source. */
  selector: Type.String(),
  message: Type.String(),
  /** What was measured and the limit it was compared with (px, or a contrast ratio), when the check is a number. */
  measured: Type.Optional(Type.Number()),
  limit: Type.Optional(Type.Number()),
});
export type LayoutIssue = Static<typeof LayoutIssue>;

export const BoardCheck = Type.Object({
  visibleRootContent: Type.Boolean(),
  rootVisibleElements: Type.Integer(),
  rootHeight: Type.Number(),
  rootTextLength: Type.Integer(),
  rootVisualElements: Type.Integer(),
  hasCanvas: Type.Boolean(),
  canvasWidth: Type.Number(),
  canvasHeight: Type.Number(),
  anchorCount: Type.Integer(),
  anchorKeys: Type.Array(Type.String(), { maxItems: 200 }),
  interactiveAttempted: Type.Boolean(),
  interactiveTarget: Type.Optional(Type.String()),
  interactiveOk: Type.Boolean(),
  interactiveReason: Type.Optional(Type.String()),
});
export type BoardCheck = Static<typeof BoardCheck>;

export const MotionStageReport = Type.Object({
  stageId: Type.String({ maxLength: 120 }),
  stageName: Type.Optional(Type.String({ maxLength: 120 })),
  mode: Type.Union([Type.Literal('full'), Type.Literal('embedded')]),
  width: Type.Number(),
  height: Type.Number(),
  fps: Type.Number(),
  durationInFrames: Type.Integer(),
  posterFrame: Type.Integer(),
});
export type MotionStageReport = Static<typeof MotionStageReport>;

export const PreviewResult = Type.Object({
  ok: Type.Boolean(),
  /** Workspace-relative artifact path rendered. */
  path: Type.Optional(Type.String()),
  /** Applied CSS viewport dimensions (distinct from document scroll metrics). */
  viewport: Type.Optional(
    Type.Object({
      width: Type.Number(),
      height: Type.Number(),
    }),
  ),
  /** Encoded screenshot pixel dimensions when a screenshot is captured. */
  imageSize: Type.Optional(
    Type.Object({
      width: Type.Number(),
      height: Type.Number(),
    }),
  ),
  /** Set only when capabilities.vision === true. */
  screenshot: Type.Optional(Type.String()),
  /** Optional 4-frame horizontal JPEG filmstrip; set only when vision && motionSample. */
  filmstrip: Type.Optional(Type.String()),
  /** Summary of registered motion stages detected during preview. */
  motionStages: Type.Optional(Type.Array(MotionStageReport, { maxItems: 16 })),
  /** Compact tag tree (depth ≤3 in vision mode, ≤4 in text-only mode). */
  domOutline: Type.Optional(Type.String()),
  consoleErrors: Type.Array(ConsoleEntry, { maxItems: 50 }),
  assetErrors: Type.Array(AssetError, { maxItems: 20 }),
  metrics: Type.Object({
    nodes: Type.Number(),
    height: Type.Number(),
    width: Type.Number(),
    loadMs: Type.Number(),
  }),
  reason: Type.Optional(Type.String()),
  warnings: Type.Optional(Type.Array(Type.String(), { maxItems: MAX_PREVIEW_WARNINGS })),
  layoutIssues: Type.Optional(Type.Array(LayoutIssue, { maxItems: MAX_LAYOUT_ISSUES })),
  visibleText: Type.Optional(Type.String()),
  boardCheck: Type.Optional(BoardCheck),
  externalRequestsAttempted: Type.Optional(Type.Integer()),
  steps: Type.Optional(
    Type.Array(
      Type.Object({
        index: Type.Integer(),
        action: Type.String(),
        selector: Type.String(),
        ok: Type.Boolean(),
        reason: Type.Optional(Type.String()),
      }),
      { maxItems: MAX_PREVIEW_STEPS },
    ),
  ),
});
export type PreviewResult = Static<typeof PreviewResult>;

export const MAX_CONSOLE_ENTRIES = 50;
export const MAX_ASSET_ERRORS = 20;
export const MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES = 8_000;
const MAX_VISION_DOM_OUTLINE_EQUIV_BYTES = 2_000;
const MAX_STEP_REASON_EQUIV_BYTES = 400;
const MAX_VISIBLE_TEXT_EQUIV_BYTES = 2_000;

export function trimPreviewResult(result: PreviewResult): PreviewResult {
  return {
    ...result,
    consoleErrors: result.consoleErrors.slice(0, MAX_CONSOLE_ENTRIES),
    assetErrors: result.assetErrors.slice(0, MAX_ASSET_ERRORS),
    ...(result.warnings !== undefined
      ? { warnings: result.warnings.slice(0, MAX_PREVIEW_WARNINGS) }
      : {}),
    ...(result.layoutIssues !== undefined
      ? { layoutIssues: result.layoutIssues.slice(0, MAX_LAYOUT_ISSUES) }
      : {}),
    ...(result.steps !== undefined
      ? {
          steps: result.steps.slice(0, MAX_PREVIEW_STEPS).map((step) => ({
            ...step,
            selector: sliceToEquivBytes(step.selector, 256),
            ...(step.reason !== undefined
              ? { reason: sliceToEquivBytes(step.reason, MAX_STEP_REASON_EQUIV_BYTES) }
              : {}),
          })),
        }
      : {}),
    ...(result.boardCheck !== undefined
      ? {
          boardCheck: {
            ...result.boardCheck,
            anchorKeys: result.boardCheck.anchorKeys.slice(0, 200),
          },
        }
      : {}),
    ...(result.motionStages !== undefined
      ? {
          motionStages: result.motionStages.slice(0, 16).map((stage) => ({
            ...stage,
            stageId: sliceToEquivBytes(stage.stageId, 120),
            ...(stage.stageName !== undefined
              ? { stageName: sliceToEquivBytes(stage.stageName, 120) }
              : {}),
          })),
        }
      : {}),
  };
}

function serializeBoundedDiagnostics(
  result: PreviewResult,
  includeScreenshot: boolean,
): string | null {
  if (
    result.warnings === undefined &&
    result.layoutIssues === undefined &&
    result.steps === undefined &&
    result.domOutline === undefined &&
    result.visibleText === undefined &&
    result.motionStages === undefined &&
    result.consoleErrors.length === 0 &&
    result.assetErrors.length === 0
  ) {
    return null;
  }

  const payload: Record<string, unknown> = {
    ...(result.path !== undefined ? { path: sliceToEquivBytes(result.path, 256) } : {}),
    ...(result.viewport !== undefined ? { viewport: result.viewport } : {}),
    ...(result.steps !== undefined ? { steps: result.steps } : {}),
    consoleErrors: result.consoleErrors,
    assetErrors: result.assetErrors,
    ...(result.warnings !== undefined ? { warnings: result.warnings } : {}),
    ...(result.layoutIssues !== undefined ? { layoutIssues: result.layoutIssues } : {}),
    ...(result.motionStages !== undefined && result.motionStages.length > 0
      ? { motionStages: result.motionStages.slice(0, 8) }
      : {}),
    metrics: result.metrics,
    ...(result.visibleText !== undefined ? { visibleText: result.visibleText } : {}),
    ...(result.domOutline !== undefined
      ? {
          domOutline:
            includeScreenshot &&
            estimateEquivBytes(result.domOutline) > MAX_VISION_DOM_OUTLINE_EQUIV_BYTES
              ? `${sliceToEquivBytes(result.domOutline, MAX_VISION_DOM_OUTLINE_EQUIV_BYTES - 24).trimEnd()}\n... [outline trimmed]`
              : result.domOutline,
        }
      : {}),
  };

  let serialized = JSON.stringify(payload);
  if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
    return serialized;
  }

  // Priority shedding order (lowest priority shed first so step failures & errors survive):
  // 1) domOutline -> trim then drop
  if (typeof payload['domOutline'] === 'string') {
    const trimmedOutline = `${sliceToEquivBytes(payload['domOutline'], 800).trimEnd()}\n... [outline trimmed]`;
    payload['domOutline'] = trimmedOutline;
    serialized = JSON.stringify(payload);
    if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
      return serialized;
    }
    delete payload['domOutline'];
    serialized = JSON.stringify(payload);
    if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
      return serialized;
    }
  }

  // 2) visibleText -> trim then drop
  if (typeof payload['visibleText'] === 'string') {
    const visibleText = payload['visibleText'];
    if (estimateEquivBytes(visibleText) > MAX_VISIBLE_TEXT_EQUIV_BYTES) {
      payload['visibleText'] =
        `${sliceToEquivBytes(visibleText, MAX_VISIBLE_TEXT_EQUIV_BYTES - 16).trimEnd()}...`;
      serialized = JSON.stringify(payload);
      if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
        return serialized;
      }
    }
    payload['visibleText'] = `${sliceToEquivBytes(visibleText, 600).trimEnd()}...`;
    serialized = JSON.stringify(payload);
    if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
      return serialized;
    }
    delete payload['visibleText'];
    serialized = JSON.stringify(payload);
    if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
      return serialized;
    }
  }

  // 3) layoutIssues / warnings -> cap items
  if (Array.isArray(payload['layoutIssues']) && payload['layoutIssues'].length > 6) {
    payload['layoutIssues'] = payload['layoutIssues'].slice(0, 6);
    serialized = JSON.stringify(payload);
    if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
      return serialized;
    }
  }

  // 4) consoleErrors / assetErrors -> cap message lengths and counts
  if (Array.isArray(payload['consoleErrors'])) {
    payload['consoleErrors'] = (payload['consoleErrors'] as PreviewResult['consoleErrors'])
      .slice(0, 15)
      .map((entry) => ({ ...entry, message: sliceToEquivBytes(entry.message, 240) }));
  }
  if (Array.isArray(payload['assetErrors'])) {
    payload['assetErrors'] = (payload['assetErrors'] as PreviewResult['assetErrors'])
      .slice(0, 10)
      .map((entry) => ({ ...entry, url: sliceToEquivBytes(entry.url, 200) }));
  }
  serialized = JSON.stringify(payload);
  if (estimateEquivBytes(serialized) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
    return serialized;
  }

  // Final hard guard preserving bounded path + step summary + counts strictly under ceiling.
  const hardFallback = JSON.stringify({
    ...(result.path !== undefined ? { path: sliceToEquivBytes(result.path, 256) } : {}),
    ...(result.viewport !== undefined ? { viewport: result.viewport } : {}),
    ...(result.steps !== undefined ? { steps: result.steps } : {}),
    consoleErrorCount: result.consoleErrors.length,
    assetErrorCount: result.assetErrors.length,
    ...(result.motionStages !== undefined ? { motionStageCount: result.motionStages.length } : {}),
    metrics: result.metrics,
    truncated: true,
  });
  if (estimateEquivBytes(hardFallback) <= MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES) {
    return hardFallback;
  }
  const failedSteps = (result.steps ?? [])
    .filter((step) => !step.ok)
    .slice(0, 4)
    .map((step) => ({
      index: step.index,
      action: step.action,
      selector: sliceToEquivBytes(step.selector, 96),
      ...(step.reason !== undefined ? { reason: sliceToEquivBytes(step.reason, 160) } : {}),
    }));
  return JSON.stringify({
    ...(result.path !== undefined ? { path: sliceToEquivBytes(result.path, 160) } : {}),
    ...(result.viewport !== undefined ? { viewport: result.viewport } : {}),
    ...(result.steps !== undefined
      ? { stepSummary: { total: result.steps.length, failed: failedSteps } }
      : {}),
    consoleErrorCount: result.consoleErrors.length,
    assetErrorCount: result.assetErrors.length,
    ...(result.motionStages !== undefined ? { motionStageCount: result.motionStages.length } : {}),
    metrics: result.metrics,
    truncated: true,
  });
}

function appendDataUrlImage(
  content: Array<TextContent | ImageContent>,
  dataUrl: string | undefined,
): void {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return;
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl.trim());
  const mimeType = match?.[1];
  const data = match?.[2];
  if (mimeType !== undefined && data !== undefined) {
    content.push({ type: 'image', mimeType, data });
  }
}

function previewContent(
  summary: string,
  result: PreviewResult,
  includeScreenshot: boolean,
): Array<TextContent | ImageContent> {
  const content: Array<TextContent | ImageContent> = [{ type: 'text', text: summary }];
  const diagnosticsJson = serializeBoundedDiagnostics(result, includeScreenshot);
  if (diagnosticsJson !== null) {
    content.push({ type: 'text', text: diagnosticsJson });
  }
  if (includeScreenshot) {
    appendDataUrlImage(content, result.screenshot);
    appendDataUrlImage(content, result.filmstrip);
  }
  return content;
}

/** Host-injected preview executor. Loads the artifact at `path` and returns
 *  a structured runtime report. Kept distinct from `DoneRuntimeVerifier` so
 *  preview's wire shape can evolve independently from done's lint + console
 *  error contract. */
export type RunPreviewOptions = Omit<PreviewInput, 'vision'> & {
  vision: boolean;
  signal?: AbortSignal;
  /** Run the protected design-system board probe inside `#root` and force navigation/offline guards. */
  boardProbe?: boolean | undefined;
  /** Skip automatic Google Fonts injection and track external network requests. */
  disableRemoteFonts?: boolean | undefined;
};
export type RunPreviewFn = (opts: RunPreviewOptions) => Promise<PreviewResult>;

export function makePreviewTool(
  runPreview: RunPreviewFn,
  opts: { vision?: boolean; allowVision?: boolean } = {},
): AgentTool<typeof PreviewInput, PreviewResult> {
  const defaultVision = opts.vision ?? false;
  const allowVision = opts.allowVision ?? defaultVision;
  return {
    name: 'preview',
    label: 'Preview — render and inspect',
    description:
      'Render the artifact at `path` and return the runtime report: ' +
      'console errors (≤50), failing asset requests (≤20), DOM outline ' +
      '(nodes/width/height/load ms), and — on vision-capable models — a ' +
      'screenshot data URL. Call BEFORE `done` to self-check. ' +
      `Optionally set viewport and up to ${MAX_PREVIEW_STEPS} declarative steps (click/fill/select/press/assert). ` +
      `${STEP_BUDGET_GUIDANCE} ` +
      'Use unique CSS selectors (max 256 chars); fill/value max 2000 chars. ' +
      'select chooses one enabled option by its exact value in a native single-selection <select>; ' +
      'disabled controls/options and multiple selects are rejected. ' +
      'press supports Enter/Escape/Tab. assert requires visible, text (contains), or value (exact); ' +
      'visible:false accepts hidden/absent elements. Steps run in order, stop on first failure, ' +
      'and return evidence plus the final screen, not proof of untested product behavior. ' +
      'Each step has 2 seconds, all steps 20 seconds. No state persists between calls. ' +
      'Budget-bounded; safe to call repeatedly.',
    parameters: PreviewInput,
    async execute(_toolCallId, params, signal): Promise<AgentToolResult<PreviewResult>> {
      const vision = allowVision ? (params.vision ?? defaultVision) : false;
      const motionSample = vision && params.motionSample === true;
      try {
        validatePreviewInput(params);
        const raw = await runPreview({
          ...params,
          vision,
          ...(params.motionSample !== undefined ? { motionSample } : {}),
          ...(signal ? { signal } : {}),
        });
        const normalizedRaw = vision
          ? motionSample
            ? raw
            : (({ filmstrip: _filmstrip, ...rest }) => rest)(raw)
          : (({ screenshot: _screenshot, filmstrip: _filmstrip, imageSize: _imageSize, ...rest }) =>
              rest)(raw);
        const result = trimPreviewResult(normalizedRaw);
        const layoutCount = result.layoutIssues?.length ?? 0;
        const layout =
          layoutCount > 0
            ? `, ${layoutCount} layout ${layoutCount === 1 ? 'issue' : 'issues'}`
            : '';
        const motionNote =
          result.motionStages && result.motionStages.length > 0
            ? `, ${result.motionStages.length} motion ${result.motionStages.length === 1 ? 'stage' : 'stages'}${result.filmstrip ? ' (4-frame filmstrip attached)' : ''}`
            : '';
        const summary = result.ok
          ? `preview ok: ${result.metrics.nodes} nodes, ${result.consoleErrors.length} console errors, ${result.assetErrors.length} asset errors${layout}${motionNote}`
          : `preview failed${result.reason ? `: ${result.reason}` : ''} (${result.consoleErrors.length} console errors, ${result.assetErrors.length} asset errors)`;
        // Keep details compact: strip raw filmstrip base64 from details once attached to content.
        const detailsResult =
          result.filmstrip !== undefined
            ? { ...result, filmstrip: '[attached as image content]' }
            : result;
        return {
          content: previewContent(summary, result, vision),
          details: detailsResult,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new CodesignError(
          `Preview executor failed: ${message}`,
          ERROR_CODES.TOOL_EXECUTION_FAILED,
          {
            cause: err,
          },
        );
      }
    },
  };
}
