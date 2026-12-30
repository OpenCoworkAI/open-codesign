/**
 * Default agent toolset assembly, filesystem mutation tracking, state wrappers,
 * and tool-loop guard formatting for the v0.2 agent runtime.
 */

import path from 'node:path';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { NativeSearchOptions } from '@open-codesign/providers';
import type { ClaudeMemRecallHost, ResearchHost, ResourceStateV1 } from '@open-codesign/shared';
import type { TSchema } from '@sinclair/typebox';
import { modelSupportsConfirmedVision, type PiModel } from './agent-model.js';
import { MAX_DONE_ERROR_ROUNDS } from './agent-prompt.js';
import type { GenerateInput } from './index.js';
import type { CoreLogger } from './logger.js';
import {
  recordDone,
  recordLoadedResource,
  recordMutation,
  recordScaffold,
} from './resource-state.js';
import { availableToolNames } from './tool-manifest.js';
import { makeAskTool } from './tools/ask.js';
import { makeClaudeMemRecallTool } from './tools/claude-mem-recall.js';
import { makeDecomposeToUiKitTool } from './tools/decompose-to-ui-kit.js';
import { type DoneDetails, type DoneRuntimeVerifier, makeDoneTool } from './tools/done.js';
import {
  type MakeExploreContextToolOptions,
  makeExploreContextTool,
} from './tools/explore-context.js';
import {
  type GenerateImageAssetFn,
  makeGenerateImageAssetTool,
} from './tools/generate-image-asset.js';
import { makeInspectWorkspaceTool } from './tools/inspect-workspace.js';
import { makePreviewTool } from './tools/preview.js';
import { makeScaffoldTool, type ScaffoldDetails } from './tools/scaffold.js';
import { makeSetTitleTool } from './tools/set-title.js';
import { makeSetTodosTool } from './tools/set-todos.js';
import { makeSkillTool } from './tools/skill.js';
import { makeTextEditorTool, type TextEditorFsCallbacks } from './tools/text-editor.js';
import { makeTweaksTool } from './tools/tweaks.js';
import { makeVerifyUiKitParityTool } from './tools/verify-ui-kit-parity.js';
import {
  type JudgeVisualParityFn,
  makeVerifyUiKitVisualParityTool,
  type RenderUiKitFn,
} from './tools/verify-ui-kit-visual-parity.js';
import { makeWebResearchTools } from './tools/web-research.js';

export function trackFsMutations(
  fs: TextEditorFsCallbacks,
  resourceState: ResourceStateV1,
  signal?: AbortSignal,
): TextEditorFsCallbacks {
  const viewImage = fs.viewImage;
  const listReferenceImages = fs.listReferenceImages;
  const readVirtualPage = fs.readVirtualPage;
  const isReadOnlyPath = fs.isReadOnlyPath;
  const listVirtualDir = fs.listVirtualDir;
  return {
    view: (filePath) => fs.view(filePath),
    ...(viewImage ? { viewImage: (filePath, opts) => viewImage(filePath, opts) } : {}),
    ...(listReferenceImages ? { listReferenceImages: () => listReferenceImages() } : {}),
    ...(readVirtualPage
      ? { readVirtualPage: (filePath, viewRange) => readVirtualPage(filePath, viewRange) }
      : {}),
    ...(isReadOnlyPath ? { isReadOnlyPath: (filePath) => isReadOnlyPath(filePath) } : {}),
    ...(listVirtualDir ? { listVirtualDir: (dir) => listVirtualDir(dir) } : {}),
    listDir: (dir) => fs.listDir(dir),
    async create(filePath, content) {
      signal?.throwIfAborted();
      const result = await fs.create(filePath, content);
      recordMutation(resourceState);
      return result;
    },
    async strReplace(filePath, oldStr, newStr) {
      signal?.throwIfAborted();
      const result = await fs.strReplace(filePath, oldStr, newStr);
      recordMutation(resourceState);
      return result;
    },
    async insert(filePath, line, text) {
      signal?.throwIfAborted();
      const result = await fs.insert(filePath, line, text);
      recordMutation(resourceState);
      return result;
    },
  };
}

