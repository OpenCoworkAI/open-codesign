/**
 * User preferences IPC handlers (main process).
 *
 * Persists non-provider, non-locale preferences to
 * `~/.config/open-codesign/preferences.json`.  Kept separate from config.toml
 * so it can be read quickly at boot before the TOML loader finishes.
 *
 * Schema: { schemaVersion: 1, updateChannel: 'stable'|'beta', generationTimeoutSec: number }
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { ipcMain, session } from 'electron';
import { configDir } from './config';
import { getLogger } from './logger';
import { parseHttpProxyUrl, setGlobalProxyUrl } from './network-dispatcher';

const logger = getLogger('preferences-ipc');

const SCHEMA_VERSION = 10;
// v1 → v2: raise the abandoned 120s timeout default (which aborted real
// agentic runs mid-loop) to 600s. Values that happen to equal the old
// default are treated as unmigrated defaults, not user intent.
const V1_DEFAULT_TIMEOUT_SEC = 120;
// v2 -> v3: 600s still clips slower long-form multi-turn runs, so the default
// moves to 1200s.
const V2_DEFAULT_TIMEOUT_SEC = 600;
// v9 -> v10: system notifications. Installs upgraded from an earlier schema
// keep them off until the user turns them on in Settings -> Advanced; new
// installs start with them on.
const SYSTEM_NOTIFICATIONS_SCHEMA_VERSION = 10;

function prefsFile(): string {
  return join(configDir(), 'preferences.json');
}

export type UpdateChannel = 'stable' | 'beta';

export interface Preferences {
  updateChannel: UpdateChannel;
  generationTimeoutSec: number;
  checkForUpdatesOnStartup: boolean;
  dismissedUpdateVersion: string;
  /** Epoch ms of the last time the user opened the Diagnostics panel.
   *  Persisted so the unread-error badge doesn't flash every historical
   *  error after a restart. */
  diagnosticsLastReadTs: number;
  memoryEnabled: boolean;
  workspaceMemoryAutoUpdate: boolean;
  userMemoryAutoUpdate: boolean;
  /** HTTP/HTTPS proxy URL applied to Chromium and Node outbound traffic.
   *  Empty string disables the proxy. */
  proxyUrl: string;
  /** Notify through the OS when a design run ends or asks a question while the window is in the background. */
  systemNotifications: boolean;
}

interface PreferencesFile extends Preferences {
  schemaVersion: number;
}

const DEFAULTS: Preferences = {
  updateChannel: 'stable',
  // Agentic runs do multiple LLM turns + tool executions + file writes, so
  // 120s was too tight and 600s still clips slower long-form runs. Default to
  // 1200s (20 min); users on fast endpoints can lower this
  // in Settings → Advanced.
  generationTimeoutSec: 1200,
  checkForUpdatesOnStartup: false,
  dismissedUpdateVersion: '',
  diagnosticsLastReadTs: 0,
  memoryEnabled: true,
  workspaceMemoryAutoUpdate: true,
  userMemoryAutoUpdate: false,
  proxyUrl: '',
  systemNotifications: true,
};

const PREFERENCE_UPDATE_FIELDS = [
  'updateChannel',
  'generationTimeoutSec',
  'checkForUpdatesOnStartup',
  'dismissedUpdateVersion',
  'diagnosticsLastReadTs',
  'memoryEnabled',
  'workspaceMemoryAutoUpdate',
  'userMemoryAutoUpdate',
  'proxyUrl',
  'systemNotifications',
] as const;

function assertKnownPreferenceFields(r: Record<string, unknown>): void {
  for (const key of Object.keys(r)) {
    if (!(PREFERENCE_UPDATE_FIELDS as readonly string[]).includes(key)) {
      throw new CodesignError(
        `preferences:v1:update contains unsupported field "${key}"`,
        ERROR_CODES.IPC_BAD_INPUT,
      );
    }
  }
}

