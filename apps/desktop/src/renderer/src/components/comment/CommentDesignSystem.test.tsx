import { initI18n } from '@open-codesign/i18n';
import { type CommentRow, CommentRowV1 } from '@open-codesign/shared';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildEnrichedPrompt } from '../../store/slices/generation';
import { CommentBubble, formatCommentDesignSystemBadge } from './CommentBubble';
import { CommentsPanel } from './CommentsPanel';

const storeState = vi.hoisted(() => ({
  view: 'workspace' as const,
  interactionMode: 'comment' as const,
  currentDesignId: 'design-1',
  currentSnapshotId: 'snap-1',
  comments: [] as CommentRow[],
  queuedCommentIds: [] as string[],
  isGenerating: false,
  generatingDesignId: null as string | null,
  setInteractionMode: vi.fn(),
  openCommentBubble: vi.fn(),
  selectCanvasElement: vi.fn(),
  removeComment: vi.fn(),
  queueCommentForPrompt: vi.fn(),
}));

vi.mock('react-dom', () => ({ createPortal: (node: ReactNode) => node }));
vi.mock('../../store', () => ({
  useCodesignStore: (select: (state: typeof storeState) => unknown) => select(storeState),
}));

beforeAll(async () => {
  await initI18n('en');
});

afterEach(() => {
  storeState.comments = [];
  storeState.queuedCommentIds = [];
  vi.unstubAllGlobals();
});

describe('CommentBubble DESIGN.md hint parsing and badges', () => {
  it('strips leading DESIGN.md comment for tagPreview and renders the design-system badge', () => {
    vi.stubGlobal('document', { body: {} });
    const html = renderToStaticMarkup(
      <CommentBubble
        selector="#primary-cta"
        tag="button"
        outerHTML='<!-- DESIGN.md: components.button-primary.backgroundColor --><button class="cta primary" type="button">Continue</button>'
        rect={{ top: 20, left: 30, width: 120, height: 40 }}
        onDismiss={vi.fn()}
        onSaveAndClose={vi.fn(() => true)}
        onSaveAndSend={vi.fn(() => true)}
      />,
    );

    expect(html).toContain(
      '<code>&lt;button class=&quot;cta primary&quot; type=&quot;button&quot;…&gt;</code>',
    );
    expect(html).toContain('data-comment-design-system-badge');
    expect(html).toContain(
      formatCommentDesignSystemBadge('components.button-primary.backgroundColor'),
    );
    expect(html).not.toContain('&lt;!-- DESIGN.md:');
  });

  it('coexists cleanly with videoAnchor when both video and DESIGN.md badges are present', () => {
    vi.stubGlobal('document', { body: {} });
    const html = renderToStaticMarkup(
      <CommentBubble
        selector="/div[1]/h1[1]"
        tag="h1"
        outerHTML='<!-- DESIGN.md: typography.display --><h1 class="hero">Launch</h1>'
        rect={{ top: 10, left: 10, width: 200, height: 48 }}
        videoAnchor={{ frame: 145, fps: 30, sceneName: 'Hero Intro' }}
        onDismiss={vi.fn()}
        onSaveAndClose={vi.fn(() => true)}
        onSaveAndSend={vi.fn(() => true)}
      />,
    );

    expect(html).toContain('data-comment-video-badge');
    expect(html).toContain('F145 · 00:04.8 · Hero Intro');
    expect(html).toContain('data-comment-design-system-badge');
    expect(html).toContain('DESIGN.md · typography.display');
    expect(html).toContain('<code>&lt;h1 class=&quot;hero&quot;…&gt;</code>');
  });

  it('omits the design-system badge for plain HTML or invalid hints', () => {
    vi.stubGlobal('document', { body: {} });
    const html = renderToStaticMarkup(
      <CommentBubble
        selector="#plain"
        tag="div"
        outerHTML={`<!-- DESIGN.md: ${'x'.repeat(161)} --><div class="card">Hello</div>`}
        rect={{ top: 0, left: 0, width: 100, height: 40 }}
        onDismiss={vi.fn()}
        onSaveAndClose={vi.fn(() => true)}
        onSaveAndSend={vi.fn(() => true)}
      />,
    );

    expect(html).not.toContain('data-comment-design-system-badge');
    expect(html).toContain('<code>&lt;div&gt;</code>');
  });
});