function wrapSkillState(
  tool: AgentTool<TSchema, unknown>,
  resourceState: ResourceStateV1,
): AgentTool<TSchema, unknown> {
  return {
    ...tool,
    async execute(...args): Promise<AgentToolResult<unknown>> {
      const result = await tool.execute(...args);
      const details = result.details as { name?: unknown; status?: unknown } | undefined;
      if (details?.status === 'loaded' && typeof details.name === 'string') {
        recordLoadedResource(resourceState, details.name);
      }
      return result;
    },
  };
}

function wrapScaffoldState(
  tool: AgentTool<TSchema, unknown>,
  resourceState: ResourceStateV1,
): AgentTool<TSchema, unknown> {
  return {
    ...tool,
    async execute(...args): Promise<AgentToolResult<unknown>> {
      const result = await tool.execute(...args);
      const details = result.details as ScaffoldDetails | undefined;
      if (details && 'ok' in details && details.ok === true && 'destPath' in details) {
        recordScaffold(resourceState, {
          kind: details.kind,
          destPath: details.destPath,
          bytes: details.bytes,
        });
      }
      return result;
    },
  };
}

function wrapDoneState(
  tool: AgentTool<TSchema, unknown>,
  resourceState: ResourceStateV1,
  onDone?: ((details: DoneDetails) => void) | undefined,
  progress = { errorRounds: 0 },
): AgentTool<TSchema, unknown> {
  return {
    ...tool,
    executionMode: 'sequential',
    async execute(...args): Promise<AgentToolResult<unknown>> {
      const result = await tool.execute(...args);
      const details = result.details as DoneDetails | undefined;
      if (details) {
        onDone?.(details);
        recordDone(resourceState, {
          status: details.status,
          path: details.path,
          errorCount: details.errors.length,
        });
        if (details.status === 'ok') {
          progress.errorRounds = 0;
        } else {
          progress.errorRounds += 1;
          if (progress.errorRounds >= MAX_DONE_ERROR_ROUNDS) {
            return {
              ...result,
              content: [{ type: 'text', text: formatDoneRepairLimitText(details) }],
              terminate: true,
            };
          }
        }
      }
      return result;
    },
  };
}

function formatDoneRepairLimitText(details: DoneDetails): string {
  const remainingErrors =
    details.errors.length === 0
      ? ['- done() still reported errors, but no actionable verifier details were returned.']
      : details.errors.map(
          (error) => `- ${error.message}${error.lineno ? ` (line ${error.lineno})` : ''}`,
        );
  return [
    'has_errors',
    `Repair limit reached after ${MAX_DONE_ERROR_ROUNDS} done() error rounds.`,
    'STOP. Do not call done, preview, edit, or any other tool again.',
    'The host will keep the workspace files and report verification failure. Do not claim the design is ready.',
    '',
    'Remaining verifier output:',
    ...remainingErrors,
  ].join('\n');
}

export interface ToolLoopHalt {
  cycle: string[];
  repeats: number;
}

function repeatedCallsPredicate({ cycle, repeats }: ToolLoopHalt): string {
  const names = cycle.map((name) => `\`${name}\``).join(' → ');
  return cycle.length === 1
    ? `called ${names} with the same arguments ${repeats} times in a row`
    : `made the same sequence of calls (${names}) ${repeats} times in a row`;
}

export function formatToolLoopWarning(loop: ToolLoopHalt): string {
  return [
    `You have ${repeatedCallsPredicate(loop)}.`,
    'Repeating it will not change the result.',
    'Change your approach: use different arguments or a different tool, or stop and tell the user what is blocking you.',
  ].join(' ');
}

export function formatToolLoopHalt(loop: ToolLoopHalt): string {
  return [
    `You have ${repeatedCallsPredicate(loop)}.`,
    'STOP. Do not call any tool again.',
    'The host is ending this run and keeping the workspace files. Do not claim the design is ready.',
  ].join(' ');
}