function failInvalidPersistedPreference(message: string): never {
  throw new CodesignError(
    `preferences.json is invalid: ${message}`,
    ERROR_CODES.PREFERENCES_READ_FAIL,
  );
}

function readPersistedSchema(r: Record<string, unknown>): number {
  const value = r['schemaVersion'];
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    failInvalidPersistedPreference('schemaVersion must be a positive integer');
  }
  if (value > SCHEMA_VERSION) {
    failInvalidPersistedPreference(
      `schemaVersion ${value} is newer than supported ${SCHEMA_VERSION}`,
    );
  }
  return value;
}

function readPersistedTimeout(r: Record<string, unknown>): number {
  const value = r['generationTimeoutSec'];
  if (value === undefined) return DEFAULTS.generationTimeoutSec;
  // 0 disables the generation timeout (overnight local models).
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    failInvalidPersistedPreference('generationTimeoutSec must be a non-negative number');
  }
  return value;
}

function readPersistedUpdateChannel(r: Record<string, unknown>): UpdateChannel {
  const value = r['updateChannel'];
  if (value === undefined) return DEFAULTS.updateChannel;
  if (value !== 'stable' && value !== 'beta') {
    failInvalidPersistedPreference('updateChannel must be "stable" or "beta"');
  }
  return value;
}

function readPersistedBoolean(
  r: Record<string, unknown>,
  key:
    | 'checkForUpdatesOnStartup'
    | 'memoryEnabled'
    | 'workspaceMemoryAutoUpdate'
    | 'userMemoryAutoUpdate'
    | 'systemNotifications',
  defaultValue: boolean,
): boolean {
  const value = r[key];
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') {
    failInvalidPersistedPreference(`${key} must be a boolean`);
  }
  return value;
}

function readPersistedString(
  r: Record<string, unknown>,
  key: 'dismissedUpdateVersion' | 'proxyUrl',
  defaultValue: string,
): string {
  const value = r[key];
  if (value === undefined) return defaultValue;
  if (typeof value !== 'string') {
    failInvalidPersistedPreference(`${key} must be a string`);
  }
  return value;
}

function readPersistedNonNegativeNumber(
  r: Record<string, unknown>,
  key: 'diagnosticsLastReadTs',
  defaultValue: number,
): number {
  const value = r[key];
  if (value === undefined) return defaultValue;
  if (typeof value !== 'number' || value < 0) {
    failInvalidPersistedPreference(`${key} must be a non-negative number`);
  }
  return value;
}

/** Deterministic parse of the on-disk preferences file. No clock reads: the
 *  diagnosticsLastReadTs seed for migrating installs is applied by the caller
 *  in `readPersisted` so a missing field doesn't slide forward on every get. */
function parsePersistedFile(rawJson: unknown): Preferences {
  if (typeof rawJson !== 'object' || rawJson === null || Array.isArray(rawJson)) {
    failInvalidPersistedPreference('preferences.json must contain an object');
  }
  const parsed = rawJson as Record<string, unknown>;
  const persistedSchema = readPersistedSchema(parsed);
  // Persisted preferences live on the user's machine and may contain keys
  // from short-lived experimental builds. Once the schema version is known to
  // be supported, ignore unknown keys so a stale local setting cannot brick
  // startup after a clean rebuild. IPC update payloads remain strict.
  const rawTimeout = readPersistedTimeout(parsed);
  const migratedTimeout =
    persistedSchema < 2 && rawTimeout === V1_DEFAULT_TIMEOUT_SEC
      ? DEFAULTS.generationTimeoutSec
      : persistedSchema < 3 && rawTimeout === V2_DEFAULT_TIMEOUT_SEC
        ? DEFAULTS.generationTimeoutSec
        : rawTimeout;
  return {
    updateChannel: readPersistedUpdateChannel(parsed),
    generationTimeoutSec: migratedTimeout,
    checkForUpdatesOnStartup: readPersistedBoolean(
      parsed,
      'checkForUpdatesOnStartup',
      DEFAULTS.checkForUpdatesOnStartup,
    ),
    dismissedUpdateVersion: readPersistedString(
      parsed,
      'dismissedUpdateVersion',
      DEFAULTS.dismissedUpdateVersion,
    ),
    diagnosticsLastReadTs: readPersistedNonNegativeNumber(
      parsed,
      'diagnosticsLastReadTs',
      DEFAULTS.diagnosticsLastReadTs,
    ),
    memoryEnabled: readPersistedBoolean(parsed, 'memoryEnabled', DEFAULTS.memoryEnabled),
    workspaceMemoryAutoUpdate: readPersistedBoolean(
      parsed,
      'workspaceMemoryAutoUpdate',
      DEFAULTS.workspaceMemoryAutoUpdate,
    ),
    userMemoryAutoUpdate: readPersistedBoolean(
      parsed,
      'userMemoryAutoUpdate',
      DEFAULTS.userMemoryAutoUpdate,
    ),
    proxyUrl: readPersistedString(parsed, 'proxyUrl', DEFAULTS.proxyUrl),
    systemNotifications: readPersistedBoolean(
      parsed,
      'systemNotifications',
      persistedSchema < SYSTEM_NOTIFICATIONS_SCHEMA_VERSION ? false : DEFAULTS.systemNotifications,
    ),
  };
}

