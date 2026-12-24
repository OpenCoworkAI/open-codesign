import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  CodesignError,
  type Config,
  ERROR_CODES,
  type ImageGenerationSettings,
} from '@open-codesign/shared';
import { configDir, defaultConfigDir, writeConfig } from '../config';
import { app, dialog, shell } from '../electron-runtime';
import { defaultLogsDir, logsDir } from '../logger';
import {
  type AppPaths,
  buildAppPathsForLocations,
  getDefaultUserDataDir,
  patchForStorageKind,
  readPersistedStorageLocations,
  type StorageKind,
  writeStorageLocations,
} from '../storage-settings';
import { buildPatchedConfig, getCachedConfig, setCachedConfig } from './config-cache';

function isSameOrInsideDir(candidate: string, root: string): boolean {
  const normCandidate = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
  const rel = relative(normRoot, normCandidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function resolveApprovedFolders(): Promise<string[]> {
  const roots = new Set<string>();
  const addRoot = (dir: string | undefined): void => {
    if (typeof dir === 'string' && dir.trim().length > 0) {
      roots.add(resolve(dir));
    }
  };
  try {
    addRoot(configDir());
  } catch {
    /* default fallback below */
  }
  try {
    addRoot(logsDir());
  } catch {
    /* default fallback below */
  }
  try {
    addRoot(app.getPath('userData'));
  } catch {
    /* app may be mocked in unit tests */
  }
  try {
    const persisted = await runGetPaths();
    addRoot(persisted.configFolder);
    addRoot(persisted.logsFolder);
    addRoot(persisted.data);
  } catch {
    addRoot(defaultConfigDir());
    addRoot(defaultLogsDir());
  }
  return [...roots];
}

function stripImageGenerationKey(settings: ImageGenerationSettings): ImageGenerationSettings {
  const { apiKey: _cleared, ...rest } = settings;
  return rest;
}

export function defaultDataDir(): string {
  return getDefaultUserDataDir();
}

export function getStoragePathDefaults() {
  return {
    configDir: defaultConfigDir(),
    logsDir: defaultLogsDir(),
    dataDir: defaultDataDir(),
  };
}

export function parseStorageKind(raw: unknown): StorageKind {
  if (raw === 'config' || raw === 'logs' || raw === 'data') return raw;
  throw new CodesignError(
    'storage kind must be "config", "logs", or "data"',
    ERROR_CODES.IPC_BAD_INPUT,
  );
}

export async function runGetPaths(): Promise<AppPaths> {
  const persisted = await readPersistedStorageLocations();
  return buildAppPathsForLocations(persisted, getStoragePathDefaults());
}

export async function runChooseStorageFolder(raw: unknown): Promise<AppPaths> {
  const kind = parseStorageKind(raw);
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return runGetPaths();
  }
  const selected = result.filePaths[0];
  if (selected === undefined || selected.trim().length === 0) {
    return runGetPaths();
  }
  await writeStorageLocations(patchForStorageKind(kind, selected));
  return runGetPaths();
}

export async function runOpenFolder(raw: unknown): Promise<void> {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new CodesignError(
      'open-folder expects a non-empty path string',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  const trimmed = raw.trim();
  if (!isAbsolute(trimmed)) {
    throw new CodesignError(
      'open-folder expects an absolute directory path',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  const resolvedTarget = resolve(trimmed);
  const allowedRoots = await resolveApprovedFolders();
  if (!allowedRoots.some((root) => isSameOrInsideDir(resolvedTarget, root))) {
    throw new CodesignError('open-folder path outside allowlist', ERROR_CODES.IPC_BAD_INPUT);
  }

  let realTarget: string;
  try {
    realTarget = await realpath(resolvedTarget);
  } catch (err) {
    throw new CodesignError(
      `Could not open ${resolvedTarget}: ${err instanceof Error ? err.message : String(err)}`,
      ERROR_CODES.OPEN_PATH_FAILED,
      { cause: err },
    );
  }

  const realAllowedRoots = await Promise.all(
    allowedRoots.map(async (root) => {
      try {
        return await realpath(root);
      } catch {
        return root;
      }
    }),
  );
  if (!realAllowedRoots.some((root) => isSameOrInsideDir(realTarget, root))) {
    throw new CodesignError('open-folder path outside allowlist', ERROR_CODES.IPC_BAD_INPUT);
  }

  const info = await stat(realTarget);
  if (!info.isDirectory()) {
    throw new CodesignError('open-folder only opens directories', ERROR_CODES.IPC_BAD_INPUT);
  }

  const error = await shell.openPath(realTarget);
  if (error) {
    throw new CodesignError(`Could not open ${realTarget}: ${error}`, ERROR_CODES.OPEN_PATH_FAILED);
  }
}

export async function runResetOnboarding(): Promise<void> {
  const cfg = getCachedConfig();
  if (cfg === null) return;
  // Clear active provider too: keyless providers have no secret to remove, so
  // clearing only `secrets` would leave onboarding marked complete. Also strip
  // any custom image-generation secret while preserving non-secret settings.
  const next: Config = buildPatchedConfig(cfg, {
    activeProvider: '',
    activeModel: '',
    secrets: {},
    providers: cfg.providers,
    ...(cfg.imageGeneration !== undefined
      ? { imageGeneration: stripImageGenerationKey(cfg.imageGeneration) }
      : {}),
  });
  await writeConfig(next);
  setCachedConfig(next);
}
