/**
 * Per-turn prompt assembly, workspace brief generation, DESIGN.md validation,
 * and attachment image block conversion for the v0.2 agent runtime.
 */

import type { AgentEvent } from '@earendil-works/pi-agent-core';
import type { ImageContent as PiAiImageContent } from '@earendil-works/pi-ai';
import {
  CodesignError,
  DEFAULT_SOURCE_ENTRY,
  ERROR_CODES,
  formatDesignMdForPrompt,
  LEGACY_SOURCE_ENTRY,
  validateDesignMd,
} from '@open-codesign/shared';
import type { PiModel } from './agent-model.js';
import type { GenerateInput } from './index.js';
import type { TextEditorFsCallbacks } from './tools/text-editor.js';

export const MAX_DONE_ERROR_ROUNDS = 3;

export function isAutoDesignName(name: string | undefined): boolean {
  return name === 'Untitled design' || /^Untitled design \d+$/.test(name ?? '');
}

export function autoTitleFromPrompt(prompt: string): string {
  const condensed = prompt.replace(/\s+/g, ' ').trim();
  if (condensed.length === 0) return 'Untitled design';
  return condensed.length > 40 ? `${condensed.slice(0, 40).trimEnd()}…` : condensed;
}

export function emitPreflightSetTitle(
  onEvent: ((event: AgentEvent) => void) | undefined,
  title: string,
): void {
  if (!onEvent) return;
  const toolCallId = 'host-set-title';
  onEvent({
    type: 'tool_execution_start',
    toolCallId,
    toolName: 'set_title',
    args: { title },
  } as AgentEvent);
  onEvent({
    type: 'tool_execution_end',
    toolCallId,
    toolName: 'set_title',
    isError: false,
    result: {
      content: [{ type: 'text', text: `Title set: ${title}` }],
      details: { title },
    },
  } as AgentEvent);
}

function imageDataUrlToContent(dataUrl: string): PiAiImageContent | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl.trim());
  if (match === null) return null;
  const mimeType = match[1];
  const data = match[2];
  if (mimeType === undefined || data === undefined || !mimeType.startsWith('image/')) return null;
  return { type: 'image', data, mimeType };
}

export function attachmentImagesForModel(input: GenerateInput, model: PiModel): PiAiImageContent[] {
  if (!model.input.includes('image')) return [];
  return (input.attachments ?? []).flatMap((attachment) => {
    if (!attachment.imageDataUrl) return [];
    const image = imageDataUrlToContent(attachment.imageDataUrl);
    return image === null ? [] : [image];
  });
}

export function agenticToolGuidance(input: {
  inspectWorkspace: boolean;
  exploreContext?: boolean;
}): string {
  return [
    '## Host tool contract',
    '- Call `set_title` once as the first tool call when the current design title is an auto-generated placeholder; do not rename an existing titled design unless requested.',
    '- Use `set_todos` for dependent multi-step work.',
    ...(input.inspectWorkspace
      ? [
          '- When the brief includes workspace files or references, call `inspect_workspace` before editing, then read the relevant files.',
        ]
      : []),
    ...(input.exploreContext
      ? [
          '- For high-noise read-only exploration (multiple webpages, large reference archives, or scanning many workspace files), prefer `explore_context(goal, scope)` so raw noise stays out of this conversation; use `str_replace_based_edit_tool` (`command="view"`) directly for a single known file.',
        ]
      : []),
    `- Write the primary visual design source to \`${DEFAULT_SOURCE_ENTRY}\` using \`str_replace_based_edit_tool\`; document-only outputs need no visual shell.`,
    '- Use `create` for new files; follow-up edits use `view`, `str_replace`, or `insert`.',
    '- Before editing an existing file, `view` its current contents in this run. Keep `old_str` small and unique. Successful edits need no redundant readback; inspect when subsequent work needs context.',
    '- Honor explicit user declines of EDITMODE tweak controls, generated bitmap assets, or motion/animations (do not create controls/call `tweaks()`, call `generate_image_asset`, or add `<MotionStage>` / `VIDEO_CONFIG` / animation loops when explicitly declined). Use `tweaks()` after implementing source-backed bindings when controls are requested or improve iteration, preserve requested visual direction, and maintain `DESIGN.md` for reusable systems.',
    '- Use only available tools and their live schemas. Batch independent reads; sequence dependent edits and preview checks.',
    `- After the final relevant source mutation, use \`preview(path)\` when available, then \`done(path)\`. If done reports errors, repair them, but stop after ${MAX_DONE_ERROR_ROUNDS} error rounds and report the unresolved failure.`,
  ].join('\n');
}