export function formatToolLoopIncomplete(loop: ToolLoopHalt): string {
  return [
    `The run was stopped because the model ${repeatedCallsPredicate(loop)}.`,
    'The workspace files have been kept, but the design may be incomplete. Retry with a different instruction, or continue the run.',
  ].join('\n');
}

export interface AssembleAgentToolsOptions {
  input: GenerateInput;
  piModel: PiModel;
  confirmedVision: boolean;
  trackedFs: TextEditorFsCallbacks | undefined;
  resourceState: ResourceStateV1;
  loadedSkills: Set<string>;
  viewedFullFileCounts: Map<string, number>;
  doneProgress: { errorRounds: number };
  onDoneDetails: (details: DoneDetails) => void;
  runtimeVerify?: DoneRuntimeVerifier | undefined;
  generateImageAsset?: GenerateImageAssetFn | undefined;
  renderUiKit?: RenderUiKitFn | undefined;
  judgeVisualParity?: JudgeVisualParityFn | undefined;
  research?: ResearchHost | undefined;
  claudeMem?: { host: ClaudeMemRecallHost; project: string } | undefined;
  nativeSearch?: NativeSearchOptions | undefined;
  exploreContext?: MakeExploreContextToolOptions | undefined;
  overrideTools?: AgentTool<TSchema, unknown>[] | undefined;
  log: CoreLogger;
  assertNotCancelled: (signal?: AbortSignal) => void;
}

export interface AssembledAgentTools {
  tools: AgentTool<TSchema, unknown>[];
  researchTools: AgentTool<TSchema, unknown>[];
}

