import { beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotCanvasesForClone } from './motion-settle';
import { renderNativeSlides } from './pptx-native';
import {
  cleanupExportBrowser,
  removeTempDirBestEffort,
  renderArtifactBodyHtml,
} from './rendered-html';

const launchMock = vi.fn();
const newPageMock = vi.fn();
const setViewportMock = vi.fn();
const setContentMock = vi.fn();
const evaluateMock = vi.fn();
const closeMock = vi.fn();
const onMock = vi.fn();
const setDefaultTimeoutMock = vi.fn();

const { rmMock } = vi.hoisted(() => ({ rmMock: vi.fn() }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  rmMock.mockImplementation(actual.rm);
  return { ...actual, rm: rmMock };
});

vi.mock('puppeteer-core', () => ({
  default: { launch: launchMock },
}));

vi.mock('./chrome-discovery', () => ({
  findSystemChrome: vi.fn(async () => '/tmp/fake-chrome'),
}));

beforeEach(() => {
  vi.clearAllMocks();
  launchMock.mockResolvedValue({
    newPage: newPageMock,
    close: closeMock,
  });
  newPageMock.mockResolvedValue({
    setViewport: setViewportMock,
    setContent: setContentMock,
    evaluate: evaluateMock,
    on: onMock,
    setDefaultTimeout: setDefaultTimeoutMock,
  });
  evaluateMock.mockImplementation(async (source: unknown) =>
    typeof source === 'string' && source.includes('document.body')
      ? '<main>Rendered</main>'
      : undefined,
  );
});

describe('browser and temp profile cleanup (#27)', () => {
  it('retries transient EBUSY/EPERM removal errors within a bound and succeeds once unlocked', async () => {
    rmMock
      .mockRejectedValueOnce(Object.assign(new Error('busy 1'), { code: 'EBUSY' }))
      .mockRejectedValueOnce(Object.assign(new Error('perm 2'), { code: 'EPERM' }))
      .mockResolvedValueOnce(undefined);

    await expect(
      removeTempDirBestEffort('/tmp/fake-profile', { rmRetries: 3, retryDelayMs: 1 }),
    ).resolves.toBeUndefined();
    expect(rmMock).toHaveBeenCalledTimes(3);
  });

  it('gives up without throwing when transient removal errors persist past retry bound', async () => {
    rmMock.mockRejectedValue(Object.assign(new Error('still locked'), { code: 'EBUSY' }));

    await expect(
      removeTempDirBestEffort('/tmp/fake-profile', { rmRetries: 2, retryDelayMs: 1 }),
    ).resolves.toBeUndefined();
    expect(rmMock).toHaveBeenCalledTimes(3);
  });

  it('still removes userDataDir when browser.close() rejects', async () => {
    rmMock.mockResolvedValueOnce(undefined);
    const badBrowser = { close: vi.fn(async () => Promise.reject(new Error('close boom'))) };

    await expect(
      cleanupExportBrowser(badBrowser, '/tmp/fake-profile', { retryDelayMs: 1 }),
    ).resolves.toBeUndefined();
    expect(badBrowser.close).toHaveBeenCalledTimes(1);
    expect(rmMock).toHaveBeenCalledWith('/tmp/fake-profile', { recursive: true, force: true });
  });

  it('returns rendered HTML from renderArtifactBodyHtml even when browser.close() and rm() fail', async () => {
    closeMock.mockRejectedValueOnce(new Error('close failed'));
    rmMock.mockRejectedValue(Object.assign(new Error('locked'), { code: 'EBUSY' }));

    await expect(
      renderArtifactBodyHtml('<main>Hello</main>', { chromePath: '/tmp/fake-chrome' }),
    ).resolves.toBe('<main>Rendered</main>');
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(rmMock).toHaveBeenCalledWith(expect.stringContaining('codesign-render-'), {
      recursive: true,
      force: true,
    });
  });

  it('preserves the original error from renderArtifactBodyHtml when cleanup also fails', async () => {
    setContentMock.mockRejectedValueOnce(new Error('setContent boom'));
    closeMock.mockRejectedValueOnce(new Error('close boom'));
    rmMock.mockRejectedValue(Object.assign(new Error('rm boom'), { code: 'EPERM' }));

    await expect(
      renderArtifactBodyHtml('<main>Hello</main>', { chromePath: '/tmp/fake-chrome' }),
    ).rejects.toThrow('setContent boom');
  });

  it('preserves the original error from renderNativeSlides when browser.close() and rm() also fail', async () => {
    setContentMock.mockRejectedValueOnce(new Error('native setContent boom'));
    closeMock.mockRejectedValueOnce(new Error('native close boom'));
    rmMock.mockRejectedValue(Object.assign(new Error('native rm boom'), { code: 'EBUSY' }));

    await expect(
      renderNativeSlides('<section><h1>Slide</h1></section>', { chromePath: '/tmp/fake-chrome' }),
    ).rejects.toThrow('native setContent boom');
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(rmMock).toHaveBeenCalledWith(expect.stringContaining('codesign-pptx-native-'), {
      recursive: true,
      force: true,
    });
  });
});

