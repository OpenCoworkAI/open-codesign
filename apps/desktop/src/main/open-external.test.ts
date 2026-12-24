import { describe, expect, it } from 'vitest';
import {
  isAllowedExternalUrl,
  isAllowedPublicWebUrl,
  isAllowedUserExternalUrl,
  resolveAllowedUserExternalUrl,
} from './open-external';

describe('isAllowedExternalUrl', () => {
  it('accepts /issues/new URL (Report flow)', () => {
    expect(
      isAllowedExternalUrl(
        'https://github.com/OpenCoworkAI/open-codesign/issues/new?title=x&body=y',
      ),
    ).toBe(true);
  });

  it('accepts /releases URL (update banner)', () => {
    expect(
      isAllowedExternalUrl('https://github.com/OpenCoworkAI/open-codesign/releases/tag/v0.1.0'),
    ).toBe(true);
  });

  it('accepts loopback preview URLs', () => {
    expect(isAllowedExternalUrl('http://localhost:5173/preview')).toBe(true);
    expect(isAllowedExternalUrl('http://127.0.0.1:4173/')).toBe(true);
    expect(isAllowedExternalUrl('http://[::1]:5173/')).toBe(true);
  });

  it('rejects unrelated host', () => {
    expect(
      isAllowedExternalUrl('https://evil.example.com/OpenCoworkAI/open-codesign/issues/new'),
    ).toBe(false);
  });

  it('rejects different repo path on github.com', () => {
    expect(isAllowedExternalUrl('https://github.com/attacker/malicious/issues/new')).toBe(false);
  });

  it('rejects non-https protocols', () => {
    expect(isAllowedExternalUrl('http://github.com/OpenCoworkAI/open-codesign/issues/new')).toBe(
      false,
    );
    expect(
      isAllowedExternalUrl('file:///Users/attacker/OpenCoworkAI/open-codesign/issues/new'),
    ).toBe(false);
  });

  it('rejects embedded credentials and control characters', () => {
    expect(
      isAllowedExternalUrl(
        'https://user:pass@github.com/OpenCoworkAI/open-codesign/releases/tag/v0.1.0',
      ),
    ).toBe(false);
    expect(isAllowedExternalUrl('http://user:pass@localhost:5173/')).toBe(false);
    expect(isAllowedExternalUrl('https://github.com/OpenCoworkAI/open-codesign/releases\r\n')).toBe(
      false,
    );
  });

  it('rejects malformed URL strings', () => {
    expect(isAllowedExternalUrl('not a url')).toBe(false);
    expect(isAllowedExternalUrl('')).toBe(false);
  });

  it('rejects repo root and other paths like /pulls', () => {
    expect(isAllowedExternalUrl('https://github.com/OpenCoworkAI/open-codesign')).toBe(false);
    expect(isAllowedExternalUrl('https://github.com/OpenCoworkAI/open-codesign/pulls/1')).toBe(
      false,
    );
  });

  it('does not accept a prefix-smuggled path like /issuesFAKE', () => {
    // Exact "/issues" or "/issues/..." — not "/issuesEVIL/..."
    expect(isAllowedExternalUrl('https://github.com/OpenCoworkAI/open-codesign/issuesEVIL/1')).toBe(
      false,
    );
  });
});

describe('isAllowedPublicWebUrl and resolveAllowedUserExternalUrl', () => {
  it('accepts valid public https and http web URLs and returns canonical href', () => {
    expect(isAllowedPublicWebUrl('https://example.org/docs?tab=1#top')).toBe(true);
    expect(isAllowedPublicWebUrl('http://example.org/guide')).toBe(true);
    expect(isAllowedPublicWebUrl('https://93.184.216.34/page')).toBe(true);
    expect(isAllowedPublicWebUrl('https://[2001:4860:4860::8888]/')).toBe(true);
    expect(resolveAllowedUserExternalUrl('  https://example.org/docs  ')).toBe(
      'https://example.org/docs',
    );
    expect(isAllowedUserExternalUrl('https://react.dev/reference')).toBe(true);
  });

  it('continues accepting tier-1 GitHub repo and loopback preview URLs for user external actions', () => {
    expect(
      resolveAllowedUserExternalUrl(
        'https://github.com/OpenCoworkAI/open-codesign/issues/new?title=bug',
      ),
    ).toBe('https://github.com/OpenCoworkAI/open-codesign/issues/new?title=bug');
    expect(resolveAllowedUserExternalUrl('http://localhost:5173/preview')).toBe(
      'http://localhost:5173/preview',
    );
    expect(resolveAllowedUserExternalUrl('http://127.0.0.1:4173/')).toBe('http://127.0.0.1:4173/');
    expect(resolveAllowedUserExternalUrl('http://[::1]:5173/')).toBe('http://[::1]:5173/');
    // Public web helper itself still excludes loopback hosts.
    expect(isAllowedPublicWebUrl('http://localhost:5173/preview')).toBe(false);
  });

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'file:///C:/Windows/System32/cmd.exe',
    'data:text/html,<script>alert(1)</script>',
    'blob:https://example.org/abc',
    'mailto:user@example.org',
    'ftp://example.org/archive.zip',
    'smb://fileserver.example.org/share',
    'ms-msdt:/id',
    'about:blank',
  ])('blocks non-http(s) scheme %s', (url) => {
    expect(isAllowedPublicWebUrl(url)).toBe(false);
    expect(isAllowedUserExternalUrl(url)).toBe(false);
    expect(resolveAllowedUserExternalUrl(url)).toBeNull();
  });

  it.each([
    'https://user:pass@example.org/',
    'https://trusted.example.org@evil.example.com/',
    'https://example.org/path\r\ninjected',
    'https://example.org/\u0000',
    'http://0.0.0.0/',
    'http://10.0.0.1/admin',
    'http://100.64.0.1/',
    'http://127.0.0.2:8080/',
    'http://169.254.169.254/latest/meta-data/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://224.0.0.1/',
    'http://[::]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'http://[fd12:3456::1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:127.0.0.1]/',
    'http://intranet/admin',
    'http://printer.local/',
    'http://metadata.google.internal/',
    'https://example..org/',
    '',
    'not a url',
  ])('blocks unsafe host, private IP, or malformed URL %s', (url) => {
    expect(isAllowedPublicWebUrl(url)).toBe(false);
    expect(isAllowedUserExternalUrl(url)).toBe(false);
    expect(resolveAllowedUserExternalUrl(url)).toBeNull();
  });
});
