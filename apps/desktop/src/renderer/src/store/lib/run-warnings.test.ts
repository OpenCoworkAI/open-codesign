import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSurfacedRunWarningsForTest, surfaceRunWarnings } from './run-warnings';

describe('surfaceRunWarnings', () => {
  beforeEach(() => {
    resetSurfacedRunWarningsForTest();
  });

  it('surfaces deduplicated warnings once per generationId', () => {
    const pushToast = vi.fn();

    expect(
      surfaceRunWarnings(
        'gen-1',
        ['Context was trimmed to fit.', 'Context was trimmed to fit.', 'Memory unavailable.'],
        pushToast,
      ),
    ).toBe(true);
    expect(pushToast).toHaveBeenCalledTimes(1);
    expect(pushToast).toHaveBeenCalledWith({
      variant: 'info',
      title: 'Context was trimmed to fit.',
      description: 'Memory unavailable.',
    });

    // Second call (e.g. both IPC response and run_settled event) is deduplicated.
    expect(surfaceRunWarnings('gen-1', ['Context was trimmed to fit.'], pushToast)).toBe(false);
    expect(pushToast).toHaveBeenCalledTimes(1);
  });

  it('ignores empty warning arrays', () => {
    const pushToast = vi.fn();
    expect(surfaceRunWarnings('gen-2', [], pushToast)).toBe(false);
    expect(surfaceRunWarnings('gen-2', ['   '], pushToast)).toBe(false);
    expect(pushToast).not.toHaveBeenCalled();
  });
});
