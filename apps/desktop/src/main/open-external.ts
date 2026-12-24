import net from 'node:net';

/**
 * Pure URL validation for external-open surfaces.
 *
 * Two tiers:
 * 1. `isAllowedExternalUrl(raw)` — strict allowlist for automatic/new-window
 *    surfaces (`setWindowOpenHandler`):
 *      - `https://github.com/OpenCoworkAI/open-codesign/releases(/...)`
 *      - `https://github.com/OpenCoworkAI/open-codesign/issues(/...)`
 *      - explicit loopback `http(s)://` preview URLs (`localhost`, `127.0.0.1`, `[::1]`, `*.localhost`)
 * 2. `isAllowedUserExternalUrl(raw)` / `resolveAllowedUserExternalUrl(raw)` —
 *    for explicit user-initiated `codesign:v1:open-external` IPC actions
 *    (e.g. clicking a Markdown link in assistant replies or the files view).
 *    Allows tier 1 plus validated public `http:`/`https:` web URLs, while
 *    blocking non-HTTP(S) schemes (`javascript:`, `file:`, `data:`, `mailto:`,
 *    etc.), control characters, embedded credentials, private/reserved IPs,
 *    and non-public local or single-label hostnames.
 */

const GITHUB_OWNER = 'OpenCoworkAI';
const GITHUB_REPO = 'open-codesign';
const ALLOWED_HOST = 'github.com';
const ALLOWED_PATHS = [
  `/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
  `/${GITHUB_OWNER}/${GITHUB_REPO}/issues`,
];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check to block control-character smuggling
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

function parseSafeHttpUrl(raw: string): URL | null {
  if (typeof raw !== 'string') return null;
  if (CONTROL_CHAR_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

function isAllowedLoopbackUrl(parsed: URL): boolean {
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const hostname = parsed.hostname.toLowerCase();
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith('.localhost');
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === undefined || b === undefined || c === undefined) return true;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPrivateIpv6(hostname: string): boolean {
  if (hostname === '::' || hostname === '::1') return true;
  if (hostname.startsWith('fc') || hostname.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(hostname)) return true;
  if (hostname.startsWith('ff')) return true;
  if (hostname.startsWith('2001:db8')) return true;
  if (!hostname.startsWith('::ffff:')) return false;

  const suffix = hostname.slice('::ffff:'.length);
  if (suffix.includes('.')) return isPrivateIpv4(suffix);
  const hextets = suffix.split(':');
  if (hextets.length !== 2) return true;
  if (!hextets.every((part) => /^[0-9a-f]{1,4}$/i.test(part))) return true;
  const high = Number.parseInt(hextets[0] ?? '', 16);
  const low = Number.parseInt(hextets[1] ?? '', 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return true;
  if (high < 0 || high > 0xffff || low < 0 || low > 0xffff) return true;
  return isPrivateIpv4(
    [high >> 8, high & 0xff, low >> 8, low & 0xff].map((part) => String(part)).join('.'),
  );
}

function isPublicWebHostname(rawHostname: string): boolean {
  const hostname = rawHostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/g, '');
  if (!hostname) return false;
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return false;
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4) return !isPrivateIpv4(hostname);
  if (ipVersion === 6) return !isPrivateIpv6(hostname);

  if (!hostname.includes('.')) return false;
  const labels = hostname.split('.');
  return labels.every((label) => label.length > 0);
}

function matchesStrictExternalAllowlist(parsed: URL): boolean {
  if (isAllowedLoopbackUrl(parsed)) return true;
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname !== ALLOWED_HOST) return false;
  return ALLOWED_PATHS.some((p) => parsed.pathname === p || parsed.pathname.startsWith(`${p}/`));
}

export function isAllowedExternalUrl(raw: string): boolean {
  const parsed = parseSafeHttpUrl(raw);
  if (parsed === null) return false;
  return matchesStrictExternalAllowlist(parsed);
}

export function isAllowedPublicWebUrl(raw: string): boolean {
  const parsed = parseSafeHttpUrl(raw);
  if (parsed === null) return false;
  return isPublicWebHostname(parsed.hostname);
}

export function resolveAllowedUserExternalUrl(raw: string): string | null {
  const parsed = parseSafeHttpUrl(raw);
  if (parsed === null) return null;
  if (matchesStrictExternalAllowlist(parsed) || isPublicWebHostname(parsed.hostname)) {
    return parsed.href;
  }
  return null;
}

export function isAllowedUserExternalUrl(raw: string): boolean {
  return resolveAllowedUserExternalUrl(raw) !== null;
}
