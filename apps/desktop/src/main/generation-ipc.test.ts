import { CancelGenerationPayloadV1, CodesignError } from '@open-codesign/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireInFlightWorkspaceGeneration,
  armGenerationTimeout,
  cancelGenerationRequest,
  extractGenerationTimeoutError,
  generationRequestTimeoutMs,
  listInFlightGenerations,
  shouldRecordDiagnosticError,
  withInFlightGeneration,
  withInFlightGenerationForDesign,
} from './generation-ipc';

function makeController() {
  return { abort: vi.fn() } as unknown as AbortController;
}

describe('cancelGenerationRequest', () => {
  it('parses the public v1 cancel-generation payload', () => {
    const payload = CancelGenerationPayloadV1.parse({
      schemaVersion: 1,
      generationId: 'gen-1',
    });

    expect(payload).toEqual({
      schemaVersion: 1,
      generationId: 'gen-1',
    });
  });

  it('throws on invalid IPC payloads without aborting in-flight requests', () => {
    const controller = makeController();
    const inFlight = new Map([['gen-1', controller]]);
    const logIpc = { info: vi.fn() };

    expect(() => cancelGenerationRequest(undefined, inFlight, logIpc)).toThrow(CodesignError);
    expect(controller.abort).not.toHaveBeenCalled();
    expect(inFlight.has('gen-1')).toBe(true);
    expect(logIpc.info).not.toHaveBeenCalled();
  });

  it('aborts only the requested generation', () => {
    const target = makeController();
    const other = makeController();
    const inFlight = new Map([
      ['gen-1', target],
      ['gen-2', other],
    ]);
    const logIpc = { info: vi.fn() };

    cancelGenerationRequest('gen-1', inFlight, logIpc);

    expect(target.abort).toHaveBeenCalledOnce();
    expect(other.abort).not.toHaveBeenCalled();
    expect(inFlight.get('gen-1')).toBe(target);
    expect(inFlight.has('gen-2')).toBe(true);
    expect(logIpc.info).toHaveBeenCalledWith('generate.cancelled', { id: 'gen-1' });
  });

  it('is a noop when the generationId is not in the in-flight map', () => {
    const other = makeController();
    const inFlight = new Map([['gen-2', other]]);
    const logIpc = { info: vi.fn() };

    cancelGenerationRequest('gen-unknown', inFlight, logIpc);

    expect(other.abort).not.toHaveBeenCalled();
    expect(inFlight.has('gen-2')).toBe(true);
    expect(logIpc.info).not.toHaveBeenCalled();
  });

  it('rejects CancelGenerationPayloadV1 with empty generationId or missing schemaVersion', () => {
    expect(() => CancelGenerationPayloadV1.parse({ schemaVersion: 1, generationId: '' })).toThrow();
    expect(() => CancelGenerationPayloadV1.parse({ generationId: 'gen-1' })).toThrow();
    expect(() =>
      CancelGenerationPayloadV1.parse({ schemaVersion: 2, generationId: 'gen-1' }),
    ).toThrow();
  });
});

