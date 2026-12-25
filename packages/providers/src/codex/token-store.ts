import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { decodeJwtClaims, refreshTokens as defaultRefreshTokens, type TokenSet } from './oauth';

export interface StoredCodexAuth {
  schemaVersion: 1;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresAt: number;
  accountId: string | null;
  email: string | null;
  updatedAt: number;
}

export interface CodexTokenStoreOptions {
  filePath: string;
  refreshFn?: (refreshToken: string) => Promise<TokenSet>;
  now?: () => number;
}

const EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const NOT_LOGGED_IN_MSG = 'ChatGPT 订阅未登录或已登出，请重新登录。';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim();
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function extractEmail(jwt: string): string | null {
  const claims = decodeJwtClaims(jwt);
  if (claims === null) return null;
  const email = claims['email'];
  return typeof email === 'string' && email.length > 0 ? email : null;
}

function isStoredCodexAuth(value: unknown): value is StoredCodexAuth {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v['schemaVersion'] === 1 &&
    isNonEmptyString(v['accessToken']) &&
    isNonEmptyString(v['refreshToken']) &&
    isNonEmptyString(v['idToken']) &&
    isPositiveFiniteNumber(v['expiresAt']) &&
    (v['accountId'] === null || isNonEmptyString(v['accountId'])) &&
    (v['email'] === null || isNonEmptyString(v['email'])) &&
    isPositiveFiniteNumber(v['updatedAt'])
  );
}

function assertStoredCodexAuth(value: unknown, message: string): asserts value is StoredCodexAuth {
  if (isStoredCodexAuth(value)) return;
  throw new CodesignError(message, ERROR_CODES.CODEX_TOKEN_PARSE_FAILED);
}

function assertRefreshedTokenSet(value: unknown): asserts value is TokenSet {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CodesignError(
      'Codex token refresh returned an invalid token set',
      ERROR_CODES.CODEX_TOKEN_PARSE_FAILED,
    );
  }
  const v = value as Record<string, unknown>;
  if (
    !isNonEmptyString(v['accessToken']) ||
    !isNonEmptyString(v['idToken']) ||
    typeof v['refreshToken'] !== 'string' ||
    !isPositiveFiniteNumber(v['expiresAt']) ||
    !(v['accountId'] === null || isNonEmptyString(v['accountId']))
  ) {
    throw new CodesignError(
      'Codex token refresh returned an invalid token set',
      ERROR_CODES.CODEX_TOKEN_PARSE_FAILED,
    );
  }
}

export class CodexTokenStore {
  private readonly filePath: string;
  private readonly refreshFn: (refreshToken: string) => Promise<TokenSet>;
  private readonly now: () => number;
  private cache: StoredCodexAuth | null = null;
  private refreshPromise: Promise<string> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  /**
   * Monotonic session epoch bumped on every explicit `clear()` or `write()`.
   * Guards in-flight `read()` / `doRefresh()` operations so a sign-out or
   * subsequent re-login cannot be clobbered by a late refresh completion or
   * stale `invalid_grant` error.
   */
  private sessionGeneration = 0;

  constructor(opts: CodexTokenStoreOptions) {
    this.filePath = opts.filePath;
    this.refreshFn = opts.refreshFn ?? defaultRefreshTokens;
    this.now = opts.now ?? Date.now;
  }

