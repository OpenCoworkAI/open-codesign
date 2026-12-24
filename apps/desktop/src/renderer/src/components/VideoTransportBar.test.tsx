import { initI18n, setLocale } from '@open-codesign/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adjacentSceneStartFrame,
  applyVideoStageState,
  findActiveVideoScene,
  formatVideoTimecode,
  isFullVideoStage,
  nextPlaybackRate,
  resolveActiveVideoStage,
  resolveVideoTransportKeyAction,
  sceneLoopRange,
  stepVideoFrame,
  upsertVideoStageMeta,
  VideoTransportBar,
} from './VideoTransportBar';

beforeAll(async () => {
  await initI18n('en');
});

const SCENES = [
  { name: 'Opening Hook', from: 0, durationInFrames: 120 },
  { name: 'System Metrics', from: 120, durationInFrames: 135 },
  { name: 'Closing CTA', from: 255, durationInFrames: 105 },
] as const;

describe('VideoTransportBar helpers & markup', () => {
  it('formats frame indices as MM:SS.d timecodes and cycles playback rates', () => {
    expect(formatVideoTimecode(0, 30)).toBe('00:00.0');
    expect(formatVideoTimecode(45, 30)).toBe('00:01.5');
    expect(formatVideoTimecode(1875, 30)).toBe('01:02.5');
    expect(nextPlaybackRate(0.5)).toBe(1);
    expect(nextPlaybackRate(1)).toBe(1.5);
    expect(nextPlaybackRate(1.5)).toBe(2);
    expect(nextPlaybackRate(2)).toBe(0.5);
  });

  it('computes frame stepping, active scene lookup, scene loop bounds, and scene jumps', () => {
    expect(stepVideoFrame(0, -1, 360)).toBe(0);
    expect(stepVideoFrame(135, -1, 360)).toBe(134);
    expect(stepVideoFrame(135, 1, 360)).toBe(136);
    expect(stepVideoFrame(359, 5, 360)).toBe(359);

    const active = findActiveVideoScene(SCENES, 135);
    expect(active?.name).toBe('System Metrics');
    expect(active ? sceneLoopRange(active, 360) : null).toEqual({ from: 120, to: 254 });

    expect(adjacentSceneStartFrame(SCENES, 0, -1)).toBeNull();
    expect(adjacentSceneStartFrame(SCENES, 50, -1)).toBe(0);
    expect(adjacentSceneStartFrame(SCENES, 135, -1)).toBe(120);
    expect(adjacentSceneStartFrame(SCENES, 120, -1)).toBe(0);
    expect(adjacentSceneStartFrame(SCENES, 120, 1)).toBe(255);
    expect(adjacentSceneStartFrame(SCENES, 300, 1)).toBeNull();
  });

  it('resolves keyboard shortcuts on workspace stage while ignoring editable or interactive targets', () => {
    const ctx = { frame: 135, fps: 30, durationInFrames: 360, scenes: SCENES };
    expect(resolveVideoTransportKeyAction({ key: ' ' }, ctx)).toEqual({ type: 'toggle-play' });
    expect(resolveVideoTransportKeyAction({ key: 'ArrowLeft' }, ctx)).toEqual({
      type: 'seek',
      frame: 134,
    });
    expect(resolveVideoTransportKeyAction({ key: 'ArrowRight', shiftKey: true }, ctx)).toEqual({
      type: 'seek',
      frame: 165,
    });
    expect(resolveVideoTransportKeyAction({ key: '[' }, ctx)).toEqual({
      type: 'seek',
      frame: 120,
    });
    expect(resolveVideoTransportKeyAction({ key: ']' }, ctx)).toEqual({
      type: 'seek',
      frame: 255,
    });
    expect(resolveVideoTransportKeyAction({ key: 'Home' }, ctx)).toEqual({
      type: 'seek',
      frame: 0,
    });
    expect(resolveVideoTransportKeyAction({ key: 'End' }, ctx)).toEqual({
      type: 'seek',
      frame: 359,
    });

    // Ignored when typing in textarea/input, pressing Space on a focused button, or inside dialog
    expect(
      resolveVideoTransportKeyAction(
        { key: ' ', target: { tagName: 'TEXTAREA' } as unknown as EventTarget },
        ctx,
      ),
    ).toBeNull();
    expect(
      resolveVideoTransportKeyAction(
        { key: ' ', target: { tagName: 'BUTTON' } as unknown as EventTarget },
        ctx,
      ),
    ).toBeNull();
    expect(
      resolveVideoTransportKeyAction(
        {
          key: 'ArrowLeft',
          target: {
            tagName: 'DIV',
            closest: (sel: string) => (sel.includes('[role="dialog"]') ? {} : null),
          } as unknown as EventTarget,
        },
        ctx,
      ),
    ).toBeNull();
  });

  it('renders scene chips, dividers, loop band, comment markers, and localized controls', async () => {
    await setLocale('zh-CN');
    const html = renderToStaticMarkup(
      <VideoTransportBar
        meta={{
          width: 1280,
          height: 720,
          fps: 30,
          durationInFrames: 360,
          loop: true,
          scenes: [...SCENES],
        }}
        state={{
          frame: 135,
          playing: true,
          rate: 1.5,
          loop: true,
          loopRange: { from: 120, to: 254 },
        }}
        commentMarkers={[
          {
            id: 'c-scene2',
            index: 2,
            frame: 145,
            text: '放大核心指标字号',
            tag: 'h2',
            sceneName: 'System Metrics',
            kind: 'edit',
            status: 'pending',
          },
        ]}
        activeCommentId="c-scene2"
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onCycleRate={vi.fn()}
        onToggleLoop={vi.fn()}
        onSetLoopRange={vi.fn()}
        onSelectCommentMarker={vi.fn()}
        onExportHtml={vi.fn()}
      />,
    );

    expect(html).toContain('data-video-transport');
    expect(html).toContain('01 Opening Hook');
    expect(html).toContain('02 System Metrics');
    expect(html).toContain('03 Closing CTA');
    expect(html).toContain('data-video-loop-band');
    expect(html).toContain('data-video-scene-divider="System Metrics"');
    expect(html).toContain('data-video-comment-marker="c-scene2"');
    expect(html).toContain('#2 · F145 (System Metrics) — 放大核心指标字号');
    expect(html).toContain('00:04.5 / 00:12.0 · F135/360 · 30fps · 1280×720');
    expect(html).toContain('上一帧 (-1F)');
    expect(html).toContain('下一帧 (+1F)');
    expect(html).toContain('单镜循环');
    expect(html).toContain('暂停');
    expect(html).toContain('1.5×');
    expect(html).toContain('导出可播放 HTML');
    expect(html).not.toContain('data-video-stage-switcher');
    await setLocale('en');
  });

  it('renders stage switcher pills for embedded/multi-stage motion and updates per-stage state without clobbering sibling stages', () => {
    const heroMeta = {
      stageId: 'hero-demo',
      stageName: 'Hero Demo',
      mode: 'embedded' as const,
      width: 0,
      height: 0,
      fps: 30,
      durationInFrames: 180,
      loop: true,
      scenes: [],
    };
    const chartMeta = {
      stageId: 'chart-motion',
      stageName: 'Chart Pulse',
      mode: 'embedded' as const,
      width: 420,
      height: 260,
      fps: 30,
      durationInFrames: 120,
      loop: true,
      scenes: [],
    };

    let stages = upsertVideoStageMeta([], heroMeta);
    stages = upsertVideoStageMeta(stages, chartMeta);
    stages = applyVideoStageState(stages, {
      __codesign: true,
      type: 'VIDEO_STATE',
      stageId: 'chart-motion',
      frame: 48,
      playing: false,
      rate: 1,
      loop: true,
    });
    expect(stages[0]?.state.frame).toBe(0);
    expect(stages[1]?.state.frame).toBe(48);
    expect(isFullVideoStage(heroMeta)).toBe(false);
    expect(resolveActiveVideoStage(stages, 'chart-motion')?.meta.stageId).toBe('chart-motion');

    const firstStage = stages[0];
    if (!firstStage) throw new Error('Expected first stage');
    const html = renderToStaticMarkup(
      <VideoTransportBar
        meta={heroMeta}
        state={firstStage.state}
        stages={stages}
        activeStageId="hero-demo"
        onSelectStage={vi.fn()}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onCycleRate={vi.fn()}
        onToggleLoop={vi.fn()}
        onExportHtml={vi.fn()}
      />,
    );
    expect(html).toContain('data-video-stage-switcher');
    expect(html).toContain('data-video-stage-tab="hero-demo"');
    expect(html).toContain('data-video-stage-tab="chart-motion"');
    expect(html).toContain('Hero Demo · 00:06.0');
    expect(html).toContain('Chart Pulse · 00:04.0');
    expect(html).not.toContain('0×0');
  });
});
