// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import type { ChatMessageRow } from '@open-codesign/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../../store';
import { ChatMessageList } from './ChatMessageList';

function row(seq: number, designId: string, text: string): ChatMessageRow {
  return {
    schemaVersion: 1,
    id: seq,
    designId,
    seq,
    kind: 'user',
    payload: { text },
    snapshotId: null,
    createdAt: '2026-12-18T00:00:00Z',
  };
}

function setScrollGeometry(
  el: HTMLElement,
  geometry: { scrollHeight: number; clientHeight: number; scrollTop: number },
): void {
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    value: geometry.scrollHeight,
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: geometry.clientHeight,
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    writable: true,
    value: geometry.scrollTop,
  });
}

describe('ChatMessageList scroll auto-follow (#18)', () => {
  const initialStore = useCodesignStore.getState();
  let scrollParent: HTMLDivElement;
  let root: Root;
  let scrollIntoViewSpy: ReturnType<typeof vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>>;

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    scrollParent = document.createElement('div');
    document.body.append(scrollParent);
    root = createRoot(scrollParent);
    scrollIntoViewSpy = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    useCodesignStore.setState({ ...initialStore, currentDesignId: 'design-a' });
  });

  afterEach(() => {
    act(() => root.unmount());
    scrollParent.remove();
    useCodesignStore.setState(initialStore);
    vi.unstubAllGlobals();
  });

  it('attaches scroll listener after empty/loading initial render and pauses auto-follow when scrolled up > 48px', async () => {
    // 1. Initial loading render (no scroll content wrapper mounted yet).
    await act(async () => {
      root.render(<ChatMessageList messages={[]} loading={true} empty={<div>Empty state</div>} />);
    });

    // 2. Empty loaded render (still no scroll content wrapper mounted).
    await act(async () => {
      root.render(<ChatMessageList messages={[]} loading={false} empty={<div>Empty state</div>} />);
    });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // 3. First user message + streaming chunk mounts the list and auto-scrolls.
    const msg1 = [row(1, 'design-a', 'Build a landing page')];
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={msg1}
          loading={false}
          isGenerating
          streamingText="Working on hero"
        />,
      );
    });
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);

    // 4. User scrolls up > 48px (distanceFromBottom = 1000 - 500 - 400 = 100 > 48).
    setScrollGeometry(scrollParent, { scrollHeight: 1000, clientHeight: 400, scrollTop: 500 });
    await act(async () => {
      scrollParent.dispatchEvent(new Event('scroll'));
    });

    // 5. Subsequent streaming chunks MUST NOT snap the viewport back to bottom.
    scrollIntoViewSpy.mockClear();
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={msg1}
          loading={false}
          isGenerating
          streamingText="Working on hero section with typography..."
        />,
      );
    });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // 6. User scrolls back near bottom (distanceFromBottom = 1000 - 560 - 400 = 40 <= 48).
    setScrollGeometry(scrollParent, { scrollHeight: 1000, clientHeight: 400, scrollTop: 560 });
    await act(async () => {
      scrollParent.dispatchEvent(new Event('scroll'));
    });

    await act(async () => {
      root.render(
        <ChatMessageList
          messages={msg1}
          loading={false}
          isGenerating
          streamingText="Working on hero section with typography and CTA."
        />,
      );
    });
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
  });

  it('resets auto-follow state when switching designs', async () => {
    const designAMessages = [row(1, 'design-a', 'Design A prompt')];
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={designAMessages}
          loading={false}
          isGenerating
          streamingText="Streaming A"
        />,
      );
    });

    // Scroll up > 48px on Design A to disable auto-follow.
    setScrollGeometry(scrollParent, { scrollHeight: 1200, clientHeight: 400, scrollTop: 200 });
    await act(async () => {
      scrollParent.dispatchEvent(new Event('scroll'));
    });

    scrollIntoViewSpy.mockClear();
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={designAMessages}
          loading={false}
          isGenerating
          streamingText="Streaming A more"
        />,
      );
    });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // Switch to Design B in store -> auto-follow resets to true and scrolls to bottom.
    const designBMessages = [row(1, 'design-b', 'Design B prompt')];
    await act(async () => {
      useCodesignStore.setState({ currentDesignId: 'design-b' });
      root.render(
        <ChatMessageList
          messages={designBMessages}
          loading={false}
          isGenerating
          streamingText="Streaming B"
        />,
      );
    });
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
  });

  it('scrolls an active sibling AskModal panel into view instead of bottomRef above it', async () => {
    const scrolledTargets: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTargets.push(this);
    };

    const msg1 = [row(1, 'design-a', 'Search Vite news')];
    await act(async () => {
      root.render(
        <>
          <ChatMessageList
            messages={msg1}
            loading={false}
            isGenerating
            pendingToolCalls={[
              {
                toolName: 'web_search',
                args: { query: 'Vite' },
                status: 'running',
                startedAt: '2026-12-24T00:00:00Z',
                verbGroup: 'Working',
              },
            ]}
          />
          <section data-codesign-ask-panel="">Permission confirmation</section>
        </>,
      );
    });

    const askPanel = scrollParent.querySelector('[data-codesign-ask-panel]');
    expect(askPanel).not.toBeNull();
    expect(scrolledTargets.length).toBeGreaterThan(0);
    expect(scrolledTargets[scrolledTargets.length - 1]).toBe(askPanel);
  });
});
