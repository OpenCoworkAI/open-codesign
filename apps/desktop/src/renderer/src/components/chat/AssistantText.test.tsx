// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../../store';
import { AssistantText, classifyAssistantMarkdownHref } from './AssistantText';

beforeAll(async () => {
  await initI18n('en');
});

afterEach(() => {
  Reflect.deleteProperty(window, 'codesign');
  vi.unstubAllGlobals();
  useCodesignStore.setState({ toasts: [] });
});

describe('classifyAssistantMarkdownHref', () => {
  it('classifies http and https URLs as external and anchors as anchor', () => {
    expect(classifyAssistantMarkdownHref('https://example.org/docs')).toEqual({
      kind: 'external',
      url: 'https://example.org/docs',
    });
    expect(classifyAssistantMarkdownHref('http://example.org/legacy')).toEqual({
      kind: 'external',
      url: 'http://example.org/legacy',
    });
    expect(classifyAssistantMarkdownHref('#section-1')).toEqual({
      kind: 'anchor',
      href: '#section-1',
    });
  });

  it('blocks unsafe schemes, relative paths, and embedded credentials', () => {
    expect(classifyAssistantMarkdownHref('javascript:alert(1)')).toEqual({ kind: 'blocked' });
    expect(classifyAssistantMarkdownHref('file:///etc/passwd')).toEqual({ kind: 'blocked' });
    expect(classifyAssistantMarkdownHref('data:text/html,hi')).toEqual({ kind: 'blocked' });
    expect(classifyAssistantMarkdownHref('mailto:user@example.org')).toEqual({ kind: 'blocked' });
    expect(classifyAssistantMarkdownHref('./local.md')).toEqual({ kind: 'blocked' });
    expect(classifyAssistantMarkdownHref('https://user:pass@example.org/')).toEqual({
      kind: 'blocked',
    });
  });
});

describe('AssistantText external Markdown links', () => {
  it('routes clicked https, http, and autolink URLs through window.codesign.openExternal without target=_blank', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const openExternal = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(window, 'codesign', {
      configurable: true,
      value: { openExternal },
    });

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <AssistantText text="Read [Docs](https://example.org/docs), [Legacy](http://example.org/page), and https://react.dev/learn" />,
        );
      });

      const anchors = Array.from(container.querySelectorAll('a'));
      expect(anchors).toHaveLength(3);
      for (const anchor of anchors) {
        expect(anchor.getAttribute('target')).toBeNull();
        expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
      }

      const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => {
        anchors[0]?.dispatchEvent(clickEvent);
      });
      expect(clickEvent.defaultPrevented).toBe(true);

      const middleClick = new MouseEvent('auxclick', {
        bubbles: true,
        cancelable: true,
        button: 1,
      });
      await act(async () => {
        anchors[1]?.dispatchEvent(middleClick);
      });
      expect(middleClick.defaultPrevented).toBe(true);

      const autoClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => {
        anchors[2]?.dispatchEvent(autoClick);
      });

      expect(openExternal).toHaveBeenNthCalledWith(1, 'https://example.org/docs');
      expect(openExternal).toHaveBeenNthCalledWith(2, 'http://example.org/page');
      expect(openExternal).toHaveBeenNthCalledWith(3, 'https://react.dev/learn');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders blocked schemes and relative paths as plain text and keeps fragment anchors local', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const openExternal = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(window, 'codesign', {
      configurable: true,
      value: { openExternal },
    });

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <AssistantText text="[JS](javascript:alert(1)) [File](file:///etc/passwd) [Rel](./other.md) [Cred](https://u:p@example.org) [Jump](#top)" />,
        );
      });

      const anchors = Array.from(container.querySelectorAll('a'));
      expect(anchors).toHaveLength(1);
      expect(anchors[0]?.getAttribute('href')).toBe('#top');
      expect(container.textContent).toContain('JS');
      expect(container.textContent).toContain('File');
      expect(container.textContent).toContain('Rel');
      expect(container.textContent).toContain('Cred');

      await act(async () => {
        anchors[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
      expect(openExternal).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('surfaces an error toast when openExternal rejects a blocked URL', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const openExternal = vi
      .fn<(url: string) => Promise<void>>()
      .mockRejectedValue(new Error('URL not allowed'));
    Object.defineProperty(window, 'codesign', {
      configurable: true,
      value: { openExternal },
    });

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<AssistantText text="[Private](http://192.168.1.1/admin)" />);
      });

      const anchor = container.querySelector('a');
      expect(anchor).not.toBeNull();
      await act(async () => {
        anchor?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });

      const toasts = useCodesignStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0]).toMatchObject({
        variant: 'error',
        title: "Couldn't open the browser",
        description: 'URL not allowed',
      });
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