  async read(): Promise<StoredCodexAuth | null> {
    const startGen = this.sessionGeneration;
    let body: string;
    try {
      body = await readFile(this.filePath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        if (this.sessionGeneration === startGen) {
          this.cache = null;
        }
        return this.sessionGeneration === startGen ? null : this.cache;
      }
      throw err;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch (cause) {
      throw new CodesignError(
        `Invalid Codex token store at ${this.filePath}`,
        ERROR_CODES.CODEX_TOKEN_PARSE_FAILED,
        { cause },
      );
    }
    assertStoredCodexAuth(parsed, `Invalid Codex token store at ${this.filePath}`);
    if (this.sessionGeneration !== startGen) {
      return this.cache;
    }
    this.cache = parsed;
    return parsed;
  }

  async write(auth: StoredCodexAuth): Promise<void> {
    assertStoredCodexAuth(auth, `Invalid Codex token store write at ${this.filePath}`);
    this.sessionGeneration += 1;
    const writeGen = this.sessionGeneration;
    this.refreshPromise = null;
    await this.enqueueWrite(auth, writeGen);
  }

  private async enqueueWrite(auth: StoredCodexAuth, expectedGen: number): Promise<void> {
    const nextWrite = this.writeQueue.then(async () => {
      if (this.sessionGeneration !== expectedGen) return;
      await this.writeAtomic(auth, expectedGen);
    });
    this.writeQueue = nextWrite.catch(() => {});
    await nextWrite;
  }

  private async writeAtomic(auth: StoredCodexAuth, expectedGen: number): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const body = JSON.stringify(auth, null, 2);
    // Write to a pid + UUID scoped tmp then atomically rename. The UUID
    // suffix prevents intra-process races when two write() calls overlap
    // (same pid would otherwise collide on the tmp path). writeQueue keeps
    // final-path replacements from overlapping on Windows, where concurrent
    // rename() calls can intermittently fail with EPERM. rename() itself is
    // atomic on POSIX and Windows (Node >= 10). Guards against truncated
    // writes on Win11 when the process is killed or antivirus interferes
    // mid-write (issue #128).
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${randomUUID()}`;
    try {
      await writeFile(tmpPath, body, { encoding: 'utf8', mode: 0o600 });
      if (this.sessionGeneration !== expectedGen) {
        try {
          await unlink(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        return;
      }
      await rename(tmpPath, this.filePath);
    } catch (err) {
      try {
        await unlink(tmpPath);
      } catch {
        // ignore — tmp may not exist if writeFile itself failed
      }
      throw err;
    }
    if (this.sessionGeneration === expectedGen) {
      this.cache = auth;
    }
  }

  async clear(): Promise<void> {
    this.sessionGeneration += 1;
    const clearGen = this.sessionGeneration;
    this.cache = null;
    this.refreshPromise = null;
    await this.enqueueUnlink(clearGen);
  }

  private async clearForGeneration(expectedGen: number): Promise<void> {
    if (this.sessionGeneration !== expectedGen) return;
    this.sessionGeneration += 1;
    const clearGen = this.sessionGeneration;
    this.cache = null;
    this.refreshPromise = null;
    await this.enqueueUnlink(clearGen);
  }

  private async enqueueUnlink(expectedGen: number): Promise<void> {
    const nextClear = this.writeQueue.then(async () => {
      if (this.sessionGeneration !== expectedGen) return;
      try {
        await unlink(this.filePath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    });
    this.writeQueue = nextClear.catch(() => {});
    await nextClear;
  }

  async getValidAccessToken(): Promise<string> {
    if (this.cache === null) {
      await this.read();
    }
    if (this.cache === null) {
      throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN);
    }
    if (this.now() >= this.cache.expiresAt - EXPIRY_BUFFER_MS) {
      return this.runRefresh();
    }
    return this.cache.accessToken;
  }

  async forceRefresh(): Promise<string> {
    if (this.cache === null) {
      await this.read();
    }
    if (this.cache === null) {
      throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN);
    }
    return this.runRefresh();
  }

  private runRefresh(): Promise<string> {
    if (this.refreshPromise !== null) return this.refreshPromise;
    const p = this.doRefresh().finally(() => {
      if (this.refreshPromise === p) {
        this.refreshPromise = null;
      }
    });
    this.refreshPromise = p;
    return p;
  }

  private async doRefresh(): Promise<string> {
    if (this.cache === null) {
      await this.read();
    }
    if (this.cache === null) {
      throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN);
    }
    const startGen = this.sessionGeneration;
    const current = this.cache;
    let next: TokenSet;
    try {
      next = await this.refreshFn(current.refreshToken);
    } catch (err) {
      if (this.sessionGeneration !== startGen) {
        throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN, {
          cause: err,
        });
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isBadCredential =
        /invalid_grant/i.test(msg) ||
        /invalid_request/i.test(msg) ||
        /\b400\b/.test(msg) ||
        /\b401\b/.test(msg);
      if (isBadCredential) {
        await this.clearForGeneration(startGen);
        throw new CodesignError(
          'ChatGPT 订阅已失效，请重新登录',
          ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN,
          { cause: err },
        );
      }
      throw err;
    }
    if (this.sessionGeneration !== startGen) {
      throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN);
    }
    assertRefreshedTokenSet(next);
    const newRefreshToken = next.refreshToken ? next.refreshToken : current.refreshToken;
    const emailFromNew = extractEmail(next.idToken);
    const newAuth: StoredCodexAuth = {
      schemaVersion: 1,
      accessToken: next.accessToken,
      refreshToken: newRefreshToken,
      idToken: next.idToken,
      expiresAt: next.expiresAt,
      accountId: next.accountId ?? current.accountId,
      email: emailFromNew ?? current.email,
      updatedAt: this.now(),
    };
    assertStoredCodexAuth(newAuth, `Invalid Codex token store write at ${this.filePath}`);
    await this.enqueueWrite(newAuth, startGen);
    if (this.sessionGeneration !== startGen) {
      throw new CodesignError(NOT_LOGGED_IN_MSG, ERROR_CODES.CODEX_TOKEN_NOT_LOGGED_IN);
    }
    return newAuth.accessToken;
  }
}
