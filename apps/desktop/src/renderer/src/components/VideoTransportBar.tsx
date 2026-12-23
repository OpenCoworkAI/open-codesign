import { useT } from '@open-codesign/i18n';
import type {
  VideoConfigMeta,
  VideoLoopRange,
  VideoSceneMeta,
  VideoStageEntry,
  VideoStateMessage,
} from '@open-codesign/runtime';
import type {
  CommentKind,
  CommentRect,
  CommentRow,
  CommentStatus,
  CommentVideoAnchor,
} from '@open-codesign/shared';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { type ReactElement, useEffect } from 'react';

export interface VideoPlaybackSnapshot {
  frame: number;
  playing: boolean;
  rate: number;
  loop: boolean;
  loopRange?: VideoLoopRange | null | undefined;
}

export interface VideoTimelineCommentMarker {
  id: string;
  index: number;
  frame: number;
  text: string;
  tag: string;
  sceneName?: string | undefined;
  kind: CommentKind;
  status: CommentStatus;
}

export interface VideoTransportBarProps {
  meta: VideoConfigMeta;
  state: VideoPlaybackSnapshot;
  stages?: readonly VideoStageEntry[] | undefined;
  activeStageId?: string | null | undefined;
  onSelectStage?: ((stageId: string) => void) | undefined;
  commentMarkers?: readonly VideoTimelineCommentMarker[] | undefined;
  activeCommentId?: string | null | undefined;
  keyboardShortcutsEnabled?: boolean | undefined;
  onTogglePlay: () => void;
  onSeek: (frame: number) => void;
  onCycleRate: () => void;
  onToggleLoop: () => void;
  onSetLoopRange?: ((range: VideoLoopRange | null) => void) | undefined;
  onSelectCommentMarker?: ((commentId: string, frame: number) => void) | undefined;
  onExportHtml: () => void;
}

export function isFullVideoStage(meta: VideoConfigMeta | null | undefined): boolean {
  return meta !== null && meta !== undefined && (meta.mode ?? 'full') === 'full';
}

export function stageIdOf(meta: VideoConfigMeta): string {
  return meta.stageId ?? 'root';
}

export function upsertVideoStageMeta(
  stages: readonly VideoStageEntry[],
  meta: VideoConfigMeta,
): VideoStageEntry[] {
  const id = stageIdOf(meta);
  let replaced = false;
  const next = stages.map((entry) => {
    if (stageIdOf(entry.meta) !== id) return entry;
    replaced = true;
    return {
      meta,
      state: { ...entry.state, loop: meta.loop },
    };
  });
  if (replaced) return next;
  return [
    ...next,
    {
      meta,
      state: {
        frame: 0,
        playing: true,
        rate: 1,
        loop: meta.loop,
      },
    },
  ];
}

export function applyVideoStageState(
  stages: readonly VideoStageEntry[],
  msg: VideoStateMessage,
): VideoStageEntry[] {
  if (stages.length === 0) return stages.slice();
  const targetId =
    msg.stageId ?? (stages.length === 1 && stages[0] ? stageIdOf(stages[0].meta) : 'root');
  let matched = false;
  const next = stages.map((entry) => {
    if (stageIdOf(entry.meta) !== targetId) return entry;
    matched = true;
    return {
      meta: entry.meta,
      state: {
        frame: msg.frame,
        playing: msg.playing,
        rate: msg.rate,
        loop: msg.loop,
        ...(msg.loopRange !== undefined ? { loopRange: msg.loopRange } : {}),
      },
    };
  });
  return matched ? next : stages.slice();
}

export function resolveActiveVideoStage(
  stages: readonly VideoStageEntry[],
  activeStageId: string | null | undefined,
): VideoStageEntry | undefined {
  if (stages.length === 0) return undefined;
  if (activeStageId) {
    const found = stages.find((entry) => stageIdOf(entry.meta) === activeStageId);
    if (found) return found;
  }
  return stages[0];
}

const RATES = [0.5, 1, 1.5, 2] as const;

export function nextPlaybackRate(current: number): number {
  const index = RATES.indexOf(current as (typeof RATES)[number]);
  return RATES[(index + 1) % RATES.length] ?? 1;
}