describe('withInFlightGeneration', () => {
  it('registers a generation while it runs and clears it after success', async () => {
    const controller = new AbortController();
    const inFlight = new Map<string, AbortController>();

    const result = await withInFlightGeneration('gen-1', inFlight, controller, async () => {
      expect(inFlight.get('gen-1')).toBe(controller);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(inFlight.has('gen-1')).toBe(false);
  });

  it('clears a generation when preflight work throws before timeout arming', async () => {
    const controller = new AbortController();
    const inFlight = new Map<string, AbortController>();
    const error = new CodesignError('unsupported reference URL', 'REFERENCE_URL_UNSUPPORTED');

    await expect(
      withInFlightGeneration('gen-1', inFlight, controller, async () => {
        expect(inFlight.get('gen-1')).toBe(controller);
        throw error;
      }),
    ).rejects.toBe(error);

    expect(inFlight.has('gen-1')).toBe(false);
  });

  it('does not clear a newer controller registered under the same id', async () => {
    const oldController = new AbortController();
    const newController = new AbortController();
    const inFlight = new Map<string, AbortController>();

    const result = await withInFlightGeneration('gen-1', inFlight, oldController, async () => {
      inFlight.set('gen-1', newController);
      return 'old-done';
    });

    expect(result).toBe('old-done');
    expect(inFlight.get('gen-1')).toBe(newController);
  });
});

describe('withInFlightGenerationForDesign', () => {
  it('rejects a second generation for the same design while the first is running', async () => {
    const controller = new AbortController();
    const otherController = new AbortController();
    const inFlight = new Map<string, AbortController>();
    const inFlightByDesign = new Map<string, { generationId: string; startedAt: number }>();
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withInFlightGenerationForDesign(
      'gen-1',
      'design-1',
      inFlight,
      inFlightByDesign,
      controller,
      async () => {
        await firstDone;
        return 'done';
      },
    );

    await vi.waitFor(() => expect(inFlightByDesign.get('design-1')?.generationId).toBe('gen-1'));
    await expect(
      withInFlightGenerationForDesign(
        'gen-2',
        'design-1',
        inFlight,
        inFlightByDesign,
        otherController,
        async () => 'should-not-run',
      ),
    ).rejects.toMatchObject({
      name: 'CodesignError',
      code: 'GENERATION_ALREADY_RUNNING',
    });

    expect(inFlight.get('gen-1')).toBe(controller);
    expect(inFlight.has('gen-2')).toBe(false);
    releaseFirst();
    await expect(first).resolves.toBe('done');
    expect(inFlightByDesign.has('design-1')).toBe(false);
  });

  it('allows different designs to run concurrently', async () => {
    const inFlight = new Map<string, AbortController>();
    const inFlightByDesign = new Map<string, { generationId: string; startedAt: number }>();
    const firstController = new AbortController();
    const secondController = new AbortController();

    await expect(
      Promise.all([
        withInFlightGenerationForDesign(
          'gen-1',
          'design-1',
          inFlight,
          inFlightByDesign,
          firstController,
          async () => 'one',
        ),
        withInFlightGenerationForDesign(
          'gen-2',
          'design-2',
          inFlight,
          inFlightByDesign,
          secondController,
          async () => 'two',
        ),
      ]),
    ).resolves.toEqual(['one', 'two']);
  });

  it('retains design and workspace ownership until a cancelled worker actually settles', async () => {
    const controller = new AbortController();
    const inFlight = new Map<string, AbortController>();
    const inFlightByDesign = new Map<string, { generationId: string; startedAt: number }>();
    const inFlightByWorkspace = new Map<string, { generationId: string; startedAt: number }>();
    let finishWorker!: () => void;
    const workerDone = new Promise<void>((resolve) => {
      finishWorker = resolve;
    });
    const first = withInFlightGenerationForDesign(
      'gen-1',
      'design-1',
      inFlight,
      inFlightByDesign,
      controller,
      async () => {
        const release = acquireInFlightWorkspaceGeneration(
          'gen-1',
          '/workspace',
          inFlightByWorkspace,
        );
        try {
          await workerDone;
        } finally {
          release();
        }
      },
    );
    try {
      cancelGenerationRequest(
        'gen-1',
        inFlight,
        { info: vi.fn() },
        inFlightByDesign,
        inFlightByWorkspace,
      );
      expect(controller.signal.aborted).toBe(true);
      expect(inFlight.get('gen-1')).toBe(controller);
      expect(inFlightByDesign.get('design-1')?.generationId).toBe('gen-1');
      expect(inFlightByWorkspace.get('/workspace')?.generationId).toBe('gen-1');
      await expect(
        withInFlightGenerationForDesign(
          'gen-2',
          'design-1',
          inFlight,
          inFlightByDesign,
          new AbortController(),
          async () => 'unexpected',
        ),
      ).rejects.toMatchObject({ code: 'GENERATION_ALREADY_RUNNING' });
      expect(() =>
        acquireInFlightWorkspaceGeneration('gen-2', '/workspace', inFlightByWorkspace),
      ).toThrow(CodesignError);
    } finally {
      finishWorker();
      await first;
    }
    expect(inFlight.size).toBe(0);
    expect(inFlightByDesign.size).toBe(0);
    expect(inFlightByWorkspace.size).toBe(0);
  });

  it('rejects an identical generation id without rerunning the same design', async () => {
    const controller = new AbortController();
    const inFlight = new Map([['gen-1', controller]]);
    const inFlightByDesign = new Map([['design-1', { generationId: 'gen-1', startedAt: 1234 }]]);
    const duplicate = vi.fn(async () => 'unexpected');
    await expect(
      withInFlightGenerationForDesign(
        'gen-1',
        'design-1',
        inFlight,
        inFlightByDesign,
        new AbortController(),
        duplicate,
      ),
    ).rejects.toMatchObject({ code: 'GENERATION_ALREADY_RUNNING' });
    expect(duplicate).not.toHaveBeenCalled();
    expect(inFlight.get('gen-1')).toBe(controller);
    expect(inFlightByDesign.get('design-1')).toEqual({ generationId: 'gen-1', startedAt: 1234 });
  });

  it("rejects reusing another design's generation id without stealing cancellation ownership", async () => {
    const controller = new AbortController();
    const inFlight = new Map([['gen-1', controller]]);
    const inFlightByDesign = new Map([['design-1', { generationId: 'gen-1', startedAt: 1234 }]]);
    const duplicate = vi.fn(async () => 'unexpected');
    await expect(
      withInFlightGenerationForDesign(
        'gen-1',
        'design-2',
        inFlight,
        inFlightByDesign,
        new AbortController(),
        duplicate,
      ),
    ).rejects.toMatchObject({ code: 'GENERATION_ALREADY_RUNNING' });
    expect(duplicate).not.toHaveBeenCalled();
    expect(inFlight.get('gen-1')).toBe(controller);
    expect(inFlightByDesign.has('design-2')).toBe(false);
  });
});

describe('acquireInFlightWorkspaceGeneration', () => {
  it('rejects reacquiring the same workspace with the same generation id', () => {
    const owners = new Map<string, { generationId: string; startedAt: number }>();
    const release = acquireInFlightWorkspaceGeneration('gen-1', '/workspace', owners);
    expect(() => acquireInFlightWorkspaceGeneration('gen-1', '/workspace', owners)).toThrow(
      CodesignError,
    );
    expect(owners.get('/workspace')?.generationId).toBe('gen-1');
    release();
    expect(owners.size).toBe(0);
  });
  it('rejects a second generation for the same workspace while the first is running', () => {
    const inFlightByWorkspace = new Map<string, { generationId: string; startedAt: number }>();
    const release = acquireInFlightWorkspaceGeneration('gen-1', '/workspace', inFlightByWorkspace);

    expect(() =>
      acquireInFlightWorkspaceGeneration('gen-2', '/workspace', inFlightByWorkspace),
    ).toThrow(CodesignError);

    release();
    expect(inFlightByWorkspace.has('/workspace')).toBe(false);
  });

  it('allows different workspaces to run concurrently', () => {
    const inFlightByWorkspace = new Map<string, { generationId: string; startedAt: number }>();
    const releaseOne = acquireInFlightWorkspaceGeneration(
      'gen-1',
      '/workspace-a',
      inFlightByWorkspace,
    );
    const releaseTwo = acquireInFlightWorkspaceGeneration(
      'gen-2',
      '/workspace-b',
      inFlightByWorkspace,
    );

    expect([...inFlightByWorkspace.keys()].sort()).toEqual(['/workspace-a', '/workspace-b']);

    releaseOne();
    releaseTwo();
    expect(inFlightByWorkspace.size).toBe(0);
  });
});

describe('listInFlightGenerations', () => {
  it('returns design/generation start times from the main-process in-flight registry', () => {
    const inFlightByDesign = new Map([
      ['design-b', { generationId: 'gen-b', startedAt: 2000 }],
      ['design-a', { generationId: 'gen-a', startedAt: 1000 }],
    ]);

    expect(listInFlightGenerations(inFlightByDesign)).toEqual([
      { designId: 'design-a', generationId: 'gen-a', startedAt: 1000 },
      { designId: 'design-b', generationId: 'gen-b', startedAt: 2000 },
    ]);
  });
});

describe('armGenerationTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts the controller with a CodesignError after the configured timeout', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    const clear = await armGenerationTimeout('gen-1', controller, async () => 5, logger);

    expect(controller.signal.aborted).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBeInstanceOf(CodesignError);
    expect((controller.signal.reason as CodesignError).code).toBe('GENERATION_TIMEOUT');
    expect(logger.warn).toHaveBeenCalledWith('generate.timeout.fired', {
      id: 'gen-1',
      timeoutSec: 5,
    });
    clear();
  });

  it('does not abort when clear() is called before the timeout fires', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    const clear = await armGenerationTimeout('gen-1', controller, async () => 60, logger);
    clear();
    vi.advanceTimersByTime(120_000);

    expect(controller.signal.aborted).toBe(false);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('rethrows as PREFERENCES_READ_FAIL when reading preferences fails — never silently unbounded', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    await expect(
      armGenerationTimeout(
        'gen-1',
        controller,
        async () => {
          throw new Error('disk gone');
        },
        logger,
      ),
    ).rejects.toMatchObject({
      name: 'CodesignError',
      code: 'PREFERENCES_READ_FAIL',
    });

    expect(controller.signal.aborted).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      'generate.timeout.prefs_read_failed',
      expect.objectContaining({ id: 'gen-1', message: 'disk gone' }),
    );
  });

  it('treats 0 as disabled and does not arm a timeout', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    const clear = await armGenerationTimeout('gen-1', controller, async () => 0, logger);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(7 * 24 * 60 * 60 * 1000);
    clear();

    expect(controller.signal.aborted).toBe(false);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    21600, 43200, 86400,
  ])('waits the full %s seconds before aborting an overnight generation', async (timeoutSec) => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };
    const clear = await armGenerationTimeout(
      'gen-overnight',
      controller,
      async () => timeoutSec,
      logger,
    );

    vi.advanceTimersByTime(timeoutSec * 1000 - 1);
    expect(controller.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toMatchObject({ code: 'GENERATION_TIMEOUT' });
    expect(logger.warn).toHaveBeenCalledWith('generate.timeout.fired', {
      id: 'gen-overnight',
      timeoutSec,
    });
    clear();
  });

  it('clamps very large timeout values to Node setTimeout int32 cap so the abort does not fire immediately', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    const clear = await armGenerationTimeout('gen-1', controller, async () => 99_999_999, logger);

    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    const delay = setTimeoutSpy.mock.calls[0]?.[1];
    expect(delay).toBe(2_147_483_647);

    vi.advanceTimersByTime(1);
    expect(controller.signal.aborted).toBe(false);

    setTimeoutSpy.mockRestore();
    clear();
  });

  it('throws PREFERENCES_INVALID_TIMEOUT when the timeout value is NaN', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    await expect(
      armGenerationTimeout('gen-1', controller, async () => Number.NaN, logger),
    ).rejects.toMatchObject({ name: 'CodesignError', code: 'PREFERENCES_INVALID_TIMEOUT' });
    expect(controller.signal.aborted).toBe(false);
  });

  it('throws PREFERENCES_INVALID_TIMEOUT when the timeout value is negative', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    await expect(
      armGenerationTimeout('gen-1', controller, async () => -1, logger),
    ).rejects.toMatchObject({ name: 'CodesignError', code: 'PREFERENCES_INVALID_TIMEOUT' });
    expect(controller.signal.aborted).toBe(false);
  });
});

