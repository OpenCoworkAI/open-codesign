import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';

export interface AppPaths {
  config: string;
  configFolder: string;
  logs: string;
  logsFolder: string;
  data: string;
}

export type StorageKind = 'config' | 'logs' | 'data';

export interface StorageLocations {
  configDir?: string;
  logsDir?: string;
  dataDir?: string;
}

export type StorageLocationPatch = Partial<
  Record<keyof StorageLocations, string | null | undefined>
>;

export interface StoragePathDefaults {
  configDir: string;
  logsDir: string;
  dataDir: string;
}

interface StorageSettingsFile extends StorageLocations {
  schemaVersion: 1;
}

const STORAGE_SETTINGS_FILE = 'storage-settings.json';

let bootstrapUserDataDir: string | null = null;
let activeLocations: StorageLocations = {};
let recoveryWarnings: string[] = [];

export function getStorageRecoveryWarnings(): string[] {
  return [...recoveryWarnings];
}

export function buildAppPaths(configFile: string, logFile: string, dataDir: string): AppPaths {
  return {
    config: configFile,
    configFolder: dirname(configFile),
    logs: logFile,
    logsFolder: dirname(logFile),
    data: dataDir,
  };
}

export function initStorageSettings(defaultUserDataDir: string): StorageLocations {
  bootstrapUserDataDir = defaultUserDataDir;
  recoveryWarnings = [];
  activeLocations = readStorageLocationsSync(defaultUserDataDir);
  return getActiveStorageLocations();
}

export interface BootStorageOptions {
  ensureDir?: (dir: string) => void;
  applyDataDir?: (dir: string) => void;
}

/**
 * Resilient boot-time wrapper around `initStorageSettings()`.
 *
 * Runs synchronously at module bootstrap before Electron's logger or crash
 * dialogs exist. Instead of throwing and aborting launch on corrupt
 * `storage-settings.json` or a disconnected custom drive/folder, it falls back
 * to the default folder for this session while leaving `storage-settings.json`
 * and user files on disk untouched, recording bilingual recovery warnings to
 * surface once `app.whenReady()` fires.
 */
export function initStorageSettingsForBoot(
  defaultUserDataDir: string,
  options: BootStorageOptions = {},
): StorageLocations {
  const ensureDir = options.ensureDir ?? ((dir: string) => mkdirSync(dir, { recursive: true }));
  let locations: StorageLocations;
  try {
    locations = initStorageSettings(defaultUserDataDir);
  } catch (err) {
    bootstrapUserDataDir = defaultUserDataDir;
    activeLocations = {};
    recoveryWarnings = [
      `Could not load storage-settings.json (${err instanceof Error ? err.message : String(err)}). This session uses the default folders. storage-settings.json and existing files have not been moved or changed. Check or repair storage-settings.json, or re-select folders in Settings > Storage.\n无法读取 storage-settings.json（${err instanceof Error ? err.message : String(err)}），本次启动将使用默认目录。原文件与 storage-settings.json 均未移动或修改，请检查修复或前往“设置 > 存储”重新选择目录。`,
    ];
    return getActiveStorageLocations();
  }

  const nextActive: StorageLocations = { ...locations };
  const entries: Array<{ key: keyof StorageLocations; labelEn: string; labelZh: string }> = [
    { key: 'dataDir', labelEn: 'data', labelZh: '数据' },
    { key: 'configDir', labelEn: 'config', labelZh: '配置' },
    { key: 'logsDir', labelEn: 'logs', labelZh: '日志' },
  ];

  for (const { key, labelEn, labelZh } of entries) {
    const dir = nextActive[key];
    if (dir === undefined) continue;
    try {
      ensureDir(dir);
      if (key === 'dataDir') {
        options.applyDataDir?.(dir);
      }
    } catch (err) {
      delete nextActive[key];
      const reason = err instanceof Error ? err.message : String(err);
      const warning = `Saved ${labelEn} folder ${dir} is unavailable (${reason}). This session uses the default ${labelEn} folder. Files at the saved location and storage-settings.json have not been moved or changed. Reconnect the drive or choose a writable folder in Settings > Storage before restarting.\n保存的${labelZh}目录 ${dir} 当前不可用（${reason}），本次启动将使用默认${labelZh}目录。原位置的文件和 storage-settings.json 均未移动或修改。请重新连接磁盘或在重启前前往“设置 > 存储”选择可写目录。`;
      if (!recoveryWarnings.includes(warning)) recoveryWarnings.push(warning);
    }
  }

  activeLocations = nextActive;
  return getActiveStorageLocations();
}

