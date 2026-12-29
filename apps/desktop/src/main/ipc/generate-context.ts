import type {
  GenerateImageAssetRequest,
  GenerateImageAssetResult,
  generateViaAgent,
} from '@open-codesign/core';
import {
  complete,
  generateImage,
  type NativeSearchSource,
  type NativeSearchUpdate,
} from '@open-codesign/providers';
import type { Config, ResearchHost } from '@open-codesign/shared';
import type { AgentStreamEvent } from '../../preload/index';
import { getCodexTokenStore } from '../codex-oauth-ipc';
import { resolveImageGenerationConfig, toGenerateImageOptions } from '../image-generation-settings';
import { makeJudgeVisualParity } from '../judge-visual-parity';
import { getLogger } from '../logger';
import { loadMemoryContext } from '../memory-ipc';
import { getApiKeyForProvider, hasApiKeyForProvider } from '../onboarding-ipc';
import { preparePromptContext } from '../prompt-context';
import { resolveActiveApiKey, resolveCredentialForProvider } from '../resolve-api-key';
import {
  appendSessionNativeSearchMessage,
  getLatestAgentBaseline,
  type listSessionChatMessages,
  readSessionNativeSearchMessages,
  type SessionChatStoreOptions,
} from '../session-chat';
import type { Database } from '../snapshots-db';
import type { createWebResearchAuthorization } from '../web-research';
import { publicWebUrl, sourceFor } from '../web-research-network';
import type { createWebResearchRun } from '../web-research-run';
import { captureRawWorkspaceBaseline, computeWorkspaceChangesSummary } from '../workspace-baseline';
import { withStableWorkspacePath } from '../workspace-path-lock';
import { allocateAssetPath } from './runtime-fs';

export const APPLY_COMMENT_HISTORY_BUDGET_CHARS = 6_000;

/**
 * Whether outbound pi-ai requests for the given provider should bypass TLS
 * certificate verification. True only for non-built-in providers whose
 * persisted entry opts in via `tlsRejectUnauthorized: true`. Built-in
 * providers force-ignore the flag (security floor — see issue #229).
 */
export function resolveTlsBypassFor(cfg: Config, providerId: string): boolean {
  const entry = cfg.providers?.[providerId];
  return entry !== undefined && entry.builtin !== true && entry.tlsRejectUnauthorized === true;
}

export function isAutoDesignTitle(name: string | undefined): boolean {
  return name === 'Untitled design' || /^Untitled design \d+$/.test(name ?? '');
}

function chatRowText(row: ReturnType<typeof listSessionChatMessages>[number]): string {
  const payload = row.payload as { text?: unknown };
  return typeof payload.text === 'string' ? payload.text : '';
}

function comparablePromptText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function isCurrentPromptEcho(
  row: ReturnType<typeof listSessionChatMessages>[number],
  currentPrompt: string,
): boolean {
  if (row.kind !== 'user') return false;
  const rowText = comparablePromptText(chatRowText(row));
  if (rowText.length === 0) return false;
  const promptText = comparablePromptText(currentPrompt);
  return promptText === rowText || promptText.endsWith(rowText);
}

export function dropCurrentPromptEchoFromChatRows(
  chatRows: ReturnType<typeof listSessionChatMessages>,
  currentPrompt: string,
): ReturnType<typeof listSessionChatMessages> {
  const last = chatRows.at(-1);
  if (last === undefined || !isCurrentPromptEcho(last, currentPrompt)) return chatRows;
  return chatRows.slice(0, -1);
}

export function resolveActiveApiKeyFromState(providerId: string): Promise<string> {
  return resolveActiveApiKey(providerId, {
    getCodexAccessToken: () => getCodexTokenStore().getValidAccessToken(),
    getApiKeyForProvider,
  });
}

export function resolveApiKeyForActive(providerId: string, allowKeyless: boolean): Promise<string> {
  return resolveCredentialForProvider(providerId, allowKeyless, {
    getCodexAccessToken: () => getCodexTokenStore().getValidAccessToken(),
    getApiKeyForProvider,
    hasApiKeyForProvider,
  });
}