type RawPrefsRead = { kind: 'missing' } | { kind: 'parsed'; rawJson: unknown };

async function readPrefsFile(file: string): Promise<RawPrefsRead> {
  try {
    const text = await readFile(file, 'utf8');
    return { kind: 'parsed', rawJson: JSON.parse(text) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    throw new CodesignError(
      `Failed to read preferences at ${file}: ${err instanceof Error ? err.message : String(err)}`,
      ERROR_CODES.PREFERENCES_READ_FAIL,
    );
  }
}

/** Users upgrading from schema < 5 have no record of when they last read
 *  Diagnostics. Without a persisted seed, every call to readPersisted would
 *  mint a fresh Date.now(), sliding the "last read" baseline forward and
 *  masking newer errors before the user ever opens the panel. Seed once and
 *  write back synchronously so subsequent reads return the same ts.
 *  Returns the seeded preferences when a seed was applied, else null. */
async function maybeSeedDiagnosticsTs(
  rawJson: unknown,
  parsed: Preferences,
): Promise<Preferences | null> {
  if (typeof rawJson !== 'object' || rawJson === null) return null;
  const r = rawJson as Record<string, unknown>;
  const persistedSchema = typeof r['schemaVersion'] === 'number' ? r['schemaVersion'] : 1;
  const wasMissingField = r['diagnosticsLastReadTs'] === undefined;
  if (persistedSchema >= SCHEMA_VERSION || !wasMissingField) return null;
  const seeded: Preferences = { ...parsed, diagnosticsLastReadTs: Date.now() };
  try {
    await writePersisted(seeded);
  } catch (err) {
    logger.warn('preferences.migration.persistSeed.fail', {
      message: err instanceof Error ? err.message : String(err),
    });
  }
  return seeded;
}

export async function readPersisted(): Promise<Preferences> {
  const file = prefsFile();
  const read = await readPrefsFile(file);
  // Fresh installs skip the seed branch and stay at 0, which is fine because
  // their diagnostics DB is empty anyway.
  if (read.kind === 'missing') return { ...DEFAULTS };
  const { rawJson } = read;
  const parsed = parsePersistedFile(rawJson);
  const seeded = await maybeSeedDiagnosticsTs(rawJson, parsed);
  return seeded ?? parsed;
}

async function writePersisted(prefs: Preferences): Promise<void> {
  const file = prefsFile();
  await mkdir(dirname(file), { recursive: true });
  const payload: PreferencesFile = { schemaVersion: SCHEMA_VERSION, ...prefs };
  await writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function readUpdateChannel(r: Record<string, unknown>): UpdateChannel | undefined {
  const value = r['updateChannel'];
  if (value === undefined) return undefined;
  if (value !== 'stable' && value !== 'beta') {
    throw new CodesignError('updateChannel must be "stable" or "beta"', ERROR_CODES.IPC_BAD_INPUT);
  }
  return value;
}

function readTimeoutSec(r: Record<string, unknown>): number | undefined {
  const value = r['generationTimeoutSec'];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new CodesignError(
      'generationTimeoutSec must be a non-negative number',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  return value;
}

function readCheckForUpdates(r: Record<string, unknown>): boolean | undefined {
  const value = r['checkForUpdatesOnStartup'];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new CodesignError(
      'checkForUpdatesOnStartup must be a boolean',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  return value;
}

function readMemoryAutoUpdate(
  r: Record<string, unknown>,
  key: 'memoryEnabled' | 'workspaceMemoryAutoUpdate' | 'userMemoryAutoUpdate',
): boolean | undefined {
  const value = r[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new CodesignError(`${key} must be a boolean`, ERROR_CODES.IPC_BAD_INPUT);
  }
  return value;
}

function readSystemNotifications(r: Record<string, unknown>): boolean | undefined {
  const value = r['systemNotifications'];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new CodesignError('systemNotifications must be a boolean', ERROR_CODES.IPC_BAD_INPUT);
  }
  return value;
}

function readDismissedVersion(r: Record<string, unknown>): string | undefined {
  const value = r['dismissedUpdateVersion'];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new CodesignError('dismissedUpdateVersion must be a string', ERROR_CODES.IPC_BAD_INPUT);
  }
  return value;
}

function readProxyUrl(r: Record<string, unknown>): string | undefined {
  const value = r['proxyUrl'];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new CodesignError('proxyUrl must be a string', ERROR_CODES.IPC_BAD_INPUT);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return '';
  const normalized = parseHttpProxyUrl(trimmed);
  if (normalized === null) {
    throw new CodesignError(
      'proxyUrl must be a valid http:// or https:// URL without a path, query, or hash',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  return normalized;
}

function readDiagnosticsTs(r: Record<string, unknown>): number | undefined {
  const value = r['diagnosticsLastReadTs'];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || value < 0) {
    throw new CodesignError(
      'diagnosticsLastReadTs must be a non-negative number',
      ERROR_CODES.IPC_BAD_INPUT,
    );
  }
  return value;
}

function parsePreferences(raw: unknown): Partial<Preferences> {
  if (typeof raw !== 'object' || raw === null) {
    throw new CodesignError('preferences:v1:update expects an object', ERROR_CODES.IPC_BAD_INPUT);
  }
  const r = raw as Record<string, unknown>;
  assertKnownPreferenceFields(r);
  const out: Partial<Preferences> = {};
  const updateChannel = readUpdateChannel(r);
  if (updateChannel !== undefined) out.updateChannel = updateChannel;
  const generationTimeoutSec = readTimeoutSec(r);
  if (generationTimeoutSec !== undefined) out.generationTimeoutSec = generationTimeoutSec;
  const checkForUpdatesOnStartup = readCheckForUpdates(r);
  if (checkForUpdatesOnStartup !== undefined)
    out.checkForUpdatesOnStartup = checkForUpdatesOnStartup;
  const dismissedUpdateVersion = readDismissedVersion(r);
  if (dismissedUpdateVersion !== undefined) out.dismissedUpdateVersion = dismissedUpdateVersion;
  const diagnosticsLastReadTs = readDiagnosticsTs(r);
  if (diagnosticsLastReadTs !== undefined) out.diagnosticsLastReadTs = diagnosticsLastReadTs;
  const memoryEnabled = readMemoryAutoUpdate(r, 'memoryEnabled');
  if (memoryEnabled !== undefined) out.memoryEnabled = memoryEnabled;
  const workspaceMemoryAutoUpdate = readMemoryAutoUpdate(r, 'workspaceMemoryAutoUpdate');
  if (workspaceMemoryAutoUpdate !== undefined)
    out.workspaceMemoryAutoUpdate = workspaceMemoryAutoUpdate;
  const userMemoryAutoUpdate = readMemoryAutoUpdate(r, 'userMemoryAutoUpdate');
  if (userMemoryAutoUpdate !== undefined) out.userMemoryAutoUpdate = userMemoryAutoUpdate;
  const proxyUrl = readProxyUrl(r);
  if (proxyUrl !== undefined) out.proxyUrl = proxyUrl;
  const systemNotifications = readSystemNotifications(r);
  if (systemNotifications !== undefined) out.systemNotifications = systemNotifications;
  return out;
}

let proxyApplyEpoch = 0;
let proxyApplyChain: Promise<void> = Promise.resolve();

/**
 * Apply the configured proxy to Chromium's network stack, Node's
 * `HTTP(S)_PROXY` env vars, and undici's global dispatcher so renderer
 * fetches, Node `http` clients, and main-process `globalThis.fetch` calls all
 * honor it. Main-process undici requests additionally bypass local loopback
 * hosts (`localhost`, `127.0.0.1`, `::1`) and `NO_PROXY`/`no_proxy`. Empty
 * `proxyUrl` clears any previously set proxy.
 *
 * Calls are serialized with an epoch guard so rapid overlapping updates cannot
 * apply stale proxy rules out of order.
 */
export async function applyProxyConfig(proxyUrl: string): Promise<void> {
  const epoch = ++proxyApplyEpoch;
  const run = async (): Promise<void> => {
    if (epoch !== proxyApplyEpoch) return;
    const cleanUrl = proxyUrl.trim();
    const validHttpProxy = parseHttpProxyUrl(cleanUrl);
    if (cleanUrl.length > 0 && validHttpProxy === null) {
      logger.warn('preferences.proxy.apply.unsupportedScheme', {
        message:
          'Only http:// and https:// proxy URLs are supported for main-process fetch; resetting undici dispatcher to direct.',
      });
    }

    if (validHttpProxy !== null) {
      process.env['HTTP_PROXY'] = validHttpProxy;
      process.env['HTTPS_PROXY'] = validHttpProxy;
      process.env['http_proxy'] = validHttpProxy;
      process.env['https_proxy'] = validHttpProxy;
      setGlobalProxyUrl(validHttpProxy);
    } else {
      if (cleanUrl.length > 0) {
        process.env['HTTP_PROXY'] = cleanUrl;
        process.env['HTTPS_PROXY'] = cleanUrl;
        process.env['http_proxy'] = cleanUrl;
        process.env['https_proxy'] = cleanUrl;
      } else {
        delete process.env['HTTP_PROXY'];
        delete process.env['HTTPS_PROXY'];
        delete process.env['http_proxy'];
        delete process.env['https_proxy'];
      }
      // Always clear any previously installed undici proxy dispatcher so
      // switching from HTTP proxy to empty/unsupported never leaves a stale proxy active.
      setGlobalProxyUrl(null);
    }

    if (session?.defaultSession) {
      await session.defaultSession.setProxy({ proxyRules: validHttpProxy ?? cleanUrl });
    } else {
      logger.warn('preferences.proxy.apply.noSession', {
        message:
          'session.defaultSession is unavailable; Chromium-side proxy not applied. Will retry at app.whenReady().',
      });
    }
  };
  const next = proxyApplyChain.then(run, run);
  proxyApplyChain = next;
  return next;
}

export function registerPreferencesIpc(): void {
  ipcMain.handle('preferences:v1:get', async (): Promise<Preferences> => {
    return readPersisted();
  });

  ipcMain.handle('preferences:v1:update', async (_e, raw: unknown): Promise<Preferences> => {
    const patch = parsePreferences(raw);
    const current = await readPersisted();
    const next: Preferences = { ...current, ...patch };
    await writePersisted(next);
    if (patch.proxyUrl !== undefined) {
      try {
        await applyProxyConfig(next.proxyUrl);
      } catch (err) {
        logger.warn('preferences.proxy.apply.fail', {
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return next;
  });
}