describe('snapshotCanvasesForClone (#29)', () => {
  it('replaces drawn canvases with decoded img snapshots and skips tainted canvases', async () => {
    const replacements: Array<{ next: unknown; prev: unknown }> = [];
    const createdAttrs = new Map<string, string>();
    const decoded = vi.fn(async () => undefined);
    const createdImg = {
      id: '',
      src: '',
      className: '',
      style: { width: '', height: '', display: '' },
      decode: decoded,
      setAttribute: (name: string, value: string) => {
        createdAttrs.set(name, value);
      },
    };
    const chartCanvas = {
      id: 'revenue-chart',
      width: 600,
      height: 300,
      className: 'chart-canvas',
      getAttribute: (name: string) => (name === 'style' ? 'border-radius: 8px;' : null),
      getBoundingClientRect: () => ({ width: 300, height: 150 }),
      toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
      parentNode: {
        replaceChild: (next: unknown, prev: unknown) => {
          replacements.push({ next, prev });
        },
      },
    };
    const taintedCanvas = {
      id: 'tainted-chart',
      width: 200,
      height: 200,
      className: '',
      getAttribute: () => null,
      getBoundingClientRect: () => ({ width: 200, height: 200 }),
      toDataURL: () => {
        throw new Error('SecurityError: tainted canvas');
      },
      parentNode: {
        replaceChild: (next: unknown, prev: unknown) => {
          replacements.push({ next, prev });
        },
      },
    };

    const originalDoc = Reflect.get(globalThis, 'document');
    const originalGetComputedStyle = Reflect.get(globalThis, 'getComputedStyle');
    Reflect.set(globalThis, 'document', {
      querySelectorAll: (sel: string) => (sel === 'canvas' ? [chartCanvas, taintedCanvas] : []),
      createElement: () => createdImg,
    });
    Reflect.set(globalThis, 'getComputedStyle', () => ({
      width: '300px',
      height: '150px',
      display: 'block',
    }));

    try {
      const fakePage = {
        evaluate: async (fn: () => Promise<void>) => fn(),
      } as unknown as Parameters<typeof snapshotCanvasesForClone>[0];
      await snapshotCanvasesForClone(fakePage);

      expect(replacements).toHaveLength(1);
      expect(replacements[0]).toEqual({ next: createdImg, prev: chartCanvas });
      expect(createdImg.src).toBe('data:image/png;base64,iVBORw0KGgo=');
      expect(createdImg.id).toBe('revenue-chart');
      expect(createdImg.className).toBe('chart-canvas');
      expect(createdImg.style.width).toBe('300px');
      expect(createdImg.style.height).toBe('150px');
      expect(createdImg.style.display).toBe('block');
      expect(createdAttrs.get('data-codesign-canvas-snapshot')).toBe('true');
      expect(createdAttrs.get('style')).toBe('border-radius: 8px;');
      expect(decoded).toHaveBeenCalledTimes(1);
    } finally {
      if (originalDoc === undefined) Reflect.deleteProperty(globalThis, 'document');
      else Reflect.set(globalThis, 'document', originalDoc);
      if (originalGetComputedStyle === undefined) {
        Reflect.deleteProperty(globalThis, 'getComputedStyle');
      } else {
        Reflect.set(globalThis, 'getComputedStyle', originalGetComputedStyle);
      }
    }
  });
});