export async function computeWorkspaceChangesForDesign(options: {
  db: Database | null;
  requireChatStore: () => SessionChatStoreOptions;
  designId: string;
  workspaceRoot: string;
  generationId: string;
  logIpc: ReturnType<typeof getLogger>;
}): Promise<string | undefined> {
  const { db, requireChatStore, designId, workspaceRoot, generationId, logIpc } = options;
  if (db === null) return undefined;
  try {
    const baseline = getLatestAgentBaseline(requireChatStore(), designId);
    if (baseline === null) return undefined;
    const current = await captureRawWorkspaceBaseline(workspaceRoot, generationId);
    return computeWorkspaceChangesSummary(baseline, current) ?? undefined;
  } catch (err) {
    logIpc.warn('workspace.baseline.diff.fail', {
      generationId,
      designId,
      message: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

export async function prepareWorkspaceGenerationContext(options: {
  db: Database | null;
  requireChatStore: () => SessionChatStoreOptions;
  requireWorkspaceRootForDesign: (designId: string | undefined) => {
    designId: string;
    workspaceRoot: string;
  };
  designId: string;
  generationId: string;
  attachments: Parameters<typeof preparePromptContext>[0]['attachments'];
  referenceUrl: Parameters<typeof preparePromptContext>[0]['referenceUrl'];
  memoryEnabled: boolean;
  logIpc: ReturnType<typeof getLogger>;
}) {
  const {
    db,
    requireChatStore,
    requireWorkspaceRootForDesign,
    designId: requestedDesignId,
    generationId,
    attachments,
    referenceUrl,
    memoryEnabled,
    logIpc,
  } = options;
  return withStableWorkspacePath(requestedDesignId, async () => {
    const { designId, workspaceRoot } = requireWorkspaceRootForDesign(requestedDesignId);
    const promptContext = await preparePromptContext({
      attachments,
      referenceUrl,
      workspaceRoot,
    });
    let memoryContext: Awaited<ReturnType<typeof loadMemoryContext>> | undefined;
    let memoryLoadWarning: string | undefined;
    if (memoryEnabled) {
      try {
        memoryContext = await loadMemoryContext(workspaceRoot);
      } catch (err) {
        memoryLoadWarning = `Project memory unavailable: ${err instanceof Error ? err.message : String(err)}`;
        logIpc.warn('memory.load.fail', {
          generationId,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
    const workspaceChangesContext = await computeWorkspaceChangesForDesign({
      db,
      requireChatStore,
      designId,
      workspaceRoot,
      generationId,
      logIpc,
    });
    return {
      designId,
      workspaceRoot,
      promptContext,
      memoryContext,
      memoryLoadWarning,
      workspaceChangesContext,
    };
  });
}

export async function createWorkspaceImageAssetGenerator(options: {
  cfg: Config | null;
  generationId: string;
  fsMap: Map<string, string>;
}): Promise<
  | ((
      request: GenerateImageAssetRequest,
      signal?: AbortSignal,
    ) => Promise<GenerateImageAssetResult>)
  | undefined
> {
  const { cfg, generationId: id, fsMap } = options;
  const imageConfig = cfg ? await resolveImageGenerationConfig(cfg) : null;
  if (!imageConfig) return undefined;
  const imageLog = getLogger('image-generation');
  return async (
    request: GenerateImageAssetRequest,
    signal?: AbortSignal,
  ): Promise<GenerateImageAssetResult> => {
    const started = Date.now();
    const genOptions = toGenerateImageOptions(
      imageConfig,
      request.prompt,
      signal,
      request.aspectRatio,
    );
    imageLog.info('provider.request', {
      generationId: id,
      provider: genOptions.provider,
      model: genOptions.model,
      size: genOptions.size,
      aspectRatio: request.aspectRatio ?? 'default',
      purpose: request.purpose,
      quality: genOptions.quality,
      outputFormat: genOptions.outputFormat,
      promptChars: genOptions.prompt.length,
    });
    try {
      const image = await generateImage(genOptions);
      const path = allocateAssetPath(fsMap, request, image.mimeType);
      imageLog.info('provider.ok', {
        generationId: id,
        provider: image.provider,
        model: image.model,
        path,
        ms: Date.now() - started,
        revised: image.revisedPrompt !== undefined,
      });
      return {
        path,
        dataUrl: image.dataUrl,
        mimeType: image.mimeType,
        model: image.model,
        provider: image.provider,
        ...(image.revisedPrompt !== undefined ? { revisedPrompt: image.revisedPrompt } : {}),
      };
    } catch (err) {
      imageLog.warn('provider.fail', {
        generationId: id,
        provider: genOptions.provider,
        model: genOptions.model,
        ms: Date.now() - started,
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };
}

export function createVisualParityJudge(
  input: Parameters<typeof generateViaAgent>[0],
  requestTimeoutMs: number,
) {
  return makeJudgeVisualParity(
    async ({ systemPrompt, userText, userImages, maxTokens, signal: judgeSignal }) => {
      const judgeMessages = [
        { role: 'system' as const, content: systemPrompt },
        { role: 'user' as const, content: userText },
      ];
      const judgeOpts: Parameters<typeof complete>[2] = {
        apiKey: input.apiKey ?? '',
        maxTokens,
        timeoutMs: requestTimeoutMs,
        userImages,
        ...(input.baseUrl ? { baseUrl: input.baseUrl } : {}),
        ...(input.wire ? { wire: input.wire } : {}),
        ...(input.httpHeaders ? { httpHeaders: input.httpHeaders } : {}),
        ...(judgeSignal ? { signal: judgeSignal } : {}),
      };
      const result = await complete(input.model, judgeMessages, judgeOpts);
      return { content: result.content, costUsd: result.costUsd };
    },
  );
}

export function createNativeSearchDeps(options: {
  generationId: string;
  designId: string;
  researchRun: ReturnType<typeof createWebResearchRun>;
  authorizeResearch: ReturnType<typeof createWebResearchAuthorization>;
  research: ResearchHost;
  signal: AbortSignal | undefined;
  chatStoreOptions: () => SessionChatStoreOptions | null;
  requireChatStore: () => SessionChatStoreOptions;
  sendEvent: (event: AgentStreamEvent) => void;
}) {
  const {
    generationId: id,
    designId,
    researchRun,
    authorizeResearch,
    research,
    signal,
    chatStoreOptions,
    requireChatStore,
    sendEvent,
  } = options;
  const isNativeSearch = researchRun.settings.enabled && researchRun.route.mode === 'native-tool';
  if (
    !isNativeSearch ||
    (researchRun.route.service !== 'openai' && researchRun.route.service !== 'anthropic')
  ) {
    return {};
  }
  const baseCtx = { designId, generationId: id } as const;
  const nativeRequestsStarted = new Set<number>();
  return {
    nativeSearchHistory: chatStoreOptions()
      ? readSessionNativeSearchMessages(requireChatStore(), designId)
      : [],
    nativeSearch: {
      provider: researchRun.route.service,
      maxRequests: researchRun.maxNativeRequests,
      authorize: authorizeResearch,
      saveSources: async (sources: NativeSearchSource[]) => {
        const records = sources.flatMap((source) => {
          try {
            return [
              {
                ...sourceFor(publicWebUrl(source.url).href, new Date().toISOString()),
                title: source.title,
                excerpt: source.excerpt,
                provider: researchRun.route.service ?? '',
                retrieval: 'native-tool' as const,
                ...(source.callId ? { callId: source.callId } : {}),
                ...(source.citations ? { citations: source.citations } : {}),
              },
            ];
          } catch {
            return [];
          }
        });
        await research.saveNativeSources?.(records, signal);
      },
      persistMessage: (message: import('@earendil-works/pi-ai').AssistantMessage) => {
        const store = chatStoreOptions();
        if (store) appendSessionNativeSearchMessage(store, designId, message);
      },
      onUpdate: (update: NativeSearchUpdate) => {
        const toolCallId = `${id}-native-search-${update.requests}`;
        if (!nativeRequestsStarted.has(update.requests)) {
          nativeRequestsStarted.add(update.requests);
          sendEvent({
            ...baseCtx,
            type: 'tool_call_start',
            toolName: 'native_web_search',
            toolCallId,
            args: {
              provider: update.provider,
              requests: update.requests,
              maxRequests: update.maxRequests,
            },
          });
        }
        sendEvent({
          ...baseCtx,
          type: 'tool_call_result',
          toolName: 'native_web_search',
          toolCallId,
          status: 'done',
          result: update,
        });
      },
    },
  };
}
