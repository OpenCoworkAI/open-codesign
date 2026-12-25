import { initI18n } from '@open-codesign/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { formatCommentVideoBadge } from './CommentBubble';
import { PinOverlay } from './PinOverlay';

beforeAll(async () => {
  await initI18n('en');
});

describe('video frame comment badges & PinOverlay displayIndices', () => {
  it('formats CommentVideoAnchor badges with frame, timecode, and optional scene name', () => {
    expect(
      formatCommentVideoBadge({
        frame: 145,
        fps: 30,
        sceneName: 'System Metrics',
      }),
    ).toBe('F145 · 00:04.8 · System Metrics');
    expect(
      formatCommentVideoBadge({
        frame: 30,
        fps: 30,
      }),
    ).toBe('F30 · 00:01.0');
    expect(
      formatCommentVideoBadge({
        frame: 45,
        fps: 30,
        stageId: 'poster-visual',
        stageName: 'Hero Visual',
        sceneName: 'Reveal',
      }),
    ).toBe('Hero Visual · F45 · 00:01.5 · Reveal');
    expect(
      formatCommentVideoBadge({
        frame: 12,
        fps: 30,
        stageId: 'hero-demo',
      }),
    ).toBe('hero-demo · F12 · 00:00.4');
  });

  it('preserves global panel index numbers on filtered canvas pins and includes frame tooltip', () => {
    const comment3 = {
      schemaVersion: 1 as const,
      id: 'c-3',
      designId: 'd-1',
      snapshotId: 'snap-1',
      kind: 'edit' as const,
      selector: '/div[1]/h2[1]',
      tag: 'h2',
      outerHTML: '<h2>99.98%</h2>',
      rect: { top: 40, left: 80, width: 200, height: 48 },
      text: 'Increase font weight',
      status: 'pending' as const,
      createdAt: '2026-12-07T00:00:00Z',
      appliedInSnapshotId: null,
      videoAnchor: {
        frame: 145,
        fps: 30,
        sceneName: 'System Metrics',
      },
    };

    const html = renderToStaticMarkup(
      <PinOverlay
        comments={[comment3]}
        zoom={100}
        displayIndices={new Map([['c-3', 3]])}
        onPinClick={vi.fn()}
      />,
    );

    expect(html).toContain('>3</button>');
    expect(html).toContain('aria-label="Edit 3"');
    expect(html).toContain('F145 · System Metrics — Increase font weight');
  });
});
