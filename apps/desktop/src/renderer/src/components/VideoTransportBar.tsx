import { useT } from '@open-codesign/i18n';
import type { VideoConfigMeta } from '@open-codesign/runtime';
import { Download, Pause, Play, Repeat } from 'lucide-react';
import type { ReactElement } from 'react';

export interface VideoPlaybackSnapshot {
  frame: number;
  playing: boolean;
  rate: number;
  loop: boolean;
}

export interface VideoTransportBarProps {
  meta: VideoConfigMeta;
  state: VideoPlaybackSnapshot;
  onTogglePlay: () => void;
  onSeek: (frame: number) => void;
  onCycleRate: () => void;
  onToggleLoop: () => void;
  onExportHtml: () => void;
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

export function VideoTransportBar({
  meta,
  state,
  onTogglePlay,
  onSeek,
  onCycleRate,
  onToggleLoop,
  onExportHtml,
}: VideoTransportBarProps): ReactElement {
  const t = useT();
  const maxFrame = Math.max(0, meta.durationInFrames - 1);
  const clampedFrame = Math.min(maxFrame, Math.max(0, Math.round(state.frame)));
  const currentText = formatVideoTimecode(clampedFrame, meta.fps);
  const durationText = formatVideoTimecode(meta.durationInFrames, meta.fps);

  return (
    <div
      data-video-transport
      className="flex flex-col gap-[var(--space-1_5)] border-t border-[var(--color-border-muted)] bg-[var(--color-background-secondary)] px-[var(--space-3)] py-[var(--space-2)]"
    >
      {meta.scenes.length > 0 ? (
        <div className="codesign-scroll-x flex items-center gap-[var(--space-1)] overflow-x-auto">
          {meta.scenes.map((scene, index) => {
            const active =
              clampedFrame >= scene.from && clampedFrame < scene.from + scene.durationInFrames;
            return (
              <button
                key={`${scene.from}-${scene.name}`}
                type="button"
                onClick={() => onSeek(scene.from)}
                className={`shrink-0 rounded-[var(--radius-sm)] border px-[var(--space-2)] py-[2px] text-[var(--text-xs)] transition-colors duration-[var(--duration-fast)] ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {`${String(index + 1).padStart(2, '0')} ${scene.name}`}
              </button>
            );
          })}
        </div>
      ) : null}

      <input
        type="range"
        min={0}
        max={maxFrame}
        value={clampedFrame}
        aria-label={t('preview.video.timeline')}
        onChange={(e) => onSeek(Number(e.currentTarget.value))}
        className="h-3.5 w-full cursor-pointer accent-[var(--color-accent)]"
      />

      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <div className="flex items-center gap-[var(--space-2)]">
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
          <span
            className="tabular-nums text-[var(--text-xs)] text-[var(--color-text-secondary)]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {`${currentText} / ${durationText} · F${clampedFrame}/${meta.durationInFrames} · ${meta.fps}fps · ${meta.width}×${meta.height}`}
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
            onClick={onToggleLoop}
            aria-pressed={state.loop}
            title={t('preview.video.loop')}
            className="codesign-preview-control"
          >
            <Repeat className="w-[var(--size-icon-md)] h-[var(--size-icon-md)]" aria-hidden />
            {t('preview.video.loop')}
          </button>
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