export function getActiveStorageLocations(): StorageLocations {
  return { ...activeLocations };
}

export function getDefaultUserDataDir(): string {
  return requireBootstrapDir();
}

export function storageSettingsPath(defaultUserDataDir = requireBootstrapDir()): string {
  return join(defaultUserDataDir, STORAGE_SETTINGS_FILE);
}

export function buildAppPathsForLocations(
  locations: StorageLocations,
  defaults: StoragePathDefaults,
): AppPaths {
  const dirs = resolveStorageDirs(locations, defaults);
  return buildAppPaths(
    join(dirs.configDir, 'config.toml'),
    join(dirs.logsDir, 'main.log'),
    dirs.dataDir,
  );
}

export function resolveStorageDirs(
  locations: StorageLocations,
  defaults: StoragePathDefaults,
): Required<StorageLocations> {
  return {
    configDir: locations.configDir ?? defaults.configDir,
    logsDir: locations.logsDir ?? defaults.logsDir,
    dataDir: locations.dataDir ?? defaults.dataDir,
  };
}

export async function readPersistedStorageLocations(
  defaultUserDataDir = requireBootstrapDir(),
): Promise<StorageLocations> {
  const file = storageSettingsPath(defaultUserDataDir);
  try {
    const raw = await readFile(file, 'utf8');
    return parseStorageSettingsFile(raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new CodesignError(
      `Failed to read storage settings at ${file}: ${
        err instanceof Error ? err.message : String(err)
      }`,
      ERROR_CODES.STORAGE_SETTINGS_READ_FAILED,
    );
  }
}

export async function writeStorageLocations(
  patch: StorageLocationPatch,
  defaultUserDataDir = requireBootstrapDir(),
): Promise<StorageLocations> {
  const current = await readPersistedStorageLocations(defaultUserDataDir);
  const next = applyStorageLocationPatch(current, patch);
  const payload: StorageSettingsFile = { schemaVersion: 1, ...next };
  const file = storageSettingsPath(defaultUserDataDir);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return next;
}

export function patchForStorageKind(kind: StorageKind, dir: string): StorageLocationPatch {
  switch (kind) {
    case 'config':
      return { configDir: dir };
    case 'logs':
      return { logsDir: dir };
    case 'data':
      return { dataDir: dir };
  }
}

function requireBootstrapDir(): string {
  if (bootstrapUserDataDir === null) {
    throw new CodesignError(
      'Storage settings were read before boot initialization',
      ERROR_CODES.BOOT_ORDER,
    );
  }
  return bootstrapUserDataDir;
}

function readStorageLocationsSync(defaultUserDataDir: string): StorageLocations {
  const file = storageSettingsPath(defaultUserDataDir);
  if (!existsSync(file)) return {};
  try {
    return parseStorageSettingsFile(readFileSync(file, 'utf8'));
  } catch (err) {
    if (err instanceof CodesignError) throw err;
    throw new CodesignError(
      `Failed to read storage settings at ${file}: ${
        err instanceof Error ? err.message : String(err)
      }`,
      ERROR_CODES.STORAGE_SETTINGS_READ_FAILED,
      { cause: err },
    );
  }
}

function parseStorageSettingsFile(raw: string): StorageLocations {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new CodesignError(
      `storage-settings.json is not valid JSON: ${
        err instanceof Error ? err.message : String(err)
      }`,
      ERROR_CODES.STORAGE_SETTINGS_PARSE_FAILED,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CodesignError(
      'storage-settings.json must contain an object',
      ERROR_CODES.STORAGE_SETTINGS_INVALID,
    );
  }
  return sanitizeStorageLocations(parsed as Record<string, unknown>);
}

function sanitizeStorageLocations(raw: Record<string, unknown>): StorageLocations {
  const out: StorageLocations = {};
  const configDir = normalizeOptionalDir(raw['configDir']);
  const logsDir = normalizeOptionalDir(raw['logsDir']);
  const dataDir = normalizeOptionalDir(raw['dataDir']);
  if (configDir !== undefined) out.configDir = configDir;
  if (logsDir !== undefined) out.logsDir = logsDir;
  if (dataDir !== undefined) out.dataDir = dataDir;
  return out;
}

function applyStorageLocationPatch(
  current: StorageLocations,
  patch: StorageLocationPatch,
): StorageLocations {
  const next: StorageLocations = { ...current };
  if ('configDir' in patch) applyDir(next, 'configDir', patch.configDir);
  if ('logsDir' in patch) applyDir(next, 'logsDir', patch.logsDir);
  if ('dataDir' in patch) applyDir(next, 'dataDir', patch.dataDir);
  return next;
}

function applyDir(
  target: StorageLocations,
  key: keyof StorageLocations,
  value: string | null | undefined,
): void {
  if (value === null || value === undefined || value.trim().length === 0) {
    delete target[key];
    return;
  }
  target[key] = normalizeDir(value);
}

function normalizeOptionalDir(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  const normalized = normalizeDir(value, true);
  if (isWindowsDriveRoot(normalized)) {
    const warning = `Saved storage location ${value} is a Windows drive root. This session uses the default folder. Files at the saved location and storage-settings.json have not been moved or changed. Choose a writable folder in Settings > Storage before restarting.\n保存的存储位置 ${value} 是 Windows 盘符根目录，本次启动将使用默认目录。原位置的文件和 storage-settings.json 均未移动或修改。请在重启前前往“设置 > 存储”选择可写文件夹。`;
    if (!recoveryWarnings.includes(warning)) recoveryWarnings.push(warning);
    return undefined;
  }
  return normalized;
}

/** True for Windows volume roots like `D:\\` / `D:` that non-admin processes cannot mkdir. */
export function isWindowsDriveRoot(value: string, platform = process.platform): boolean {
  return platform === 'win32' && /^[A-Za-z]:[\\/]*$/.test(value.trim());
}

/**
 * Windows treats a bare drive letter (`D:`) as "cwd on that drive", not the volume
 * root. Force `D:\\` so later joins create `D:\\foo` instead of the relative `D:foo`.
 */
export function coerceWindowsDriveBase(value: string, platform = process.platform): string {
  const trimmed = value.trim();
  if (platform === 'win32' && /^[A-Za-z]:$/.test(trimmed)) {
    return `${trimmed}\\`;
  }
  return trimmed;
}

function normalizeDir(value: string, allowRoot = false): string {
  const trimmed = coerceWindowsDriveBase(value);
  if (!isAbsolute(trimmed)) {
    throw new CodesignError(
      `Storage directory must be an absolute path: ${value}`,
      ERROR_CODES.STORAGE_SETTINGS_INVALID,
    );
  }
  const normalized = resolve(trimmed);
  if (!allowRoot && isWindowsDriveRoot(normalized)) {
    throw new CodesignError(
      `Storage directory cannot be a Windows drive root (${trimmed}). Choose a writable folder such as D:\\codesign\\.config.`,
      ERROR_CODES.STORAGE_SETTINGS_INVALID,
    );
  }
  return normalized;
}
