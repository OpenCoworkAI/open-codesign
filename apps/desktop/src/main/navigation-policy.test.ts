import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isAllowedSrcdocSubframeNavigationUrl,
  isSrcdocFrameUrl,
  isTrustedMainWindowNavigationUrl,
  shouldBlockSubframeNavigation,
} from './navigation-policy';

describe('isTrustedMainWindowNavigationUrl', () => {
  it('allows same-origin dev-server navigation', () => {
    expect(
      isTrustedMainWindowNavigationUrl(
        'http://localhost:5173/dashboard?tab=files',
        'http://localhost:5173/',
      ),
    ).toBe(true);
  });

  it('rejects remote navigation away from the dev app origin', () => {
    expect(isTrustedMainWindowNavigationUrl('https://example.com', 'http://localhost:5173/')).toBe(
      false,
    );
  });

  it('rejects same-host navigation on a different port', () => {
    expect(
      isTrustedMainWindowNavigationUrl('http://localhost:3000/', 'http://localhost:5173/'),
    ).toBe(false);
  });

  it('allows hash navigation on the packaged renderer file', () => {
    const trusted = pathToFileURL('/Applications/Open CoDesign.app/Contents/renderer/index.html');
    const target = new URL('#workspace', trusted);

    expect(isTrustedMainWindowNavigationUrl(target.href, trusted.href)).toBe(true);
  });

  it('rejects other file URLs when the packaged renderer is trusted', () => {
    const trusted = pathToFileURL('/Applications/Open CoDesign.app/Contents/renderer/index.html');
    const target = pathToFileURL('/Users/user/Documents/notes.md');

    expect(isTrustedMainWindowNavigationUrl(target.href, trusted.href)).toBe(false);
  });

  it('rejects malformed URLs', () => {
    expect(isTrustedMainWindowNavigationUrl('not a url', 'http://localhost:5173/')).toBe(false);
    expect(isTrustedMainWindowNavigationUrl('https://example.com', 'not a url')).toBe(false);
  });
});

describe('srcdoc subframe navigation policy', () => {
  it('identifies about:srcdoc frames including fragment URLs', () => {
    expect(isSrcdocFrameUrl('about:srcdoc')).toBe(true);
    expect(isSrcdocFrameUrl('about:srcdoc#hero')).toBe(true);
    expect(isSrcdocFrameUrl('ABOUT:SRCDOC')).toBe(true);
    expect(isSrcdocFrameUrl('http://localhost:3000/')).toBe(false);
    expect(isSrcdocFrameUrl('workspace://design-1/index.html')).toBe(false);
    expect(isSrcdocFrameUrl(undefined)).toBe(false);
  });

  it('allows only about:srcdoc and about:blank navigations inside srcdoc subframes', () => {
    expect(isAllowedSrcdocSubframeNavigationUrl('about:srcdoc')).toBe(true);
    expect(isAllowedSrcdocSubframeNavigationUrl('about:srcdoc#section-2')).toBe(true);
    expect(isAllowedSrcdocSubframeNavigationUrl('about:blank')).toBe(true);

    expect(isAllowedSrcdocSubframeNavigationUrl('https://evil.example/phish')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('http://127.0.0.1:8080/internal')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('workspace://design-1/secrets.json')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('data:text/html,<h1>hi</h1>')).toBe(false);
    expect(isAllowedSrcdocSubframeNavigationUrl('not a url')).toBe(false);
  });

  it('blocks only about:srcdoc subframes navigating away while leaving connected/file previews untouched', () => {
    // Initial about:srcdoc load from blank/empty frame is allowed.
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: '',
        targetUrl: 'about:srcdoc',
      }),
    ).toBe(false);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'about:blank',
        targetUrl: 'about:srcdoc',
      }),
    ).toBe(false);
    // Connected localhost dev preview and workspace file preview subframes are untouched.
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'http://localhost:3000/',
        targetUrl: 'http://localhost:3000/about',
      }),
    ).toBe(false);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'workspace://design-1/brief.pdf',
        targetUrl: 'workspace://design-1/other.pdf',
      }),
    ).toBe(false);
    // Main-frame navigations are handled separately by will-navigate.
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: true,
        frameUrl: 'about:srcdoc',
        targetUrl: 'https://evil.example',
      }),
    ).toBe(false);
    // Scripted about:srcdoc subframe navigating to external or workspace URLs is blocked.
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'about:srcdoc',
        targetUrl: 'https://evil.example/phish',
      }),
    ).toBe(true);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'about:srcdoc#top',
        targetUrl: 'workspace://design-1/secrets.json',
      }),
    ).toBe(true);
    // Workspace subframes may switch among files in the same design workspace or about:blank/srcdoc,
    // but may not escape to external URLs or another design's workspace.
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'workspace://design-1/assets/exhibit-a.html',
        targetUrl: 'workspace://design-1/assets/exhibit-b.html?controls=0',
      }),
    ).toBe(false);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'workspace://design-1/assets/exhibit-a.html',
        targetUrl: 'about:blank',
      }),
    ).toBe(false);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'workspace://design-1/assets/exhibit-a.html',
        targetUrl: 'https://evil.example/phish',
      }),
    ).toBe(true);
    expect(
      shouldBlockSubframeNavigation({
        isMainFrame: false,
        frameUrl: 'workspace://design-1/assets/exhibit-a.html',
        targetUrl: 'workspace://design-2/assets/exhibit-b.html',
      }),
    ).toBe(true);
  });
});
