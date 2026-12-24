/**
 * Transcript conversion, first-turn side-effect-guarded retry, and post-agent
 * transport/reasoning recovery helpers for the v0.2 agent runtime.
 */

import type { Agent, AgentMessage } from '@earendil-works/pi-agent-core';
import type {
  AssistantMessage as PiAiAssistantMessage,
  ImageContent as PiAiImageContent,
} from '@earendil-works/pi-ai';
import {
  classifyError,
  isProviderAbortedTransportError,
  isTransportLevelError,
  type RetryDecision,
  type RetryReason,
  withBackoff,
} from '@open-codesign/providers';
import type { ChatMessage, ReasoningLevel, WireApi } from '@open-codesign/shared';
import type { PiAssistantMessage, PiModel } from './agent-model.js';
import { remapProviderError } from './errors.js';
import type { CoreLogger } from './logger.js';

const MAX_TRANSPORT_RETRIES = 2;
const MAX_TOTAL_TRANSPORT_RETRIES = 6;

export function isReasoningContentRoundTripError(errorMessage: string | undefined): boolean {
  if (!errorMessage) return false;
  const message = errorMessage.toLowerCase();
  return message.includes('reasoning_content');
}

// Retain the actual delivered instruction and completed tools; continuing must not replay either.
export function stripTerminalAssistantFailure(messages: readonly AgentMessage[]): AgentMessage[] {
  const out = [...messages];
  const last = out[out.length - 1];
  if (
    last?.role === 'assistant' &&
    ((last as PiAssistantMessage).stopReason === 'error' ||
      (last as PiAssistantMessage).stopReason === 'aborted')
  ) {
    out.pop();
  }
  return out;
}

export function messageForIncompleteStop(
  stopReason: 'length' | 'toolUse' | 'error' | 'aborted',
): string {
  if (stopReason === 'length') {
    return 'Agent response stopped before completion because the provider hit the token limit';
  }
  if (stopReason === 'toolUse') {
    return 'Agent stopped with an unresolved tool call';
  }
  if (stopReason === 'aborted') return 'Generation aborted by provider';
  return 'Provider returned an error';
}

export function assistantTextOf(content: PiAssistantMessage['content']): string | undefined {
  const text = content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return text.length > 0 ? text : undefined;
}

export function chatMessageToAgentMessage(
  m: ChatMessage,
  timestamp: number,
  piModel: PiModel,
): AgentMessage {
  if (m.role === 'user') {
    return { role: 'user', content: m.content, timestamp };
  }
  if (m.role === 'assistant') {
    // pi-ai types `api` and `provider` as string unions internal to the SDK.
    // Cast through `unknown` so we don't widen the call-site with `any` while
    // still returning an AgentMessage pi-agent-core accepts verbatim.
    const assistant = {
      role: 'assistant',
      api: piModel.api,
      provider: piModel.provider,
      model: piModel.id,
      content: m.content.length === 0 ? [] : [{ type: 'text', text: m.content }],
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop' as const,
      timestamp,
    };
    return assistant as unknown as AgentMessage;
  }
  // System messages are handled via initialState.systemPrompt — filter upstream.
  return { role: 'user', content: m.content, timestamp };
}

export function findFinalAssistantMessage(
  messages: AgentMessage[],
): PiAssistantMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg && msg.role === 'assistant') {
      return msg as PiAssistantMessage;
    }
  }
  return undefined;
}

export function buildHistoryAgentMessages(options: {
  history: readonly ChatMessage[];
  piModel: PiModel;
  nativeSearchEnabled: boolean;
  nativeSearchHistory?: readonly PiAiAssistantMessage[] | undefined;
}): AgentMessage[] {
  const { history, piModel, nativeSearchEnabled, nativeSearchHistory } = options;
  // Seed the transcript with prior history (already in ChatMessage shape).
  // Persisted native search blocks only make sense attached to the exact
  // assistant turn that produced them. Chat history carries no stable message
  // IDs to link the two, so any visible text that appears more than once (on
  // either the history or the native side) is ambiguous and must fall back to
  // the ordinary translated history rather than replaying a wrong search.
  const savedNativeByText = new Map<string, Array<PiAiAssistantMessage>>();
  for (const message of nativeSearchEnabled ? (nativeSearchHistory ?? []) : []) {
    if (
      message.provider !== piModel.provider ||
      message.api !== piModel.api ||
      message.model !== piModel.id
    ) {
      continue;
    }
    const text = assistantTextOf(message.content);
    if (text === undefined) continue;
    const entries = savedNativeByText.get(text);
    if (entries) entries.push(message);
    else savedNativeByText.set(text, [message]);
  }
  const historyAssistantTextCounts = new Map<string, number>();
  for (const message of history) {
    if (message.role !== 'assistant') continue;
    historyAssistantTextCounts.set(
      message.content,
      (historyAssistantTextCounts.get(message.content) ?? 0) + 1,
    );
  }
  return history.map((m, idx) => {
    const translated = chatMessageToAgentMessage(m, idx + 1, piModel);
    if (m.role !== 'assistant' || !nativeSearchEnabled) return translated;
    if (historyAssistantTextCounts.get(m.content) !== 1) return translated;
    const candidates = savedNativeByText.get(m.content);
    const saved = candidates?.length === 1 ? candidates[0] : undefined;
    if (!saved) return translated;
    const hasClientCalls = saved.content.some((block) => block.type === 'toolCall');
    return saved.nativeSearch &&
      !saved.nativeSearch.paused &&
      saved.stopReason === 'stop' &&
      !hasClientCalls
      ? { ...translated, nativeSearch: saved.nativeSearch }
      : translated;
  });
}

