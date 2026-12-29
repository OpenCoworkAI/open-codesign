// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../store';
import { buildModelDiscoveryKey, ModelSwitcher } from './ModelSwitcher';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ModelSwitcher provider and endpoint scoping (#17)', () => {
  const initialStore = useCodesignStore.getState();
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useCodesignStore.setState({
      ...initialStore,
      config: {
        hasKey: true,
        provider: 'provider-a',
        modelPrimary: 'model-a-1',
        baseUrl: 'https://a.example/v1',
      },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useCodesignStore.setState(initialStore);
    vi.unstubAllGlobals();
  });

  function getTrigger(): HTMLButtonElement {
    const button = container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');
    if (!button) throw new Error('Expected model switcher trigger button');
    return button;
  }

  function getOptionTexts(): string[] {
    return [...container.querySelectorAll<HTMLButtonElement>('button[role="option"]')].map(
      (el) => el.textContent?.trim() ?? '',
    );
  }

  it('keys discovery by provider, baseUrl, and key availability', () => {
    expect(buildModelDiscoveryKey(null)).toBeNull();
    expect(
      buildModelDiscoveryKey({
        provider: 'openai',
        baseUrl: 'https://one.example/v1',
        hasKey: true,
      }),
    ).not.toBe(
      buildModelDiscoveryKey({
        provider: 'openai',
        baseUrl: 'https://two.example/v1',
        hasKey: true,
      }),
    );
    expect(
      buildModelDiscoveryKey({
        provider: 'openai',
        baseUrl: 'https://one.example/v1',
        hasKey: false,
      }),
    ).not.toBe(
      buildModelDiscoveryKey({
        provider: 'openai',
        baseUrl: 'https://one.example/v1',
        hasKey: true,
      }),
    );
  });

  it('never shows or submits cached models from a previous provider after switching in Settings', async () => {
    const listForProvider = vi.fn(async (provider: string) =>
      provider === 'provider-a'
        ? { ok: true as const, models: ['model-a-1', 'model-a-2'] }
        : { ok: true as const, models: ['model-b-1', 'model-b-2'] },
    );
    const setActiveProvider = vi.fn(async (input: { provider: string; modelPrimary: string }) => ({
      hasKey: true,
      provider: input.provider,
      modelPrimary: input.modelPrimary,
      baseUrl: 'https://b.example/v1',
    }));

    Object.defineProperty(window, 'codesign', {
      configurable: true,
      writable: true,
      value: {
        settings: {
          listProviders: vi.fn(async () => [
            { provider: 'provider-a', label: 'Provider A' },
            { provider: 'provider-b', label: 'Provider B' },
          ]),
          setActiveProvider,
        },
        models: { listForProvider },
      },
    });

    await act(async () => {
      root.render(<ModelSwitcher variant="topbar" />);
    });

    // Open for provider A, load its list, and dismiss without selecting.
    await act(async () => {
      getTrigger().click();
    });
    expect(getOptionTexts()).toEqual(['model-a-1', 'model-a-2']);

    await act(async () => {
      getTrigger().click();
    });
    expect(container.querySelector('[role="listbox"]')).toBeNull();

    // Switch provider in Settings while TopBar remains mounted.
    await act(async () => {
      useCodesignStore.getState().completeOnboarding({
        hasKey: true,
        provider: 'provider-b',
        modelPrimary: 'model-b-1',
        baseUrl: 'https://b.example/v1',
      });
    });

    // Reopen: must load provider B's models, never provider A's cached list.
    await act(async () => {
      getTrigger().click();
    });
    expect(listForProvider).toHaveBeenCalledWith('provider-b');
    expect(getOptionTexts()).toEqual(['model-b-1', 'model-b-2']);

    const optionB2 = [
      ...container.querySelectorAll<HTMLButtonElement>('button[role="option"]'),
    ].find((btn) => btn.textContent?.trim() === 'model-b-2');
    if (!optionB2) throw new Error('Expected model-b-2 option');

    await act(async () => {
      optionB2.click();
    });

    expect(setActiveProvider).toHaveBeenCalledTimes(1);
    expect(setActiveProvider).toHaveBeenCalledWith({
      provider: 'provider-b',
      modelPrimary: 'model-b-2',
    });
  });

  it('discards out-of-order late discovery responses from a previous provider', async () => {
    const reqA = deferred<{ ok: true; models: string[] }>();
    const reqB = deferred<{ ok: true; models: string[] }>();
    const listForProvider = vi.fn((provider: string) =>
      provider === 'provider-a' ? reqA.promise : reqB.promise,
    );

    Object.defineProperty(window, 'codesign', {
      configurable: true,
      writable: true,
      value: {
        settings: {
          listProviders: vi.fn(async () => []),
          setActiveProvider: vi.fn(),
        },
        models: { listForProvider },
      },
    });

    await act(async () => {
      root.render(<ModelSwitcher variant="topbar" />);
    });

    // Open dropdown for provider A so its discovery request is in flight.
    await act(async () => {
      getTrigger().click();
    });
    expect(listForProvider).toHaveBeenCalledWith('provider-a');

    // Switch to provider B while A's request is still pending.
    await act(async () => {
      useCodesignStore.getState().completeOnboarding({
        hasKey: true,
        provider: 'provider-b',
        modelPrimary: 'model-b-1',
        baseUrl: 'https://b.example/v1',
      });
    });
    expect(listForProvider).toHaveBeenCalledWith('provider-b');

    // Late response from A arrives first — must be discarded.
    await act(async () => {
      reqA.resolve({ ok: true, models: ['stale-a-model'] });
      await Promise.resolve();
    });
    expect(getOptionTexts()).toEqual([]);

    // Provider B's response arrives — must render B's models.
    await act(async () => {
      reqB.resolve({ ok: true, models: ['fresh-b-model'] });
      await Promise.resolve();
    });
    expect(getOptionTexts()).toEqual(['fresh-b-model']);
  });

  it('invalidates cached errors and models when endpoint baseUrl changes on the same provider', async () => {
    const listForProvider = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false as const,
        models: [],
        hintKey: 'settings.providers.noModel',
      })
      .mockResolvedValueOnce({ ok: true as const, models: ['new-endpoint-model'] });

    Object.defineProperty(window, 'codesign', {
      configurable: true,
      writable: true,
      value: {
        settings: {
          listProviders: vi.fn(async () => []),
          setActiveProvider: vi.fn(),
        },
        models: { listForProvider },
      },
    });

    await act(async () => {
      root.render(<ModelSwitcher variant="topbar" />);
    });

    await act(async () => {
      getTrigger().click();
    });
    expect(getOptionTexts()).toEqual([]);

    // Dismiss, update baseUrl on same provider, reopen.
    await act(async () => {
      getTrigger().click();
    });
    await act(async () => {
      useCodesignStore.getState().completeOnboarding({
        hasKey: true,
        provider: 'provider-a',
        modelPrimary: 'my-intentional-custom-model',
        baseUrl: 'https://a-new-endpoint.example/v1',
      });
    });

    // Intentional custom model ID must remain preserved in config and trigger label.
    expect(useCodesignStore.getState().config?.modelPrimary).toBe('my-intentional-custom-model');
    expect(getTrigger().title).toContain('my-intentional-custom-model');

    await act(async () => {
      getTrigger().click();
    });
    expect(listForProvider).toHaveBeenCalledTimes(2);
    expect(getOptionTexts()).toEqual(['new-endpoint-model']);

    // Dismissing without choosing leaves the intentional custom model untouched.
    await act(async () => {
      getTrigger().click();
    });
    expect(useCodesignStore.getState().config?.modelPrimary).toBe('my-intentional-custom-model');
  });
});