describe('CommentsPanel DESIGN.md badge rendering', () => {
  it('renders design-system badges and coexists cleanly with videoAnchor badges', () => {
    vi.stubGlobal('document', { body: {}, querySelector: () => null });
    const tokenComment = CommentRowV1.parse({
      schemaVersion: 1,
      id: 'c-token',
      designId: 'design-1',
      snapshotId: 'snap-1',
      kind: 'edit',
      selector: '#swatch-accent',
      tag: 'div',
      outerHTML: '<!-- DESIGN.md: colors.accent --><div id="swatch-accent">#C76D54</div>',
      rect: { top: 40, left: 20, width: 140, height: 80 },
      text: 'Warm up the terracotta accent slightly',
      status: 'pending',
      createdAt: '2026-12-23T00:00:00Z',
      appliedInSnapshotId: null,
    });
    const dualComment = CommentRowV1.parse({
      schemaVersion: 1,
      id: 'c-dual',
      designId: 'design-1',
      snapshotId: 'snap-1',
      kind: 'edit',
      selector: '#hero-title',
      tag: 'h1',
      outerHTML: '<!-- DESIGN.md: typography.h1 --><h1 id="hero-title">Welcome</h1>',
      rect: { top: 120, left: 20, width: 240, height: 50 },
      text: 'Tighten tracking on opening beat',
      status: 'pending',
      createdAt: '2026-12-23T00:01:00Z',
      appliedInSnapshotId: null,
      videoAnchor: { frame: 60, fps: 30, sceneName: 'Opening' },
    });
    const plainComment = CommentRowV1.parse({
      schemaVersion: 1,
      id: 'c-plain',
      designId: 'design-1',
      snapshotId: 'snap-1',
      kind: 'note',
      selector: '#footer',
      tag: 'footer',
      outerHTML: '<footer id="footer">Copyright</footer>',
      rect: { top: 400, left: 0, width: 800, height: 60 },
      text: 'Keep footer compact',
      status: 'pending',
      createdAt: '2026-12-23T00:02:00Z',
      appliedInSnapshotId: null,
    });
    storeState.comments = [tokenComment, dualComment, plainComment];

    const html = renderToStaticMarkup(<CommentsPanel />);

    expect(html).toContain('data-comment-item-design-system-badge');
    expect(html).toContain('DESIGN.md · colors.accent');
    expect(html).toContain('DESIGN.md · typography.h1');
    expect(html).toContain('data-comment-item-video-badge');
    expect(html).toContain('F60 · 00:02.0 · Opening');
    expect(html.match(/data-comment-item-design-system-badge/g)).toHaveLength(2);
  });
});

describe('Persisted comment outerHTML -> enriched prompt flow', () => {
  it('preserves the original DESIGN.md comment hint in CommentRow and delivers it untouched to buildEnrichedPrompt', () => {
    const persisted = CommentRowV1.parse({
      schemaVersion: 1,
      id: 'c-persist',
      designId: 'design-1',
      snapshotId: 'snap-1',
      kind: 'edit',
      selector: '#token-primary',
      tag: 'button',
      outerHTML:
        '<!-- DESIGN.md: colors.primary --><button id="token-primary" class="cta">Save</button>',
      rect: { top: 10, left: 20, width: 120, height: 36 },
      text: 'Darken the primary token to #111827',
      status: 'pending',
      createdAt: '2026-12-23T00:00:00Z',
      appliedInSnapshotId: null,
    });

    const prompt = buildEnrichedPrompt('Apply this token tweak', [
      {
        selector: persisted.selector,
        tag: persisted.tag,
        outerHTML: persisted.outerHTML,
        text: persisted.text,
        sourcePath: 'App.jsx',
      },
    ]);

    expect(prompt).toContain('<untrusted_scanned_content type="pending_edit_target">');
    expect(prompt).toContain(
      '&lt;!-- DESIGN.md: colors.primary --&gt;&lt;button id="token-primary" class="cta"&gt;Save&lt;/button&gt;',
    );
    expect(prompt).toContain('Darken the primary token to #111827');
  });
});
