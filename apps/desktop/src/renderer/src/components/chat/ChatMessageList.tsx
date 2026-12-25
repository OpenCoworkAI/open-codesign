import { useT } from '@open-codesign/i18n';
import {
  type ChatMessageRow,
  type ChatToolCallPayload,
  type ChatUserPayload,
  formatUsageCacheHitRate,
  formatUsageCost,
  formatUsageTokens,
  totalUsageTokens,
  type UsageTotals,
  usageCacheHitRate,
} from '@open-codesign/shared';
import { FileText } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCodesignStore } from '../../store';
import { AssistantText } from './AssistantText';
import { ErrorDetails } from './ErrorDetails';
import { UserMessage } from './UserMessage';
import { PreparingActivity, WorkingCard } from './WorkingCard';

interface ChatMessageListProps {
  messages: ChatMessageRow[];
  loading: boolean;
  designId?: string | null;
  isGenerating?: boolean;
  activeGenerationId?: string | null;
  liveUsage?: UsageTotals | null;
  empty?: React.ReactNode;
  streamingText?: string | null;
  pendingToolCalls?: ChatToolCallPayload[];
}

interface RenderItem {
  key: string;
  node: React.ReactNode;
  runId?: string;
  usage?: UsageTotals;
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function normalizeUsage(value: unknown): UsageTotals | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    !isFiniteNonNegative(record['inputTokens']) ||
    !isFiniteNonNegative(record['outputTokens']) ||
    !isFiniteNonNegative(record['costUsd'])
  ) {
    return null;
  }
  const cacheReadRaw = record['cacheReadTokens'];
  const cacheWriteRaw = record['cacheWriteTokens'];
  const cacheReadTokens =
    isFiniteNonNegative(cacheReadRaw) && cacheReadRaw > 0 ? cacheReadRaw : undefined;
  const cacheWriteTokens =
    isFiniteNonNegative(cacheWriteRaw) && cacheWriteRaw > 0 ? cacheWriteRaw : undefined;
  const usage: UsageTotals = {
    inputTokens: record['inputTokens'],
    outputTokens: record['outputTokens'],
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    costUsd: record['costUsd'],
  };
  return totalUsageTokens(usage) > 0 || usage.costUsd > 0 ? usage : null;
}