export function validateAndFormatProjectDesignContext(context: GenerateInput['projectContext']): {
  formattedDesignMd?: string | undefined;
  invalidDesignMd?: { errors: string[]; raw: string } | undefined;
} {
  if (!context) return {};
  let formattedDesignMd: string | undefined;
  if (context.designMd?.trim()) {
    const findings = validateDesignMd(context.designMd);
    const errors = findings.filter((finding) => finding.severity === 'error');
    if (errors.length > 0) {
      throw new CodesignError(
        `DESIGN.md is not valid Google design.md: ${errors
          .slice(0, 3)
          .map((finding) => `${finding.path}: ${finding.message}`)
          .join('; ')}`,
        ERROR_CODES.CONFIG_SCHEMA_INVALID,
      );
    }
    formattedDesignMd = formatDesignMdForPrompt(context.designMd);
  }
  const invalidDesignMd = context.invalidDesignMd?.raw.trim()
    ? {
        errors: context.invalidDesignMd.errors,
        raw: context.invalidDesignMd.raw,
      }
    : undefined;
  return {
    ...(formattedDesignMd !== undefined ? { formattedDesignMd } : {}),
    ...(invalidDesignMd !== undefined ? { invalidDesignMd } : {}),
  };
}

export function workspaceFiles(fs: TextEditorFsCallbacks | undefined): string[] {
  if (!fs) return [];
  return fs
    .listDir('.')
    .filter((file) => file.trim().length > 0)
    .sort((a, b) => a.localeCompare(b));
}

function isVirtualTemplatePath(file: string): boolean {
  const normalized = file.replace(/\\/g, '/').toLowerCase();
  return normalized.startsWith('frames/') || normalized.startsWith('skills/');
}

export function sourceCandidates(
  files: readonly string[],
  fs: TextEditorFsCallbacks | undefined,
): string[] {
  if (!fs) return [];
  const candidates = files.filter((file) => {
    if (isVirtualTemplatePath(file)) return false;
    if (!/\.(?:jsx|tsx|html?)$/i.test(file)) return false;
    const viewed = fs.view(file);
    return viewed !== null && viewed.content.trim().length > 0;
  });
  return candidates
    .sort((a, b) => {
      const score = (file: string): number => {
        const lower = file.toLowerCase();
        if (lower === DEFAULT_SOURCE_ENTRY.toLowerCase()) return 0;
        if (lower === 'app.tsx') return 1;
        if (lower === LEGACY_SOURCE_ENTRY.toLowerCase()) return 2;
        if (lower.endsWith('/app.jsx') || lower.endsWith('/app.tsx')) return 3;
        if (lower.endsWith('/index.html')) return 4;
        return 10;
      };
      return score(a) - score(b) || a.localeCompare(b);
    })
    .slice(0, 8);
}

