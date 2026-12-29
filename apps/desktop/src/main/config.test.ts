import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configPath, readConfig, writeConfig } from './config';

const mocks = vi.hoisted(() => ({
  configDir: '',
}));

vi.mock('./storage-settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./storage-settings')>()),
  getActiveStorageLocations: () => ({ configDir: mocks.configDir }),
}));

beforeEach(async () => {
  mocks.configDir = await mkdtemp(join(tmpdir(), 'codesign-config-test-'));
});

afterEach(async () => {
  await rm(mocks.configDir, { recursive: true, force: true });
});

describe('config.toml legacy [designSystem] compatibility', () => {
  it('loads a v3 config.toml containing [designSystem] cleanly and omits it on write-back', async () => {
    const toml = [
      'version = 3',
      'activeProvider = "anthropic"',
      'activeModel = "claude-sonnet-4-6"',
      '',
      '[secrets.anthropic]',
      'ciphertext = "plain:sk-test"',
      '',
      '[providers.anthropic]',
      'id = "anthropic"',
      'name = "Anthropic Claude"',
      'builtin = true',
      'wire = "anthropic"',
      'baseUrl = "https://api.anthropic.com"',
      'defaultModel = "claude-sonnet-4-6"',
      '',
      '[designSystem]',
      'schemaVersion = 1',
      'rootPath = "/Users/alice/legacy-ds"',
      'summary = "Legacy tokens"',
      'extractedAt = "2026-04-01T00:00:00.000Z"',
      'colors = ["#111111"]',
    ].join('\n');
    await writeFile(configPath(), toml, 'utf8');

    const cfg = await readConfig();
    expect(cfg).not.toBeNull();
    expect(cfg?.activeProvider).toBe('anthropic');
    expect(cfg !== null && 'designSystem' in cfg).toBe(false);

    if (cfg === null) throw new Error('Expected config to load');
    await writeConfig(cfg);
    const written = await readFile(configPath(), 'utf8');
    expect(written).not.toContain('[designSystem]');
    expect(written).not.toContain('designSystem');
  });

  it('loads a v2 config.toml containing [designSystem] cleanly and omits it on write-back', async () => {
    const toml = [
      'version = 2',
      'provider = "openai"',
      'modelPrimary = "gpt-4o"',
      '',
      '[secrets.openai]',
      'ciphertext = "plain:sk-test"',
      '',
      '[designSystem]',
      'rootPath = "/Users/alice/v2-ds"',
      'summary = "Legacy v2 tokens"',
      'extractedAt = "2026-03-01T00:00:00.000Z"',
    ].join('\n');
    await writeFile(configPath(), toml, 'utf8');

    const cfg = await readConfig();
    expect(cfg).not.toBeNull();
    expect(cfg?.version).toBe(3);
    expect(cfg?.activeProvider).toBe('openai');
    expect(cfg !== null && 'designSystem' in cfg).toBe(false);

    if (cfg === null) throw new Error('Expected config to load');
    await writeConfig(cfg);
    const written = await readFile(configPath(), 'utf8');
    expect(written).not.toContain('[designSystem]');
    expect(written).not.toContain('designSystem');
  });

  it('still rejects unknown v3 keys alongside [designSystem]', async () => {
    const toml = [
      'version = 3',
      'activeProvider = ""',
      'activeModel = ""',
      'junk = 1',
      '',
      '[designSystem]',
      'rootPath = "/Users/alice/legacy-ds"',
      'summary = "Legacy tokens"',
      'extractedAt = "2026-04-01T00:00:00.000Z"',
    ].join('\n');
    await writeFile(configPath(), toml, 'utf8');

    await expect(readConfig()).rejects.toMatchObject({
      code: ERROR_CODES.CONFIG_SCHEMA_INVALID,
    } satisfies Partial<CodesignError>);
  });
});