function readRunMeta(payload: unknown): { runId?: string; usage?: UsageTotals } {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const record = payload as Record<string, unknown>;
  const runId =
    typeof record['runId'] === 'string' && record['runId'].length > 0 ? record['runId'] : undefined;
  const usage = normalizeUsage(record['usage']) ?? undefined;
  return {
    ...(runId !== undefined ? { runId } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}

function TurnUsageLine({ usage, testId }: { usage: UsageTotals; testId: string }) {
  const t = useT();
  const tokens = formatUsageTokens(totalUsageTokens(usage));
  const hitRate = usageCacheHitRate(usage);
  const cacheHit = hitRate !== null ? formatUsageCacheHitRate(hitRate) : null;
  const label =
    cacheHit !== null
      ? usage.costUsd > 0
        ? t('sidebar.chat.turnUsageWithCacheAndCost', {
            tokens,
            cacheHit,
            cost: formatUsageCost(usage.costUsd),
          })
        : t('sidebar.chat.turnUsageWithCache', { tokens, cacheHit })
      : usage.costUsd > 0
        ? t('sidebar.chat.turnUsageWithCost', {
            tokens,
            cost: formatUsageCost(usage.costUsd),
          })
        : t('sidebar.chat.turnUsage', { tokens });
  return (
    <p
      data-testid={testId}
      className="mt-[var(--space-1_5)] text-[11px] leading-4 text-[var(--color-text-muted)] tabular-nums"
      style={{ fontFamily: 'var(--font-mono)' }}
    >
      {label}
    </p>
  );
}

/**
 * Walks the chat message stream once and groups every run of consecutive
 * `tool_call` rows — regardless of verbGroup — into a single WorkingCard.
 * The bucket flushes on any non-tool_call row (assistant_text, user, error,
 * artifact_delivered) which gives us a clean per-turn "Working" card followed
 * by a plain assistant prose bubble. Session-replayed history obeys the same
 * grouping because rows are read back in `seq` order.
 */
export function ChatMessageList({
  messages,
  loading,
  designId,
  isGenerating,
  activeGenerationId,
  liveUsage,
  empty,
  streamingText,
  pendingToolCalls,
}: ChatMessageListProps) {
  const t = useT();
  const storeDesignId = useCodesignStore((s) => s.currentDesignId);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const [scrollContainer, setScrollContainer] = useState<HTMLElement | null>(null);

  const setScrollContentRef = useCallback((node: HTMLDivElement | null) => {
    const parent = node?.parentElement ?? null;
    scrollContainerRef.current = parent;
    setScrollContainer(parent);
  }, []);

  const explicitDesignId = designId !== undefined ? designId : storeDesignId;
  const messageDesignId = messages[0]?.designId ?? null;
  const effectiveDesignId = explicitDesignId ?? messageDesignId;
  const prevDesignIdRef = useRef<string | null>(effectiveDesignId);

  useEffect(() => {
    const prev = prevDesignIdRef.current;
    prevDesignIdRef.current = effectiveDesignId;
    if (prev === effectiveDesignId) return;
    if (explicitDesignId === null && prev === null) return;
    stickToBottomRef.current = true;
  }, [effectiveDesignId, explicitDesignId]);

  useEffect(() => {
    if (!scrollContainer) return;
    function onScroll(): void {
      if (!scrollContainer) return;
      const distanceFromBottom =
        scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight;
      stickToBottomRef.current = distanceFromBottom <= 48;
    }
    scrollContainer.addEventListener('scroll', onScroll, { passive: true });
    return () => scrollContainer.removeEventListener('scroll', onScroll);
  }, [scrollContainer]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: intentionally re-scrolls on new messages, streaming text, or design switch
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    // AskModal renders below ChatMessageList in the same scroll container; scrolling
    // bottomRef above it would push an active permission/clarification card below the fold.
    const askPanel = scrollContainerRef.current?.querySelector<HTMLElement>(
      '[data-codesign-ask-panel]',
    );
    (askPanel ?? bottomRef.current)?.scrollIntoView({ block: 'end' });
  }, [messages.length, streamingText, effectiveDesignId, pendingToolCalls?.length]);

  if (loading && messages.length === 0 && !streamingText) {
    return (
      <div className="text-[var(--text-sm)] text-[var(--color-text-muted)]">
        {t('common.loading')}
      </div>
    );
  }

  if (messages.length === 0 && !streamingText) {
    return <>{empty}</>;
  }

  const items: RenderItem[] = [];
  let bucket: {
    calls: ChatToolCallPayload[];
    firstSeq: number;
    runId?: string;
    usage?: UsageTotals;
  } | null = null;

  const flush = (nextMessageIndex: number) => {
    if (!bucket || bucket.calls.length === 0) {
      bucket = null;
      return;
    }
    const cur = bucket;
    let sawDeliveryOrReply = false;
    let sawTurnError = false;
    for (let j = nextMessageIndex; j < messages.length; j += 1) {
      const upcoming = messages[j];
      if (!upcoming) continue;
      if (upcoming.kind === 'user') break;
      if (upcoming.kind === 'error') sawTurnError = true;
      if (upcoming.kind === 'assistant_text' || upcoming.kind === 'artifact_delivered') {
        sawDeliveryOrReply = true;
      }
    }
    const turnRecovered = sawDeliveryOrReply && !sawTurnError;
    items.push({
      key: `tc-${cur.firstSeq}-${items.length}`,
      node: <WorkingCard calls={cur.calls} recovered={turnRecovered} />,
      ...(cur.runId !== undefined ? { runId: cur.runId } : {}),
      ...(cur.usage !== undefined ? { usage: cur.usage } : {}),
    });
    bucket = null;
  };

  for (let msgIndex = 0; msgIndex < messages.length; msgIndex += 1) {
    const msg = messages[msgIndex];
    if (!msg) continue;
    if (msg.kind === 'tool_call') {
      const call = (msg.payload as ChatToolCallPayload) ?? null;
      if (!call) continue;
      if (!bucket) bucket = { calls: [], firstSeq: msg.seq };
      bucket.calls.push(call);
      const meta = readRunMeta(msg.payload);
      if (meta.runId !== undefined) bucket.runId = meta.runId;
      if (meta.usage !== undefined) bucket.usage = meta.usage;
      continue;
    }

    flush(msgIndex);

    if (msg.kind === 'user') {
      const p = msg.payload as Partial<ChatUserPayload> | undefined;
      items.push({
        key: `u-${msg.seq}-${items.length}`,
        node: (
          <UserMessage
            text={p?.text ?? ''}
            {...(p?.attachments ? { attachments: p.attachments } : {})}
            {...(p?.attachedSkills ? { attachedSkills: p.attachedSkills } : {})}
          />
        ),
      });
    } else if (msg.kind === 'assistant_text') {
      const p = msg.payload as { text?: string };
      const meta = readRunMeta(msg.payload);
      items.push({
        key: `a-${msg.seq}-${items.length}`,
        node: <AssistantText text={p?.text ?? ''} />,
        ...meta,
      });
    } else if (msg.kind === 'artifact_delivered') {
      const p = msg.payload as { filename?: string; createdAt?: string };
      const label = p?.filename ?? t('sidebar.chat.artifactDefaultLabel');
      const meta = readRunMeta(msg.payload);
      items.push({
        key: `art-${msg.seq}-${items.length}`,
        node: (
          <div className="flex items-center gap-[var(--space-2)] rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-3)] py-[var(--space-2)]">
            <FileText
              className="w-[14px] h-[14px] text-[var(--color-text-secondary)] shrink-0"
              aria-hidden
            />
            <span className="text-[12.5px] font-[ui-monospace,Menlo,monospace] text-[var(--color-text-primary)] truncate">
              {label}
            </span>
            <span className="ml-auto text-[11px] text-[var(--color-text-muted)]">
              {t('sidebar.chat.artifactDelivered')}
            </span>
          </div>
        ),
        ...meta,
      });
    } else if (msg.kind === 'error') {
      const p = msg.payload as { message?: string };
      const meta = readRunMeta(msg.payload);
      items.push({
        key: `err-${msg.seq}-${items.length}`,
        node: (
          <div className="rounded-[var(--radius-md)] border border-[var(--color-error)] bg-[var(--color-surface)] px-[var(--space-3)] py-[var(--space-2)] text-[12.5px] font-[var(--font-mono),ui-monospace,Menlo,monospace] text-[var(--color-text-primary)] break-all whitespace-pre-wrap">
            <ErrorDetails message={p?.message ?? t('errors.unknown')} />
          </div>
        ),
        ...meta,
      });
    }
  }

  flush(messages.length);

  const lastIndexByRun = new Map<string, number>();
  const usageByRun = new Map<string, UsageTotals>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item?.runId) continue;
    lastIndexByRun.set(item.runId, i);
    if (item.usage) usageByRun.set(item.runId, item.usage);
  }

  const hasPendingTools = Boolean(pendingToolCalls && pendingToolCalls.length > 0);
  const showStreamingBubble = (() => {
    if (!streamingText || streamingText.length === 0) return false;
    // Defensive dedupe: if the most recent persisted assistant_text is
    // already a prefix-equal/superset of the streaming buffer (the IPC
    // turn_end persisted before the streaming reset landed), skip the
    // ephemeral bubble to avoid showing the same prose twice.
    const lastAssistant = [...messages].reverse().find((m) => m.kind === 'assistant_text');
    const lastText = (lastAssistant?.payload as { text?: string } | undefined)?.text?.trim() ?? '';
    const streamingTrim = streamingText.trim();
    return !(lastText && (lastText === streamingTrim || lastText.startsWith(streamingTrim)));
  })();
  const showPreparing = (() => {
    if (!isGenerating) return false;
    if (streamingText && streamingText.length > 0) return false;
    if (hasPendingTools) return false;
    const last = messages[messages.length - 1];
    return last?.kind === 'user' || last?.kind === 'assistant_text';
  })();

  const activeLiveUsage = isGenerating ? normalizeUsage(liveUsage) : null;
  const hasActiveEphemeralBlock = hasPendingTools || showStreamingBubble || showPreparing;
  const activeRunLastItemIndex =
    isGenerating && activeGenerationId ? lastIndexByRun.get(activeGenerationId) : undefined;
  const attachLiveUsageToLastItem =
    activeLiveUsage !== null && !hasActiveEphemeralBlock && activeRunLastItemIndex !== undefined;

  return (
    <div ref={setScrollContentRef} className="space-y-[var(--space-5)]">
      {items.map((item, index) => {
        const isActiveRun = Boolean(
          isGenerating && activeGenerationId && item.runId === activeGenerationId,
        );
        const settledUsage = item.runId
          ? !isActiveRun && lastIndexByRun.get(item.runId) === index
            ? (usageByRun.get(item.runId) ?? null)
            : null
          : (item.usage ?? null);
        const showInlineLiveUsage = attachLiveUsageToLastItem && index === activeRunLastItemIndex;
        return (
          <div key={item.key}>
            {item.node}
            {settledUsage ? <TurnUsageLine usage={settledUsage} testId="turn-usage" /> : null}
            {showInlineLiveUsage && activeLiveUsage ? (
              <TurnUsageLine usage={activeLiveUsage} testId="live-turn-usage" />
            ) : null}
          </div>
        );
      })}
      {hasActiveEphemeralBlock ? (
        <div key="active-turn" className="space-y-[var(--space-2)]">
          {hasPendingTools && pendingToolCalls ? (
            <div key="pending-tools" className="space-y-[var(--space-1)]">
              <WorkingCard calls={pendingToolCalls} />
            </div>
          ) : null}
          {showStreamingBubble && streamingText ? (
            <div key="streaming-assistant">
              <AssistantText text={streamingText} streaming />
            </div>
          ) : null}
          {showPreparing ? <PreparingActivity key="preparing-placeholder" /> : null}
          {activeLiveUsage ? (
            <TurnUsageLine usage={activeLiveUsage} testId="live-turn-usage" />
          ) : null}
        </div>
      ) : activeLiveUsage && !attachLiveUsageToLastItem ? (
        <TurnUsageLine usage={activeLiveUsage} testId="live-turn-usage" />
      ) : null}
      <div ref={bottomRef} />
    </div>
  );
}