describe('generationRequestTimeoutMs', () => {
  it('matches the configured generation timeout instead of the SDK 10-minute default', () => {
    expect(generationRequestTimeoutMs(1200)).toBe(1_200_000);
    expect(generationRequestTimeoutMs(7200)).toBe(7_200_000);
  });

  it('uses the largest timer delay when the generation timeout is disabled or huge', () => {
    expect(generationRequestTimeoutMs(0)).toBe(2_147_483_647);
    expect(generationRequestTimeoutMs(10 ** 9)).toBe(2_147_483_647);
  });
});

describe('extractGenerationTimeoutError', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the CodesignError stashed by armGenerationTimeout so the SDK-rewritten AbortError can be upgraded back to GENERATION_TIMEOUT', async () => {
    const controller = new AbortController();
    const logger = { warn: vi.fn() };

    await armGenerationTimeout('gen-1', controller, async () => 3, logger);
    vi.advanceTimersByTime(3000);

    const recovered = extractGenerationTimeoutError(controller.signal);
    expect(recovered).toBeInstanceOf(CodesignError);
    expect(recovered?.code).toBe('GENERATION_TIMEOUT');
    expect(recovered?.message).toContain('3s');
    expect(recovered?.message).toContain('Settings');
    expect(shouldRecordDiagnosticError(recovered, controller.signal)).toBe(true);
  });

  it('returns null when the controller was cancelled by the user', () => {
    const controller = new AbortController();
    cancelGenerationRequest('gen-1', new Map([['gen-1', controller]]), { info: vi.fn() });
    expect(extractGenerationTimeoutError(controller.signal)).toBeNull();
  });

  it('returns null when the signal has not been aborted', () => {
    const controller = new AbortController();
    expect(extractGenerationTimeoutError(controller.signal)).toBeNull();
  });

  it('returns null when the abort reason is some other CodesignError (not a timeout)', () => {
    const controller = new AbortController();
    controller.abort(new CodesignError('something else', 'PROVIDER_ABORTED'));
    expect(extractGenerationTimeoutError(controller.signal)).toBeNull();
  });
});

