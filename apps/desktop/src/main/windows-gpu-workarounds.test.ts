import { describe, expect, it, vi } from 'vitest';
import { applyWindowsGpuWorkarounds } from './windows-gpu-workarounds';

function makeCommandLine(initial: Record<string, string> = {}) {
  const switches = new Map<string, string>(Object.entries(initial));
  const appendSwitch = vi.fn((name: string, value = '') => {
    switches.set(name, value);
  });
  return {
    switches,
    commandLine: {
      hasSwitch: (name: string) => switches.has(name),
      getSwitchValue: (name: string) => switches.get(name) ?? '',
      appendSwitch,
    },
    appendSwitch,
  };
}

describe('applyWindowsGpuWorkarounds', () => {
  it('disables SkiaGraphite on Windows by default', () => {
    const { commandLine, appendSwitch } = makeCommandLine();
    expect(applyWindowsGpuWorkarounds('win32', commandLine)).toEqual({
      disabledSkiaGraphite: true,
    });
    expect(appendSwitch).toHaveBeenCalledWith('disable-features', 'SkiaGraphite');
  });

  it('merges SkiaGraphite into existing disable-features', () => {
    const { commandLine, appendSwitch } = makeCommandLine({
      'disable-features': 'CalculateNativeWinOcclusion,HardwareMediaKeyHandling',
    });
    expect(applyWindowsGpuWorkarounds('win32', commandLine)).toEqual({
      disabledSkiaGraphite: true,
    });
    expect(appendSwitch).toHaveBeenCalledWith(
      'disable-features',
      'CalculateNativeWinOcclusion,HardwareMediaKeyHandling,SkiaGraphite',
    );
  });

  it('is a no-op when SkiaGraphite is already disabled or explicitly enabled', () => {
    const alreadyDisabled = makeCommandLine({ 'disable-features': 'SkiaGraphite' });
    expect(applyWindowsGpuWorkarounds('win32', alreadyDisabled.commandLine)).toEqual({
      disabledSkiaGraphite: false,
    });
    expect(alreadyDisabled.appendSwitch).not.toHaveBeenCalled();

    const explicitlyEnabled = makeCommandLine({ 'enable-features': 'SkiaGraphite' });
    expect(applyWindowsGpuWorkarounds('win32', explicitlyEnabled.commandLine)).toEqual({
      disabledSkiaGraphite: false,
    });
    expect(explicitlyEnabled.appendSwitch).not.toHaveBeenCalled();
  });

  it('does nothing on non-Windows platforms', () => {
    const mac = makeCommandLine();
    expect(applyWindowsGpuWorkarounds('darwin', mac.commandLine)).toEqual({
      disabledSkiaGraphite: false,
    });
    expect(mac.appendSwitch).not.toHaveBeenCalled();

    const linux = makeCommandLine();
    expect(applyWindowsGpuWorkarounds('linux', linux.commandLine)).toEqual({
      disabledSkiaGraphite: false,
    });
    expect(linux.appendSwitch).not.toHaveBeenCalled();
  });
});
