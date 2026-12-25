// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../store';
import { TweakPanel } from './TweakPanel';

const initialSource =
  'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accentColor":"#5E6AD2","headline":"Initial Title"}/*EDITMODE-END*/;';

describe('TweakPanel reset persistence', () => {
  const initialStore = useCodesignStore.getState();
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useCodesignStore.setState(initialStore, true);
    Reflect.deleteProperty(window, 'codesign');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps Reset enabled after debounced auto-save and restores pre-edit tokens on click', async () => {
    let diskContent = initialSource;
    const writes: string[] = [];
    Object.defineProperty(window, 'codesign', {
      configurable: true,
      value: {
        files: {
          read: vi.fn(async () => ({
            path: 'App.jsx',
            kind: 'jsx',
            size: diskContent.length,
            updatedAt: '2026-12-24T00:00:00Z',
            content: diskContent,
          })),
          write: vi.fn(async (_designId: string, _path: string, content: string) => {
            diskContent = content;
            writes.push(content);
            return {
              path: 'App.jsx',
              kind: 'jsx',
              size: content.length,
              updatedAt: '2026-12-24T00:00:01Z',
              content,
            };
          }),
        },
      },
    });
    useCodesignStore.setState({
      ...initialStore,
      currentDesignId: 'design-1',
      previewSource: initialSource,
    });

    const iframeRef = createRef<HTMLIFrameElement>();
    let currentSource = { path: 'App.jsx', content: initialSource };
    const rerender = async () => {
      await act(async () => {
        root.render(
          <TweakPanel
            iframeRef={iframeRef}
            presentation="inspector"
            source={currentSource}
            onPersist={(next) => {
              currentSource = { path: next.path, content: next.content };
            }}
          />,
        );
      });
    };

    await rerender();

    const textInputs = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="text"]'),
    );
    const headlineInput = textInputs.find((input) => input.value === 'Initial Title');
    expect(headlineInput).toBeDefined();
    const resetButton = () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Reset to defaults"]');
    expect(resetButton()?.disabled).toBe(true);

    // Edit the non-color HEADLINE tweak control.
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      valueSetter?.call(headlineInput, 'Updated Headline');
      headlineInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(resetButton()?.disabled).toBe(false);

    // Wait for debounced auto-save to persist to workspace and echo back via onPersist.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    await rerender();

    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('Updated Headline');
    // Reset MUST remain enabled after auto-save finishes!
    expect(resetButton()?.disabled).toBe(false);

    // Clicking Reset restores the pre-edit value and writes it back.
    await act(async () => {
      resetButton()?.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    await rerender();

    expect(writes).toHaveLength(2);
    expect(writes[1]).toContain('Initial Title');
    expect(resetButton()?.disabled).toBe(true);
  });
});