export function formatVideoTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, fps);
  const totalSec = Math.max(0, frame) / safeFps;
  const minutes = Math.floor(totalSec / 60);
  const seconds = (totalSec - minutes * 60).toFixed(1);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(4, '0')}`;
}

export function stepVideoFrame(
  currentFrame: number,
  delta: number,
  durationInFrames: number,
): number {
  const maxFrame = Math.max(0, durationInFrames - 1);
  return Math.min(maxFrame, Math.max(0, Math.round(currentFrame + delta)));
}

export function findActiveVideoScene(
  scenes: readonly VideoSceneMeta[],
  frame: number,
): VideoSceneMeta | undefined {
  return scenes.find((scene) => frame >= scene.from && frame < scene.from + scene.durationInFrames);
}

export function sceneLoopRange(scene: VideoSceneMeta, durationInFrames: number): VideoLoopRange {
  const maxFrame = Math.max(0, durationInFrames - 1);
  const from = Math.min(maxFrame, Math.max(0, Math.round(scene.from)));
  const to = Math.min(
    maxFrame,
    Math.max(from, Math.round(scene.from + scene.durationInFrames - 1)),
  );
  return { from, to };
}

function sanitizeAnchorStageLabel(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/[\r\n\t\0]+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function resolveCommentStage(
  stages: readonly VideoStageEntry[],
  anchor: CommentVideoAnchor | undefined,
): VideoStageEntry | null {
  if (!anchor) return null;
  if (anchor.stageId !== undefined) {
    return stages.find((entry) => stageIdOf(entry.meta) === anchor.stageId) ?? null;
  }
  return stages.find((entry) => isFullVideoStage(entry.meta)) ?? null;
}

export function buildCommentVideoAnchor(input: {
  meta: VideoConfigMeta;
  frame: number;
  sequenceName?: string | undefined;
  sequenceFrom?: number | undefined;
  sequenceDurationInFrames?: number | undefined;
  stageId?: string | undefined;
  stageName?: string | undefined;
}): CommentVideoAnchor {
  const durationInFrames = Math.max(1, Math.floor(input.meta.durationInFrames));
  const maxFrame = Math.max(0, durationInFrames - 1);
  const clampedFrame = Math.min(maxFrame, Math.max(0, Math.floor(Math.round(input.frame))));
  const activeScene = findActiveVideoScene(input.meta.scenes, clampedFrame);
  const trimmedSeqName = input.sequenceName?.trim();
  const sceneName =
    trimmedSeqName && trimmedSeqName.length > 0 ? trimmedSeqName : activeScene?.name;
  const hasDomSequenceBounds =
    typeof input.sequenceFrom === 'number' && Number.isInteger(input.sequenceFrom);
  const sceneFrom = hasDomSequenceBounds ? input.sequenceFrom : activeScene?.from;
  const sceneDurationInFrames = hasDomSequenceBounds
    ? input.sequenceDurationInFrames
    : activeScene?.durationInFrames;
  const resolvedStageId = sanitizeAnchorStageLabel(input.stageId ?? input.meta.stageId);
  const isEmbeddedStage =
    input.meta.mode === 'embedded' || (resolvedStageId !== undefined && resolvedStageId !== 'root');
  const stageId = isEmbeddedStage ? (resolvedStageId ?? stageIdOf(input.meta)) : undefined;
  const stageName = isEmbeddedStage
    ? sanitizeAnchorStageLabel(input.stageName ?? input.meta.stageName)
    : undefined;
  return {
    frame: clampedFrame,
    fps: input.meta.fps,
    durationInFrames,
    ...(sceneName ? { sceneName } : {}),
    ...(sceneFrom !== undefined ? { sceneFrom } : {}),
    ...(sceneDurationInFrames !== undefined ? { sceneDurationInFrames } : {}),
    ...(stageId ? { stageId } : {}),
    ...(stageName ? { stageName } : {}),
  };
}

export function buildCommentVideoAnchorFromSelection(
  stages: readonly VideoStageEntry[],
  selection: {
    stageId?: string | undefined;
    stageName?: string | undefined;
    videoFrame?: number | undefined;
    sequenceName?: string | undefined;
    sequenceFrom?: number | undefined;
    sequenceDurationInFrames?: number | undefined;
  },
): CommentVideoAnchor | undefined {
  const targetStage =
    selection.stageId !== undefined
      ? (stages.find((entry) => stageIdOf(entry.meta) === selection.stageId) ?? null)
      : (stages.find((entry) => isFullVideoStage(entry.meta)) ?? null);
  if (!targetStage) return undefined;
  const frame =
    typeof selection.videoFrame === 'number' && Number.isFinite(selection.videoFrame)
      ? selection.videoFrame
      : targetStage.state.frame;
  return buildCommentVideoAnchor({
    meta: targetStage.meta,
    frame,
    stageId: selection.stageId ?? targetStage.meta.stageId,
    stageName: selection.stageName ?? targetStage.meta.stageName,
    sequenceName: selection.sequenceName,
    sequenceFrom: selection.sequenceFrom,
    sequenceDurationInFrames: selection.sequenceDurationInFrames,
  });
}

export function isCommentPinVisibleAtVideoFrame(input: {
  comment: CommentRow;
  currentFrame?: number | undefined;
  stages?: readonly VideoStageEntry[] | undefined;
  liveRects: Record<string, CommentRect>;
  hasLiveRectsMeasurement: boolean;
}): boolean {
  const anchor = input.comment.videoAnchor;
  if (!anchor) {
    if (input.hasLiveRectsMeasurement && !(input.comment.selector in input.liveRects)) {
      return false;
    }
    return true;
  }
  let rawFrame: number;
  if (input.stages !== undefined) {
    const resolvedStage = resolveCommentStage(input.stages, anchor);
    if (!resolvedStage) return false;
    rawFrame = resolvedStage.state.frame;
  } else {
    rawFrame = input.currentFrame ?? 0;
  }
  const frame = Math.max(0, Math.round(rawFrame));
  if (input.hasLiveRectsMeasurement && !(input.comment.selector in input.liveRects)) {
    return false;
  }
  if (frame === anchor.frame) return true;
  if (
    anchor.sceneFrom !== undefined &&
    anchor.sceneDurationInFrames !== undefined &&
    (frame < anchor.sceneFrom || frame >= anchor.sceneFrom + anchor.sceneDurationInFrames)
  ) {
    return false;
  }
  const halfWindow = Math.max(1, Math.round(anchor.fps * 0.5));
  if (Math.abs(frame - anchor.frame) > halfWindow) {
    return false;
  }
  return true;
}

export function adjacentSceneStartFrame(
  scenes: readonly VideoSceneMeta[],
  currentFrame: number,
  direction: -1 | 1,
): number | null {
  if (scenes.length === 0) return null;
  const starts = Array.from(new Set(scenes.map((scene) => scene.from))).sort((a, b) => a - b);
  if (direction === 1) {
    return starts.find((start) => start > currentFrame) ?? null;
  }
  for (let i = starts.length - 1; i >= 0; i--) {
    const start = starts[i];
    if (start !== undefined && start < currentFrame) {
      return start;
    }
  }
  return currentFrame > 0 ? 0 : null;
}

export type VideoTransportKeyAction =
  | { type: 'toggle-play' }
  | { type: 'seek'; frame: number }
  | null;

function isInteractiveOrEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    closest?: ((selector: string) => unknown) | undefined;
  };
  if (el.isContentEditable === true) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A'
  ) {
    return true;
  }
  if (typeof el.closest === 'function') {
    return Boolean(
      el.closest(
        'input, textarea, select, button, a, [contenteditable="true"], [role="dialog"], [role="menu"]',
      ),
    );
  }
  return false;
}

export function resolveVideoTransportKeyAction(
  event: {
    key: string;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    isComposing?: boolean;
    defaultPrevented?: boolean;
    target?: EventTarget | null;
  },
  context: {
    frame: number;
    fps: number;
    durationInFrames: number;
    scenes: readonly VideoSceneMeta[];
  },
): VideoTransportKeyAction {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    isInteractiveOrEditableTarget(event.target ?? null)
  ) {
    return null;
  }
  const maxFrame = Math.max(0, context.durationInFrames - 1);
  if (event.key === ' ') {
    return { type: 'toggle-play' };
  }
  if (event.key === 'ArrowLeft') {
    const delta = event.shiftKey ? -Math.max(1, Math.round(context.fps)) : -1;
    return { type: 'seek', frame: stepVideoFrame(context.frame, delta, context.durationInFrames) };
  }
  if (event.key === 'ArrowRight') {
    const delta = event.shiftKey ? Math.max(1, Math.round(context.fps)) : 1;
    return { type: 'seek', frame: stepVideoFrame(context.frame, delta, context.durationInFrames) };
  }
  if (event.key === 'Home') {
    return { type: 'seek', frame: 0 };
  }
  if (event.key === 'End') {
    return { type: 'seek', frame: maxFrame };
  }
  if (event.key === '[') {
    const target = adjacentSceneStartFrame(context.scenes, context.frame, -1);
    return target !== null ? { type: 'seek', frame: target } : null;
  }
  if (event.key === ']') {
    const target = adjacentSceneStartFrame(context.scenes, context.frame, 1);
    return target !== null ? { type: 'seek', frame: target } : null;
  }
  return null;
}

export function VideoTransportBar({
  meta,
  state,
  stages,
  activeStageId,
  onSelectStage,
  commentMarkers,
  activeCommentId,
  keyboardShortcutsEnabled = false,
  onTogglePlay,
  onSeek,
  onCycleRate,
  onToggleLoop,
  onSetLoopRange,
  onSelectCommentMarker,
  onExportHtml,
}: VideoTransportBarProps): ReactElement {
  const t = useT();
  const maxFrame = Math.max(0, meta.durationInFrames - 1);
  const clampedFrame = Math.min(maxFrame, Math.max(0, Math.round(state.frame)));
  const currentText = formatVideoTimecode(clampedFrame, meta.fps);
  const durationText = formatVideoTimecode(meta.durationInFrames, meta.fps);
  const activeScene = findActiveVideoScene(meta.scenes, clampedFrame);
  const activeLoopRange = state.loopRange ?? null;
  const isSceneLoopActive = activeLoopRange !== null;
  const resolvedActiveStageId = activeStageId ?? stageIdOf(meta);
  const showStageSwitcher =
    Boolean(stages && stages.length > 0) && ((stages?.length ?? 0) > 1 || !isFullVideoStage(meta));
  const showDimensions = isFullVideoStage(meta) || (meta.width > 0 && meta.height > 0);

  const progressPct = maxFrame > 0 ? (clampedFrame / maxFrame) * 100 : 0;
  const loopStartPct =
    activeLoopRange && maxFrame > 0
      ? Math.min(100, Math.max(0, (activeLoopRange.from / maxFrame) * 100))
      : 0;
  const loopEndPct =
    activeLoopRange && maxFrame > 0
      ? Math.min(100, Math.max(loopStartPct, (activeLoopRange.to / maxFrame) * 100))
      : 0;

  useEffect(() => {
    if (!keyboardShortcutsEnabled) return;
    function onKeyDown(event: KeyboardEvent): void {
      const action = resolveVideoTransportKeyAction(event, {
        frame: clampedFrame,
        fps: meta.fps,
        durationInFrames: meta.durationInFrames,
        scenes: meta.scenes,
      });
      if (!action) return;
      event.preventDefault();
      if (action.type === 'toggle-play') {
        onTogglePlay();
      } else {
        onSeek(action.frame);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    keyboardShortcutsEnabled,
    clampedFrame,
    meta.fps,
    meta.durationInFrames,
    meta.scenes,
    onTogglePlay,
    onSeek,
  ]);

  return (
    <div
      data-video-transport
      className="flex flex-col gap-[var(--space-1_5)] border-t border-[var(--color-border-muted)] bg-[var(--color-background-secondary)] px-[var(--space-3)] py-[var(--space-2)]"
    >
      {showStageSwitcher && stages ? (
        <div
          data-video-stage-switcher
          aria-label={t('preview.video.stages')}
          className="codesign-scroll-x flex items-center gap-[var(--space-1)] overflow-x-auto"
        >
          {stages.map((entry, index) => {
            const id = stageIdOf(entry.meta);
            const active = id === resolvedActiveStageId;
            const label =
              entry.meta.stageName?.trim() ||
              (isFullVideoStage(entry.meta)
                ? t('preview.video.stageCanvas')
                : entry.meta.stageId || `Stage ${index + 1}`);
            const durText = formatVideoTimecode(entry.meta.durationInFrames, entry.meta.fps);
            return (
              <button
                key={id}
                type="button"
                data-video-stage-tab={id}
                aria-pressed={active}
                onClick={() => onSelectStage?.(id)}
                className={`shrink-0 rounded-[var(--radius-sm)] border px-[var(--space-2)] py-[2px] text-[var(--text-xs)] transition-colors duration-[var(--duration-fast)] ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {`${label} · ${durText}`}
              </button>
            );
          })}
        </div>
      ) : null}
      {meta.scenes.length > 0 ? (
        <div className="codesign-scroll-x flex items-center gap-[var(--space-1)] overflow-x-auto">
          {meta.scenes.map((scene, index) => {
            const active =
              clampedFrame >= scene.from && clampedFrame < scene.from + scene.durationInFrames;
            const rangeForScene = sceneLoopRange(scene, meta.durationInFrames);
            const loopedScene =
              activeLoopRange !== null &&
              activeLoopRange.from === rangeForScene.from &&
              activeLoopRange.to === rangeForScene.to;
            return (
              <button
                key={`${scene.from}-${scene.name}`}
                type="button"
                onClick={() => {
                  if (isSceneLoopActive && onSetLoopRange) {
                    onSetLoopRange(rangeForScene);
                  }
                  onSeek(scene.from);
                }}
                className={`shrink-0 rounded-[var(--radius-sm)] border px-[var(--space-2)] py-[2px] text-[var(--text-xs)] transition-colors duration-[var(--duration-fast)] ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                } ${loopedScene ? 'ring-1 ring-[var(--color-accent)]' : ''}`}
              >
                {`${String(index + 1).padStart(2, '0')} ${scene.name}`}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="relative flex h-6 items-center">
        <div
          aria-hidden
          className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
        >
          {activeLoopRange ? (
            <div
              data-video-loop-band
              className="absolute inset-y-0 bg-[var(--color-accent-soft)]"
              style={{
                left: `${loopStartPct}%`,
                width: `${Math.max(0.5, loopEndPct - loopStartPct)}%`,
              }}
            />
          ) : null}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-[var(--color-accent)]"
            style={{ width: `${progressPct}%` }}
          />
          {meta.scenes.map((scene) => {
            if (scene.from <= 0 || maxFrame <= 0) return null;
            const leftPct = Math.min(100, Math.max(0, (scene.from / maxFrame) * 100));
            return (
              <span
                key={`divider-${scene.from}-${scene.name}`}
                data-video-scene-divider={scene.name}
                style={{ left: `${leftPct}%` }}
                className="absolute inset-y-0 w-[1.5px] bg-[var(--color-background-secondary)] opacity-90"
              />
            );
          })}
        </div>

        <input
          type="range"
          min={0}
          max={maxFrame}
          value={clampedFrame}
          aria-label={t('preview.video.timeline')}
          onChange={(e) => onSeek(Number(e.currentTarget.value))}
          className="absolute inset-0 z-[1] h-full w-full cursor-pointer opacity-0"
        />

        <span
          aria-hidden
          style={{ left: `calc(${progressPct}% - 6px)` }}
          className="pointer-events-none absolute z-[2] h-3 w-3 rounded-full border-2 border-[var(--color-accent)] bg-[var(--color-surface)] shadow-[var(--shadow-soft)]"
        />

        {commentMarkers?.map((marker) => {
          const markerPct =
            maxFrame > 0 ? Math.min(100, Math.max(0, (marker.frame / maxFrame) * 100)) : 0;
          const isSelected = activeCommentId === marker.id;
          const isApplied = marker.kind === 'edit' && marker.status === 'applied';
          const summary = marker.text.split('\n')[0] ?? '';
          return (
            <button
              key={marker.id}
              type="button"
              data-video-comment-marker={marker.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCommentMarker?.(marker.id, marker.frame);
              }}
              title={`#${marker.index} · F${marker.frame}${marker.sceneName ? ` (${marker.sceneName})` : ''}${summary ? ` — ${summary}` : ''}`}
              aria-label={t('preview.video.commentMarker', {
                index: marker.index,
                frame: marker.frame,
              })}
              style={{ left: `calc(${markerPct}% - 7px)` }}
              className={`absolute -top-0.5 z-[3] flex h-3.5 w-3.5 items-center justify-center rounded-full border text-[8px] font-bold leading-none tabular-nums shadow-[0_1px_3px_rgba(0,0,0,0.28)] transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] ${
                isApplied
                  ? 'border-[var(--color-accent)] bg-[var(--color-surface)] text-[var(--color-accent)]'
                  : 'border-white bg-[var(--color-accent)] text-white'
              } ${isSelected ? 'scale-125 ring-2 ring-[var(--color-accent)]' : ''}`}
            >
              {marker.index}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <div className="flex flex-wrap items-center gap-[var(--space-1)]">
          <button
            type="button"
            onClick={() => onSeek(0)}
            disabled={clampedFrame === 0}
            title={t('preview.video.firstFrame')}
            aria-label={t('preview.video.firstFrame')}
            className="codesign-preview-control disabled:opacity-40"
          >
            <SkipBack className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onSeek(stepVideoFrame(clampedFrame, -1, meta.durationInFrames))}
            disabled={clampedFrame === 0}
            title={t('preview.video.prevFrame')}
            aria-label={t('preview.video.prevFrame')}
            className="codesign-preview-control disabled:opacity-40"
          >
            <ChevronLeft className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={t(state.playing ? 'preview.video.pause' : 'preview.video.play')}
            className="codesign-preview-control bg-[var(--color-surface)] border border-[var(--color-border)] font-medium text-[var(--color-text-primary)]"
          >
            {state.playing ? (
              <Pause className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
            ) : (
              <Play className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
            )}
            {t(state.playing ? 'preview.video.pause' : 'preview.video.play')}
          </button>
          <button
            type="button"
            onClick={() => onSeek(stepVideoFrame(clampedFrame, 1, meta.durationInFrames))}
            disabled={clampedFrame >= maxFrame}
            title={t('preview.video.nextFrame')}
            aria-label={t('preview.video.nextFrame')}
            className="codesign-preview-control disabled:opacity-40"
          >
            <ChevronRight className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onSeek(maxFrame)}
            disabled={clampedFrame >= maxFrame}
            title={t('preview.video.lastFrame')}
            aria-label={t('preview.video.lastFrame')}
            className="codesign-preview-control disabled:opacity-40"
          >
            <SkipForward className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
          </button>
          <span
            className="ml-[var(--space-1)] tabular-nums text-[var(--text-xs)] text-[var(--color-text-secondary)]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {`${currentText} / ${durationText} · F${clampedFrame}/${meta.durationInFrames} · ${meta.fps}fps${showDimensions ? ` · ${meta.width}×${meta.height}` : ''}`}
          </span>
        </div>

        <div className="flex items-center gap-[var(--space-1)]">
          <button
            type="button"
            onClick={onCycleRate}
            title={t('preview.video.speed')}
            aria-label={t('preview.video.speed')}
            className="codesign-preview-control tabular-nums"
          >
            {`${state.rate}×`}
          </button>
          <button
            type="button"
            onClick={() => {
              if (isSceneLoopActive && onSetLoopRange) {
                onSetLoopRange(null);
                if (!state.loop) onToggleLoop();
                return;
              }
              onToggleLoop();
            }}
            aria-pressed={state.loop && !isSceneLoopActive}
            title={t('preview.video.loop')}
            className="codesign-preview-control"
          >
            <Repeat className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
            {t('preview.video.loop')}
          </button>
          {meta.scenes.length > 0 && onSetLoopRange ? (
            <button
              type="button"
              disabled={!activeScene && !isSceneLoopActive}
              aria-pressed={isSceneLoopActive}
              title={t('preview.video.loopScene')}
              onClick={() => {
                if (isSceneLoopActive) {
                  onSetLoopRange(null);
                  return;
                }
                if (activeScene) {
                  onSetLoopRange(sceneLoopRange(activeScene, meta.durationInFrames));
                }
              }}
              className={`codesign-preview-control disabled:opacity-40 ${
                isSceneLoopActive
                  ? 'border border-[var(--color-accent)] bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]'
                  : ''
              }`}
            >
              <Repeat1 className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
              {t('preview.video.loopScene')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onExportHtml}
            className="codesign-preview-control bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)]"
          >
            <Download className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
            {t('preview.video.exportHtml')}
          </button>
        </div>
      </div>
    </div>
  );
}