export interface RunInitialPromptOptions {
  agent: Agent;
  userContent: string;
  promptImages: PiAiImageContent[];
  isFirstTurn: boolean;
  admitRun: (run: () => Promise<void>) => Promise<void>;
  signal?: AbortSignal | undefined;
  provider: string;
  wire: WireApi | undefined;
  ctx: { readonly provider: string; readonly modelId: string };
  log: CoreLogger;
  onRetry?: ((info: RetryReason) => void) | undefined;
  sendStart: number;
}

export async function runInitialPromptWithRetry(options: RunInitialPromptOptions): Promise<void> {
  const {
    agent,
    userContent,
    promptImages,
    isFirstTurn,
    admitRun,
    signal,
    provider,
    wire,
    ctx,
    log,
    onRetry,
    sendStart,
  } = options;
  // First-turn-only retry, further guarded by a side-effect check. Multi-turn
  // requests carry half-complete agent state (tool calls mid-flight, transcript
  // accumulated in pi-agent-core's internal loop) — retrying would replay
  // partial progress and corrupt the session. Even on the first turn, retrying
  // is safe only before any assistant message has landed in `agent.state`:
  // once the model has emitted tokens or tool calls, side effects
  // (str_replace_based_edit_tool writes, set_todos state) have already fired
  // and a retry would re-run them.
  // The pre-attempt snapshot of `agent.state.messages.length` lets us detect
  // whether the failed attempt produced any such artefact and, if so, mark the
  // error as non-retryable.
  const RETRY_BLOCKED = Symbol.for('open-codesign.retry.blocked');
  type RetryBlockedError = Error & { [RETRY_BLOCKED]?: true };
  const sendOnce = async (): Promise<void> => {
    const preLen = agent.state.messages.length;
    try {
      await admitRun(() => agent.prompt(userContent, promptImages));
    } catch (err) {
      if (agent.state.messages.length > preLen) {
        const tagged = (err instanceof Error ? err : new Error(String(err))) as RetryBlockedError;
        tagged[RETRY_BLOCKED] = true;
        throw tagged;
      }
      throw err;
    }
  };
  try {
    if (isFirstTurn) {
      const retryOpts: Parameters<typeof withBackoff>[1] = {
        maxRetries: 3,
        classify: (err): RetryDecision => {
          if ((err as RetryBlockedError)[RETRY_BLOCKED]) {
            return { retry: false, reason: 'agent already produced side effects' };
          }
          return classifyError(err);
        },
        onRetry: (info: RetryReason) => {
          log.warn('[generate] step=send_request.retry', {
            ...ctx,
            attempt: info.attempt,
            totalAttempts: info.totalAttempts,
            delayMs: info.delayMs,
            reason: info.reason,
          });
          onRetry?.(info);
        },
      };
      if (signal) retryOpts.signal = signal;
      await withBackoff(sendOnce, retryOpts);
    } else {
      await sendOnce();
    }
  } catch (err) {
    log.error('[generate] step=send_request.fail', {
      ...ctx,
      ms: Date.now() - sendStart,
      errorClass: err instanceof Error ? err.constructor.name : typeof err,
    });
    throw remapProviderError(err, provider, wire);
  }
}

export interface RunPostAgentRecoveryOptions {
  initialAgent: Agent;
  thinkingLevel: ReasoningLevel;
  createRetryAgent: (messages: AgentMessage[], retryThinkingLevel?: ReasoningLevel) => Agent;
  admitRun: (target: Agent, run: () => Promise<void>) => Promise<void>;
  resetCapturedGetApiKeyError: () => void;
  assertNotCancelled: () => void;
  runHalted: () => boolean;
  signal?: AbortSignal | undefined;
  provider: string;
  wire: WireApi | undefined;
  ctx: { readonly provider: string; readonly modelId: string };
  log: CoreLogger;
  onRetry?: ((info: RetryReason) => void) | undefined;
}

