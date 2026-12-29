// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../../store';
import { AUTO_DISMISS_MS, scheduleAutoDismiss, ToastViewport } from '../Toast';

describe('Toast auto-dismiss', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dismisses success toasts after 5s', () => {
    const onDismiss = vi.fn();
    scheduleAutoDismiss('success', onDismiss);
    vi.advanceTimersByTime(4999);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses info toasts after 5s', () => {
    const onDismiss = vi.fn();
    scheduleAutoDismiss('info', onDismiss);
    vi.advanceTimersByTime(5000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not auto-dismiss error toasts', () => {
    const onDismiss = vi.fn();
    const cleanup = scheduleAutoDismiss('error', onDismiss);
    expect(cleanup).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('cleanup cancels the pending timer', () => {
    const onDismiss = vi.fn();
    const cleanup = scheduleAutoDismiss('success', onDismiss);
    expect(cleanup).not.toBeNull();
    cleanup?.();
    vi.advanceTimersByTime(10_000);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('exposes 5s for non-error variants and null for error', () => {
    expect(AUTO_DISMISS_MS.success).toBe(5000);
    expect(AUTO_DISMISS_MS.info).toBe(5000);
    expect(AUTO_DISMISS_MS.error).toBeNull();
  });
});

describe('ToastViewport', () => {
  it('hides toasts in fullscreen while transient notices expire on schedule', async () => {
    await initI18n('en');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    const container = document.createElement('div');
    const root = createRoot(container);
    const { pushToast, setPreviewFullscreen } = useCodesignStore.getState();
    const titles = () => useCodesignStore.getState().toasts.map((t) => t.title);
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    try {
      pushToast({ variant: 'error', title: 'Failed' });
      pushToast({ variant: 'info', title: 'Starting' });
      act(() => root.render(<ToastViewport />));
      expect(container.querySelector('[role="status"]')?.textContent).toContain('Starting');

      advance(2000);
      act(() => {
        setPreviewFullscreen(true);
        pushToast({ variant: 'success', title: 'Saved' });
      });
      expect(container.firstElementChild?.hasAttribute('hidden')).toBe(true);
      advance(2999);
      expect(titles()).toEqual(['Failed', 'Starting', 'Saved']);
      advance(1);
      expect(titles()).toEqual(['Failed', 'Saved']);
      advance(2000);
      expect(titles()).toEqual(['Failed']);

      act(() => setPreviewFullscreen(false));
      expect(container.firstElementChild?.hasAttribute('hidden')).toBe(false);
      expect(container.querySelector('[role="status"]')).toBeNull();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('Failed');
    } finally {
      act(() => root.unmount());
      useCodesignStore.setState({ previewFullscreen: false, toasts: [], reportableErrors: [] });
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('pushToast always registers a ReportableError for error toasts', () => {
  beforeEach(() => {
    useCodesignStore.setState({ toasts: [], reportableErrors: [] });
  });

  it('error toast without an explicit localId gets one minted from the store', () => {
    useCodesignStore.getState().pushToast({
      variant: 'error',
      title: 'Boom',
      description: 'Something broke',
    });
    const toasts = useCodesignStore.getState().toasts;
    const errors = useCodesignStore.getState().reportableErrors;
    expect(toasts).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(toasts[0]?.localId).toBe(errors[0]?.localId);
    expect(errors[0]?.code).toBe('RENDERER_ERROR');
    expect(errors[0]?.message).toBe('Something broke');
  });

  it('info toasts do not register a ReportableError', () => {
    useCodesignStore.getState().pushToast({ variant: 'info', title: 'hello' });
    expect(useCodesignStore.getState().reportableErrors).toHaveLength(0);
  });
});