export function assembleAgentTools(options: AssembleAgentToolsOptions): AssembledAgentTools {
  const {
    input,
    piModel,
    confirmedVision,
    trackedFs,
    resourceState,
    loadedSkills,
    viewedFullFileCounts,
    doneProgress,
    onDoneDetails,
    runtimeVerify,
    generateImageAsset,
    renderUiKit,
    judgeVisualParity,
    research,
    claudeMem,
    nativeSearch,
    exploreContext,
    overrideTools,
    log,
    assertNotCancelled,
  } = options;

  // Assemble the toolset. Caller can pass an explicit list (including []) to
  // override the default. Defaults:
  //   - set_title / set_todos / skill / scaffold (always — no deps)
  //   - str_replace_based_edit_tool + done (when fs callbacks are provided)
  //
  // Network tools use a main-process permissioned service; no credentials enter core.
  const skillsBuiltinDir = input.templatesRoot
    ? path.join(input.templatesRoot, 'skills')
    : undefined;
  const scaffoldsRoot = input.templatesRoot ? path.join(input.templatesRoot, 'scaffolds') : null;
  const brandRefsRoot = input.templatesRoot ? path.join(input.templatesRoot, 'brand-refs') : null;
  const getWorkspaceRoot = () => input.getWorkspaceRoot?.() ?? input.workspaceRoot ?? null;

  const defaultToolsByName = new Map<string, AgentTool<TSchema, unknown>>();
  defaultToolsByName.set('set_title', makeSetTitleTool() as unknown as AgentTool<TSchema, unknown>);
  defaultToolsByName.set('set_todos', makeSetTodosTool() as unknown as AgentTool<TSchema, unknown>);
  defaultToolsByName.set(
    'skill',
    wrapSkillState(
      makeSkillTool({
        dedup: loadedSkills,
        skillsRoot: skillsBuiltinDir ?? null,
        brandRefsRoot,
      }) as unknown as AgentTool<TSchema, unknown>,
      resourceState,
    ),
  );
  defaultToolsByName.set(
    'scaffold',
    wrapScaffoldState(
      makeScaffoldTool(getWorkspaceRoot, () => scaffoldsRoot, {
        ...(input.onScaffolded ? { onScaffolded: input.onScaffolded } : {}),
        ...(trackedFs?.isReadOnlyPath ? { isReadOnlyDestPath: trackedFs.isReadOnlyPath } : {}),
      }) as unknown as AgentTool<TSchema, unknown>,
      resourceState,
    ),
  );
  if (trackedFs) {
    defaultToolsByName.set(
      'str_replace_based_edit_tool',
      makeTextEditorTool(trackedFs, {
        viewCountByPath: viewedFullFileCounts,
        supportsVision: confirmedVision,
      }) as unknown as AgentTool<TSchema, unknown>,
    );
    defaultToolsByName.set(
      'done',
      wrapDoneState(
        makeDoneTool(trackedFs, runtimeVerify, {
          requireDesignMd: true,
        }) as unknown as AgentTool<TSchema, unknown>,
        resourceState,
        onDoneDetails,
        doneProgress,
      ),
    );
    defaultToolsByName.set(
      'decompose_to_ui_kit',
      makeDecomposeToUiKitTool(trackedFs, log) as unknown as AgentTool<TSchema, unknown>,
    );
    defaultToolsByName.set(
      'verify_ui_kit_parity',
      makeVerifyUiKitParityTool(trackedFs, log) as unknown as AgentTool<TSchema, unknown>,
    );
    if (renderUiKit && judgeVisualParity) {
      defaultToolsByName.set(
        'verify_ui_kit_visual_parity',
        makeVerifyUiKitVisualParityTool(
          trackedFs,
          renderUiKit,
          judgeVisualParity,
          log,
        ) as unknown as AgentTool<TSchema, unknown>,
      );
    }
  }
  if (input.runPreview) {
    const vision = modelSupportsConfirmedVision(piModel.provider, input.wire, piModel.id);
    defaultToolsByName.set(
      'preview',
      makePreviewTool(input.runPreview, {
        vision,
        allowVision: vision,
      }) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  if (generateImageAsset) {
    defaultToolsByName.set(
      'generate_image_asset',
      makeGenerateImageAssetTool(generateImageAsset, trackedFs, log) as unknown as AgentTool<
        TSchema,
        unknown
      >,
    );
  }
  if (input.inspectWorkspace) {
    defaultToolsByName.set(
      'inspect_workspace',
      makeInspectWorkspaceTool(input.inspectWorkspace) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  if (exploreContext) {
    defaultToolsByName.set(
      'explore_context',
      makeExploreContextTool(exploreContext) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  if (input.readWorkspaceFiles) {
    defaultToolsByName.set(
      'tweaks',
      makeTweaksTool(input.readWorkspaceFiles) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  if (input.askBridge) {
    defaultToolsByName.set(
      'ask',
      makeAskTool(input.askBridge) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  const researchTools = research
    ? makeWebResearchTools(research).filter((tool) => !nativeSearch || tool.name !== 'web_search')
    : [];
  for (const tool of researchTools) defaultToolsByName.set(tool.name, tool);
  if (claudeMem) {
    defaultToolsByName.set(
      'claude_mem_recall',
      makeClaudeMemRecallTool(claudeMem.host, {
        defaultProject: claudeMem.project,
      }) as unknown as AgentTool<TSchema, unknown>,
    );
  }
  const defaultTools = availableToolNames({
    research: research !== undefined,
    exploreContext: exploreContext !== undefined,
    claudeMem: claudeMem !== undefined,
    fs: trackedFs !== undefined,
    preview: input.runPreview !== undefined,
    image: generateImageAsset !== undefined,
    workspaceInspector: input.inspectWorkspace !== undefined,
    workspaceReader: input.readWorkspaceFiles !== undefined,
    ask: input.askBridge !== undefined,
  })
    .map((name) => defaultToolsByName.get(name))
    .filter((tool): tool is AgentTool<TSchema, unknown> => tool !== undefined);
  const tools = (overrideTools ?? defaultTools)
    .filter((tool) => !nativeSearch || tool.name !== 'web_search')
    .map((tool) => ({
      ...tool,
      async execute(...args: Parameters<typeof tool.execute>) {
        assertNotCancelled(args[2]);
        return tool.execute(...args);
      },
    }));
  return { tools, researchTools };
}
