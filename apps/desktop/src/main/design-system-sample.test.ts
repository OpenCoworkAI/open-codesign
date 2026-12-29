import { parseDesignMd } from '@open-codesign/shared/design-md';
import { describe, expect, it } from 'vitest';
import {
  defaultDesignMd,
  detectDesignSystemArchetype,
  detectSampleMode,
  generateDesignSystemSample,
  syncDesignSystemSample,
} from './design-system-sample';

function extractPayload(source: string): Record<string, unknown> {
  const match = /\/\*DESIGN-SYSTEM-DATA-BEGIN\*\/([\s\S]*?)\/\*DESIGN-SYSTEM-DATA-END\*\//.exec(
    source,
  );
  if (!match?.[1]) throw new Error('Missing design system data marker');
  return JSON.parse(match[1]) as Record<string, unknown>;
}

describe('design system sample', () => {
  it('updates generated tokens from the canonical document while preserving custom JSX', () => {
    const md = defaultDesignMd('Studio');
    const original = generateDesignSystemSample(md, 'stripe').replace(
      'Clear decisions.',
      'Custom composition.',
    );
    const updated = syncDesignSystemSample(md.replace('#28665c', '#123456'), original);
    expect(updated).toContain('#123456');
    expect(updated).not.toContain('#28665c');
    expect(updated).toContain('Custom composition.');
    expect(updated).toContain('"style":"stripe"');
  });

  it('embeds imported names as data and never injects executable script tags', () => {
    const source = generateDesignSystemSample(
      defaultDesignMd('</script><script>globalThis.injected=true</script>'),
    );
    expect(source).not.toContain('</script>');
    expect(source).toContain('\\u003c/script');
    expect(source).not.toContain('import React');
    expect(source).toContain('function App()');
  });

  it('escapes closing block-comment sequences so data strings cannot terminate the sample marker', () => {
    const trickyName = 'Brand /*DESIGN-SYSTEM-DATA-END*/; alert(1); /*';
    const md = defaultDesignMd(trickyName);
    const source = generateDesignSystemSample(md);

    expect(detectSampleMode(source)).toBe('generated');
    const payload = extractPayload(source);
    expect(payload['name']).toBe(trickyName);
    expect(source.match(/\/\*DESIGN-SYSTEM-DATA-END\*\//g)).toHaveLength(1);

    const synced = syncDesignSystemSample(md.replace('#28665c', '#123456'), source);
    expect(detectSampleMode(synced)).toBe('generated');
    expect(extractPayload(synced)['name']).toBe(trickyName);
    expect(extractPayload(synced)['accent']).toBe('#123456');
  });

  it('resolves existing portable component names and token references', () => {
    const md = defaultDesignMd('Studio').replace('primaryButton:', 'button-primary:');
    const source = generateDesignSystemSample(md);
    expect(source).toContain('"primaryKey":"button-primary"');
    expect(source).toContain('"buttonBackground":"#28665c"');
    expect(source).toContain('"buttonRadius":"8px"');
  });

  it('emits payloadVersion 2 while retaining all v1 flat keys for legacy custom JSX compatibility', () => {
    const md = defaultDesignMd('Legacy Check');
    const legacyV1Jsx = `const DESIGN_SYSTEM = /*DESIGN-SYSTEM-DATA-BEGIN*/{"name":"Old","style":"ibm","background":"#ffffff","accent":"#000000"}/*DESIGN-SYSTEM-DATA-END*/;
function App() {
  const d = DESIGN_SYSTEM;
  return <button style={{ background: d.buttonBackground, color: d.buttonText, borderRadius: d.buttonRadius }}>{d.name}</button>;
}`;
    const synced = syncDesignSystemSample(md.replace('#28665c', '#0f62fe'), legacyV1Jsx);
    expect(synced).toContain('return <button style={{ background: d.buttonBackground');
    const payload = extractPayload(synced);
    expect(payload['payloadVersion']).toBe(2);
    expect(payload['style']).toBe('ibm');
    for (const v1Key of [
      'name',
      'style',
      'primaryKey',
      'background',
      'surface',
      'text',
      'muted',
      'border',
      'accent',
      'font',
      'displayFont',
      'radius',
      'unit',
      'colors',
      'bodySize',
      'displaySize',
      'displayWeight',
      'lineHeight',
      'buttonBackground',
      'buttonText',
      'buttonRadius',
      'buttonPadding',
    ]) {
      expect(payload).toHaveProperty(v1Key);
    }
    expect(payload['accent']).toBe('#0f62fe');
    expect(payload['buttonBackground']).toBe('#0f62fe');
  });

  it('extracts ALL colors (over 8), typography, rounded, spacing, and components with contrast badges and zero remote URLs', () => {
    const richMd = `---
version: alpha
name: Full System
description: Complete token set for verification
colors:
  background: "#FFFFFF"
  surface: "#F4F4F4"
  text: "#161616"
  muted: "#525252"
  border: "#E0E0E0"
  primary: "#0F62FE"
  secondary: "#001D6C"
  accent: "#0043CE"
  success: "#24A148"
  warning: "#F1C21B"
  error: "#DA1E28"
  brandCyan: "#1192E8"
  brandPurple: "#8A3FFC"
typography:
  display:
    fontFamily: IBM Plex Sans, system-ui, sans-serif
    fontSize: 48px
    fontWeight: 300
    lineHeight: 1.1
    letterSpacing: -0.02em
  body:
    fontFamily: IBM Plex Sans, system-ui, sans-serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0.16px
  mono:
    fontFamily: IBM Plex Mono, ui-monospace, monospace
    fontSize: 13px
    fontWeight: 400
  caption:
    fontFamily: IBM Plex Sans, system-ui, sans-serif
    fontSize: 12px
    fontWeight: 500
rounded:
  none: 0px
  sm: 2px
  md: 4px
  lg: 8px
  full: 9999px
spacing:
  unit: 8
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.background}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
---
## Overview
Full coverage test.
`;
    const source = generateDesignSystemSample(richMd);
    const payload = extractPayload(source);
    const colorGroups = payload['colorGroups'] as Array<{
      id: string;
      items: Array<{ key: string; contrast: string; wcag: string }>;
    }>;
    const allColorKeys = colorGroups.flatMap((g) => g.items.map((i) => i.key));
    expect(allColorKeys).toHaveLength(13);
    expect(allColorKeys).toContain('brandCyan');
    expect(allColorKeys).toContain('brandPurple');
    expect(colorGroups.flatMap((g) => g.items).every((i) => /^\d+\.\d:1$/.test(i.contrast))).toBe(
      true,
    );

    const typoList = payload['typographyList'] as Array<{ key: string; letterSpacing?: string }>;
    expect(typoList.map((t) => t.key)).toEqual(['display', 'body', 'mono', 'caption']);
    expect(typoList[0]?.letterSpacing).toBe('-0.02em');

    const roundedList = payload['roundedList'] as Array<{ key: string; value: string }>;
    expect(roundedList.map((r) => r.key)).toEqual(['none', 'sm', 'md', 'lg', 'full']);

    const spacingList = payload['spacingList'] as Array<{ key: string; px: number }>;
    expect(spacingList.map((s) => s.key)).toEqual(['unit', 'xs', 'sm', 'md', 'lg', 'xl']);

    const componentList = payload['componentList'] as Array<{
      key: string;
      resolved: Record<string, string>;
      typography?: { fontFamily?: string };
    }>;
    expect(componentList.map((c) => c.key)).toEqual(['button-primary', 'card']);
    expect(componentList[0]?.resolved['backgroundColor']).toBe('#0F62FE');
    expect(componentList[0]?.resolved['rounded']).toBe('2px');
    expect(componentList[0]?.typography?.fontFamily).toContain('IBM Plex Sans');

    expect(source).toContain('data-design-system-canvas');
    expect(source).not.toMatch(/https?:\/\//i);
    expect(source).not.toMatch(/Do's\s*&\s*Don'ts/i);
  });

  it('deterministically classifies all 4 design system archetypes', () => {
    const dark = parseDesignMd(`---
version: alpha
name: Dark
colors:
  background: "#08090A"
  text: "#F7F8F8"
  accent: "#5E6AD2"
---`);
    expect(detectDesignSystemArchetype(dark)).toBe('dark-immersive');

    const enterprise = parseDesignMd(`---
version: alpha
name: Enterprise
colors:
  background: "#FFFFFF"
  text: "#161616"
  accent: "#0F62FE"
rounded:
  none: 0px
  md: 0px
---`);
    expect(detectDesignSystemArchetype(enterprise)).toBe('enterprise-grid');

    const flatEnterprise = parseDesignMd(`---
version: alpha
name: Flat Corp
colors:
  background: "#FFFFFF"
  text: "#161616"
  accent: "#0F62FE"
rounded:
  md: 4px
---
## Elevation & Depth
Rigorously flat surfaces with no drop shadows on cards.
`);
    expect(detectDesignSystemArchetype(flatEnterprise)).toBe('enterprise-grid');

    const minimalMono = parseDesignMd(`---
version: alpha
name: Mono
colors:
  background: "#FFFFFF"
  text: "#171717"
  accent: "#111111"
typography:
  body:
    fontFamily: Geist, system-ui, sans-serif
  mono:
    fontFamily: Geist Mono, ui-monospace, monospace
rounded:
  md: 6px
---`);
    expect(detectDesignSystemArchetype(minimalMono)).toBe('minimal-mono');

    const expressive = parseDesignMd(`---
version: alpha
name: Expressive
colors:
  background: "#FFFFFF"
  text: "#0A2540"
  accent: "#635BFF"
rounded:
  md: 12px
---`);
    expect(detectDesignSystemArchetype(expressive)).toBe('editorial-expressive');
  });

  it('detects generated vs custom sample modes and never overwrites custom JSX', () => {
    const md = defaultDesignMd('Custom Check');
    const generated = generateDesignSystemSample(md);
    expect(detectSampleMode(generated)).toBe('generated');

    const custom = `function App() { return <main data-design-system-canvas>Handcrafted</main>; }`;
    expect(detectSampleMode(custom)).toBe('custom');
    expect(syncDesignSystemSample(md.replace('#28665c', '#ff0000'), custom)).toBe(custom);

    const brokenMarker = `const X = /*DESIGN-SYSTEM-DATA-BEGIN*/{not json/*DESIGN-SYSTEM-DATA-END*/;`;
    expect(detectSampleMode(brokenMarker)).toBe('custom');
    expect(syncDesignSystemSample(md, brokenMarker)).toBe(brokenMarker);
  });
});