export async function runPostAgentRecoveryLoop(
  options: RunPostAgentRecoveryOptions,
): Promise<Agent> {
  const {
    thinkingLevel,
    createRetryAgent,
    admitRun,
    resetCapturedGetApiKeyError,
    assertNotCancelled,
    runHalted,
    signal,
    provider,
    wire,
    ctx,
    log,
    onRetry,
  } = options;
  let agent = options.initialAgent;

  // Post-agent recovery:
  // - Retry transport-level failures from the interrupted user/tool-result boundary.
  //   Reset consecutive retries whenever the resumed run completes additional
  //   messages, bounded by a run-wide total cap so long multi-turn runs survive
  //   isolated transient gateway hiccups without looping infinitely.
  // - Retry reasoning_content round-trip failures once with thinking off,
  //   preserving the current transcript up to the failed provider response.
  let consecutiveTransportRetries = 0;
  let totalTransportRetries = 0;
  let lastRetryCleanCount = -1;
  let reasoningFallbackUsed = false;
  while (true) {
    const checkMsg = findFinalAssistantMessage(agent.state.messages);
    if (!checkMsg || checkMsg.stopReason === 'stop') break;
    if (signal?.aborted || runHalted()) break;

    const shouldRetryWithoutReasoning =
      !reasoningFallbackUsed &&
      thinkingLevel !== 'off' &&
      checkMsg.stopReason === 'error' &&
      isReasoningContentRoundTripError(checkMsg.errorMessage);
    if (shouldRetryWithoutReasoning) {
      reasoningFallbackUsed = true;
      log.warn('[generate] step=reasoning_retry', {
        ...ctx,
        reason: checkMsg.errorMessage,
      });
      onRetry?.({
        attempt: 1,
        totalAttempts: 1,
        delayMs: 0,
        reason: `reasoning retry: ${checkMsg.errorMessage}`,
      });

      const cleanMessages = stripTerminalAssistantFailure(agent.state.messages);
      resetCapturedGetApiKeyError();
      agent = createRetryAgent(cleanMessages, 'off');

      const retryStart = Date.now();
      try {
        const retryAgent = agent;
        await admitRun(retryAgent, () => retryAgent.continue());
      } catch (err) {
        log.error('[generate] step=reasoning_retry.fail', {
          ...ctx,
          ms: Date.now() - retryStart,
          errorClass: err instanceof Error ? err.constructor.name : typeof err,
        });
        throw remapProviderError(err, provider, wire);
      }
      continue;
    }

    const cleanMessages = stripTerminalAssistantFailure(agent.state.messages);
    if (lastRetryCleanCount >= 0 && cleanMessages.length > lastRetryCleanCount) {
      consecutiveTransportRetries = 0;
    }
    if (
      consecutiveTransportRetries >= MAX_TRANSPORT_RETRIES ||
      totalTransportRetries >= MAX_TOTAL_TRANSPORT_RETRIES
    ) {
      break;
    }
    const retryableTransportFailure =
      checkMsg.stopReason === 'error'
        ? isTransportLevelError(checkMsg.errorMessage)
        : checkMsg.stopReason === 'aborted' &&
          isProviderAbortedTransportError(
            checkMsg.errorMessage ?? messageForIncompleteStop(checkMsg.stopReason),
          );
    if (!retryableTransportFailure) break;

    consecutiveTransportRetries++;
    totalTransportRetries++;
    lastRetryCleanCount = cleanMessages.length;
    const delayMs = 750 * consecutiveTransportRetries;
    log.warn('[generate] step=transport_retry', {
      ...ctx,
      attempt: consecutiveTransportRetries,
      totalAttempt: totalTransportRetries,
      maxAttempts: MAX_TRANSPORT_RETRIES,
      delayMs,
      reason: checkMsg.errorMessage,
    });
    onRetry?.({
      attempt: consecutiveTransportRetries,
      totalAttempts: MAX_TRANSPORT_RETRIES,
      totalAttempt: totalTransportRetries,
      maxTotalAttempts: MAX_TOTAL_TRANSPORT_RETRIES,
      delayMs,
      reason: `transport retry: ${checkMsg.errorMessage}`,
    });

    await new Promise<void>((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, delayMs);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    assertNotCancelled();
    if (runHalted()) break;

    resetCapturedGetApiKeyError();
    agent = createRetryAgent(cleanMessages, reasoningFallbackUsed ? 'off' : thinkingLevel);

    const retryStart = Date.now();
    try {
      const retryAgent = agent;
      await admitRun(retryAgent, () => retryAgent.continue());
    } catch (err) {
      log.error('[generate] step=transport_retry.fail', {
        ...ctx,
        attempt: consecutiveTransportRetries,
        totalAttempt: totalTransportRetries,
        ms: Date.now() - retryStart,
        errorClass: err instanceof Error ? err.constructor.name : typeof err,
      });
      throw remapProviderError(err, provider, wire);
    }
  }

  return agent;
}
