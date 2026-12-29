interface FeatureCommandLine {
  hasSwitch(name: string): boolean;
  getSwitchValue?(name: string): string;
  appendSwitch(name: string, value?: string): void;
}

function splitFeatures(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * Chromium 146 / Electron 42 enables SkiaGraphite (Dawn/D3D12) on Windows,
 * which can stall the compositor on hybrid-GPU and virtual-display systems.
 * Disable SkiaGraphite by default on Windows unless explicitly enabled via
 * `--enable-features=SkiaGraphite`. Must run before `app.whenReady()`.
 */
export function applyWindowsGpuWorkarounds(
  platform: NodeJS.Platform,
  commandLine: FeatureCommandLine,
): { disabledSkiaGraphite: boolean } {
  if (platform !== 'win32') return { disabledSkiaGraphite: false };

  const enabled = commandLine.getSwitchValue
    ? splitFeatures(commandLine.getSwitchValue('enable-features'))
    : [];
  if (enabled.includes('SkiaGraphite')) return { disabledSkiaGraphite: false };

  const existing =
    commandLine.hasSwitch('disable-features') && commandLine.getSwitchValue
      ? splitFeatures(commandLine.getSwitchValue('disable-features'))
      : [];
  if (existing.includes('SkiaGraphite')) return { disabledSkiaGraphite: false };

  commandLine.appendSwitch('disable-features', [...existing, 'SkiaGraphite'].join(','));
  return { disabledSkiaGraphite: true };
}
