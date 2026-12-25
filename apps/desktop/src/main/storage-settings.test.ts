import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_CODES } from '@open-codesign/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAppPaths,
  buildAppPathsForLocations,
  coerceWindowsDriveBase,
  getActiveStorageLocations,
  getStorageRecoveryWarnings,
  initStorageSettings,
  initStorageSettingsForBoot,
  isWindowsDriveRoot,
  patchForStorageKind,
  readPersistedStorageLocations,
  storageSettingsPath,
  writeStorageLocations,
} from './storage-settings';

const tempDirs: string[] = [];

async function tempRoot(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'open-codesign-storage-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('buildAppPaths', () => {
  it('returns file paths and their containing folders for config and logs', () => {
    const paths = buildAppPaths(
      '/tmp/open-codesign/config.toml',
      '/tmp/open-codesign/logs/main.log',
      '/tmp/open-codesign',
    );

    expect(paths).toEqual({
      config: '/tmp/open-codesign/config.toml',
      configFolder: '/tmp/open-codesign',
      logs: '/tmp/open-codesign/logs/main.log',
      logsFolder: '/tmp/open-codesign/logs',
      data: '/tmp/open-codesign',
    });
  });

  it('builds paths from persisted storage locations and defaults', () => {
    const configDir = join('custom', 'config');
    const dataDir = join('custom', 'data');
    const logsDir = join('default', 'logs');
    const paths = buildAppPathsForLocations(
      { configDir, dataDir },
      {
        configDir: join('default', 'config'),
        logsDir,
        dataDir: join('default', 'data'),
      },
    );

    expect(paths).toEqual({
      config: join(configDir, 'config.toml'),
      configFolder: configDir,
      logs: join(logsDir, 'main.log'),
      logsFolder: logsDir,
      data: dataDir,
    });
  });

  it('persists storage locations in the bootstrap userData directory', async () => {
    const root = await tempRoot();
    initStorageSettings(root);
    const dataDir = join(root, 'chosen-data');

    const next = await writeStorageLocations(patchForStorageKind('data', dataDir));

    expect(next).toEqual({ dataDir });
    await expect(readPersistedStorageLocations(root)).resolves.toEqual({ dataDir });
    await expect(readFile(storageSettingsPath(root), 'utf8')).resolves.toContain('"dataDir":');
  });

  it('fails fast when boot-time storage settings are malformed', async () => {
    const root = await tempRoot();
    await writeFile(storageSettingsPath(root), '{"dataDir":', 'utf8');

    expect(() => initStorageSettings(root)).toThrow(
      expect.objectContaining({ code: ERROR_CODES.STORAGE_SETTINGS_PARSE_FAILED }),
    );
  });

  it('recovers gracefully during boot when storage-settings.json is malformed without overwriting it', async () => {
    const root = await tempRoot();
    const corrupt = '{"dataDir":';
    await writeFile(storageSettingsPath(root), corrupt, 'utf8');

    const resolved = initStorageSettingsForBoot(root);
    expect(resolved).toEqual({});
    expect(getActiveStorageLocations()).toEqual({});
    expect(getStorageRecoveryWarnings()).toHaveLength(1);
    expect(getStorageRecoveryWarnings()[0]).toContain('storage-settings.json');
    expect(await readFile(storageSettingsPath(root), 'utf8')).toBe(corrupt);
  });

  it('recovers gracefully during boot when a custom dataDir is unreachable without changing storage-settings.json', async () => {
    const root = await tempRoot();
    const missingDataDir = join(root, 'offline-drive', 'data');
    const raw = JSON.stringify({ schemaVersion: 1, dataDir: missingDataDir });
    await writeFile(storageSettingsPath(root), raw, 'utf8');

    const applied: string[] = [];
    const resolved = initStorageSettingsForBoot(root, {
      ensureDir: () => {
        throw Object.assign(new Error('ENOENT: drive offline'), { code: 'ENOENT' });
      },
      applyDataDir: (dir) => applied.push(dir),
    });

    expect(resolved).toEqual({});
    expect(getActiveStorageLocations()).toEqual({});
    expect(applied).toEqual([]);
    expect(getStorageRecoveryWarnings()).toHaveLength(1);
    expect(getStorageRecoveryWarnings()[0]).toContain(missingDataDir);
    expect(await readFile(storageSettingsPath(root), 'utf8')).toBe(raw);
  });
});

describe('Windows storage path guards', () => {
  it('parses Windows root spellings on every host', () => {
    for (const root of ['D:', 'D:\\', 'd:/', 'D:\\\\']) {
      expect(isWindowsDriveRoot(root, 'win32')).toBe(true);
      expect(isWindowsDriveRoot(root, 'linux')).toBe(false);
    }
    expect(isWindowsDriveRoot('D:\\codesign', 'win32')).toBe(false);
    expect(coerceWindowsDriveBase('D:', 'win32')).toBe('D:\\');
  });

  it.runIf(process.platform === 'win32')(
    'recovers persisted roots without changing settings or files',
    async () => {
      const root = await tempRoot();
      const raw = JSON.stringify({
        schemaVersion: 1,
        configDir: 'D:\\',
        logsDir: 'D:',
        dataDir: 'D:\\folder\\..',
      });
      await writeFile(storageSettingsPath(root), raw);
      expect(initStorageSettings(root)).toEqual({});
      expect(getStorageRecoveryWarnings()).toHaveLength(3);
      expect(getStorageRecoveryWarnings().join(' ')).toContain('have not been moved or changed');
      expect(await readFile(storageSettingsPath(root), 'utf8')).toBe(raw);
      await expect(writeStorageLocations({ configDir: join(root, 'config') })).resolves.toEqual({
        configDir: join(root, 'config'),
      });
      expect(initStorageSettings(root)).toEqual({ configDir: join(root, 'config') });
      expect(getStorageRecoveryWarnings()).toEqual([]);
    },
  );
  it('detects drive roots and coerces bare drive letters', () => {
    if (process.platform !== 'win32') {
      // Helpers are no-ops / false on non-Windows; still exercise the API.
      expect(isWindowsDriveRoot('D:\\')).toBe(false);
      expect(coerceWindowsDriveBase('D:')).toBe('D:');
      return;
    }
    expect(isWindowsDriveRoot('D:\\')).toBe(true);
    expect(isWindowsDriveRoot('D:')).toBe(true);
    expect(isWindowsDriveRoot('D:\\codesign')).toBe(false);
    expect(coerceWindowsDriveBase('D:')).toBe('D:\\');
    expect(coerceWindowsDriveBase('D:\\codesign')).toBe('D:\\codesign');
  });

  it('rejects Windows drive roots when persisting storage locations', async () => {
    if (process.platform !== 'win32') return;
    const root = await tempRoot();
    initStorageSettings(root);
    await expect(
      writeStorageLocations(patchForStorageKind('config', 'D:\\')),
    ).rejects.toMatchObject({
      code: ERROR_CODES.STORAGE_SETTINGS_INVALID,
    });
    await expect(writeStorageLocations(patchForStorageKind('config', 'D:'))).rejects.toMatchObject({
      code: ERROR_CODES.STORAGE_SETTINGS_INVALID,
    });
  });
});