function buildWorkspaceBrief(
  input: GenerateInput,
  fs: TextEditorFsCallbacks | undefined,
  supportsConfirmedVision = false,
): string | null {
  if (!fs) return null;
  const files = workspaceFiles(fs);
  const sources = sourceCandidates(files, fs);
  const hasOtherWorkspaceFiles = files.some((file) => !isVirtualTemplatePath(file));
  const hasDesignMd = fs.view('DESIGN.md') !== null;
  const hasAgentsMd = fs.view('AGENTS.md') !== null;
  const hasSettingsJson = fs.view('.codesign/settings.json') !== null;
  const attachmentCount = input.attachments?.length ?? 0;
  const imageCount = (input.attachments ?? []).filter((file) =>
    file.mediaType?.startsWith('image/'),
  ).length;
  const currentDesignName = input.currentDesignName?.trim();
  const needsTitle = isAutoDesignName(currentDesignName);
  const hasReferenceUrl = input.referenceUrl !== null && input.referenceUrl !== undefined;
  const hasReferenceMaterials = attachmentCount > 0 || hasReferenceUrl;
  const lines = [
    'Workspace context:',
    currentDesignName
      ? `- Current design title: ${currentDesignName}${needsTitle ? ' (auto-generated; call set_title before other tools).' : '.'}`
      : '- Current design title: unknown.',
    sources.length > 0
      ? `- Existing source candidates: ${sources.join(', ')}`
      : hasOtherWorkspaceFiles
        ? `- No visual entry file was found, but available workspace/reference files are already present. Inspect available files before requesting uploads; create ${DEFAULT_SOURCE_ENTRY} for visual/web work, or create the requested document/handoff file for document-first work.`
        : `- No existing design source was found. Create ${DEFAULT_SOURCE_ENTRY} for visual/web work, or create the requested document/handoff file for document-first work.`,
    `- DESIGN.md: ${hasDesignMd ? 'present; treat it as the design baton for this workspace.' : 'absent.'}`,
    `- AGENTS.md: ${hasAgentsMd ? 'present' : 'absent'}`,
    `- .codesign/settings.json: ${hasSettingsJson ? 'present' : 'absent'}`,
    `- Reference materials: attached file(s): ${attachmentCount}; image file(s): ${imageCount}; reference URL: ${hasReferenceUrl ? 'yes' : 'no'}.`,
  ];
  const referenceImages = (fs.listReferenceImages?.() ?? []).slice(0, 6);
  if (referenceImages.length > 0) {
    lines.push(
      supportsConfirmedVision
        ? `- Workspace reference images: ${referenceImages.join(', ')} (call view(path) when you need to inspect an image visually).`
        : `- Workspace reference images: ${referenceImages.join(', ')} (filename hints only — active model does not have confirmed vision).`,
    );
  }
  lines.push(
    needsTitle
      ? sources.length > 0
        ? 'This workspace has source files, but the visible design title is still an auto-generated placeholder. First call `set_title` once, then inspect/view/edit. Preserve and extend existing source unless the user explicitly asks for a rebuild.'
        : hasOtherWorkspaceFiles
          ? `This workspace has no visual entry file yet, but has available files and an auto-generated title. First call \`set_title\` once, then inspect available files before requesting uploads and create ${DEFAULT_SOURCE_ENTRY} for visual/web work or the requested document file for document-first work. Use set_todos for multi-step work.`
          : `This is an empty auto-named workspace. First call \`set_title\` once, then create ${DEFAULT_SOURCE_ENTRY} for visual/web work or the requested document file for document-first work. Use set_todos for multi-step work.`
      : sources.length > 0
        ? 'Before editing existing source files, inspect the workspace when available, then view the current source file. Use set_todos when the edit has multiple steps. Existing-source sequence: optional `set_todos` -> `inspect_workspace` when available -> `view` the source -> `str_replace`/`insert`. For continuation or existing-source turns, do not call `set_title`; preserve and extend the current design unless the user explicitly asks for a rebuild.'
        : hasOtherWorkspaceFiles
          ? `This workspace has no visual entry file yet, but has available files. Inspect available files before requesting uploads; create ${DEFAULT_SOURCE_ENTRY} when the first pass is ready for visual/web work, or create the requested document file for document-first work. Use set_todos for multi-step work.`
          : `This is an empty workspace. For visual/web work, create ${DEFAULT_SOURCE_ENTRY} when the first pass is ready; for document-first work, create the requested document file. Use set_todos for multi-step work.`,
  );
  if (hasDesignMd) {
    lines.push(
      'DESIGN.md is present; read and preserve it as the design baton before changing visual tokens.',
    );
  } else if (sources.length > 0) {
    lines.push(
      'If stable visual decisions emerge across screens, reference-driven work, componentization, or prototype work, create or update a minimal DESIGN.md.',
    );
  }
  if (hasReferenceMaterials) {
    lines.push(
      'Reference materials are available; extract design cues before writing or editing source.',
    );
  }
  return lines.join('\n');
}

export function buildTurnPrompt(
  input: GenerateInput,
  fs: TextEditorFsCallbacks | undefined,
  supportsConfirmedVision = false,
): string {
  const prompt = input.prompt.trim();
  if (input.systemPrompt) return prompt;
  const brief = buildWorkspaceBrief(input, fs, supportsConfirmedVision);
  if (brief === null) return prompt;
  return [brief, '', 'User request:', prompt].join('\n');
}
