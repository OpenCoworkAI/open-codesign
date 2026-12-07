import { initI18n, setLocale } from '@open-codesign/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formatVideoTimecode, nextPlaybackRate, VideoTransportBar } from './VideoTransportBar';

beforeAll(async () => {
  await initI18n('en');
});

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

  it('renders scene chips, timecode, dimensions, and localized controls', async () => {
    await setLocale('zh-CN');
    const html = renderToStaticMarkup(
      <VideoTransportBar
        meta={{
          width: 1280,
          height: 720,
          fps: 30,
          durationInFrames: 360,
          loop: true,
          scenes: [
            { name: 'Opening Hook', from: 0, durationInFrames: 120 },
            { name: 'System Metrics', from: 120, durationInFrames: 135 },
          ],
        }}
        state={{ frame: 135, playing: true, rate: 1.5, loop: true }}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onCycleRate={vi.fn()}
        onToggleLoop={vi.fn()}
        onExportHtml={vi.fn()}
      />,
    );

    expect(html).toContain('data-video-transport');
    expect(html).toContain('01 Opening Hook');
    expect(html).toContain('02 System Metrics');
    expect(html).toContain('00:04.5 / 00:12.0 · F135/360 · 30fps · 1280×720');
    expect(html).toContain('暂停');
    expect(html).toContain('1.5×');
    expect(html).toContain('导出可播放 HTML');
    await setLocale('en');
  });
});