describe('shouldRecordDiagnosticError', () => {
  const aborted = new CodesignError('Request was aborted', 'PROVIDER_ABORTED');

  it('skips only PROVIDER_ABORTED after Stop', () => {
    const controller = new AbortController();
    cancelGenerationRequest('gen-1', new Map([['gen-1', controller]]), { info: vi.fn() });

    expect(controller.signal.reason).toMatchObject({ name: 'AbortError' });
    expect(shouldRecordDiagnosticError(aborted, controller.signal)).toBe(false);
    const failure = new CodesignError('Connection error', 'PROVIDER_ERROR');
    expect(shouldRecordDiagnosticError(failure, controller.signal)).toBe(true);
    expect(shouldRecordDiagnosticError(new Error('unexpected'), controller.signal)).toBe(true);
  });

  it('records upstream aborts with a live signal or no signal (title generation)', () => {
    expect(shouldRecordDiagnosticError(aborted, new AbortController().signal)).toBe(true);
    expect(shouldRecordDiagnosticError(aborted)).toBe(true);
  });

  it('records an internal abort even if Stop arrives later', () => {
    const controller = new AbortController();
    controller.abort(new Error('journal failed'));
    expect(shouldRecordDiagnosticError(aborted, controller.signal)).toBe(true);

    cancelGenerationRequest('gen-1', new Map([['gen-1', controller]]), { info: vi.fn() });
    expect(shouldRecordDiagnosticError(aborted, controller.signal)).toBe(true);
  });

  it('records a shutdown abort with the default AbortError', () => {
    const controller = new AbortController();
    controller.abort();
    expect(shouldRecordDiagnosticError(aborted, controller.signal)).toBe(true);
  });
});
