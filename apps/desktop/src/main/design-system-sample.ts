import { type DesignMdDocument, parseDesignMd } from '@open-codesign/shared/design-md';

export type DesignSystemArchetype =
  | 'dark-immersive'
  | 'enterprise-grid'
  | 'minimal-mono'
  | 'editorial-expressive';

export type DesignSystemSampleMode = 'generated' | 'custom';

export interface DesignSystemColorItem {
  key: string;
  value: string;
  contrast: string;
  wcag: 'AAA' | 'AA' | 'AA Large' | 'Low';
  against: 'bg' | 'text';
  onColor: string;
}

export interface DesignSystemColorGroup {
  id: 'surfaces' | 'text-borders' | 'brand-accents' | 'semantic' | 'extended';
  label: string;
  items: DesignSystemColorItem[];
}

export interface DesignSystemTypographyItem {
  key: string;
  fontFamily: string;
  fontSize?: string;
  fontWeight?: number;
  lineHeight?: number | string;
  letterSpacing?: string;
  fontFeature?: string;
  fontVariation?: string;
}

export interface DesignSystemRoundedItem {
  key: string;
  value: string;
}

export interface DesignSystemSpacingItem {
  key: string;
  value: string;
  px: number;
}

export interface DesignSystemComponentItem {
  key: string;
  raw: Record<string, string>;
  resolved: Record<string, string>;
  typography?: {
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: number;
    lineHeight?: number | string;
    letterSpacing?: string;
  };
}

const SAMPLE_DATA_MARKER =
  /\/\*DESIGN-SYSTEM-DATA-BEGIN\*\/([\s\S]*?)\/\*DESIGN-SYSTEM-DATA-END\*\//;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function json(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('*/', '*\\u002f');
}

function parseHexColor(value: string): [number, number, number] | null {
  const clean = value.trim();
  const short = /^#([0-9a-f]{3,4})$/i.exec(clean);
  if (short?.[1]) {
    const hex = short[1];
    const r = Number.parseInt(`${hex[0]}${hex[0]}`, 16);
    const g = Number.parseInt(`${hex[1]}${hex[1]}`, 16);
    const b = Number.parseInt(`${hex[2]}${hex[2]}`, 16);
    return [r, g, b];
  }
  const full = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(clean);
  if (full?.[1]) {
    const hex = full[1];
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function relativeLuminance([r8, g8, b8]: [number, number, number]): number {
  const linear = [r8, g8, b8].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function wcagGrade(ratio: number): 'AAA' | 'AA' | 'AA Large' | 'Low' {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA Large';
  return 'Low';
}

function hexSaturation([r8, g8, b8]: [number, number, number]): number {
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const l = (max + min) / 2;
  return d / (1 - Math.abs(2 * l - 1));
}

function readableOnColor(value: string): string {
  const rgb = parseHexColor(value);
  if (!rgb) return '#111111';
  const onWhite = contrastRatio(rgb, [255, 255, 255]);
  const onDark = contrastRatio(rgb, [17, 17, 17]);
  return onWhite >= onDark ? '#ffffff' : '#111111';
}

function parseDimensionPx(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '0') return 0;
  const px = /^(-?\d+(?:\.\d+)?)px$/.exec(trimmed);
  if (px?.[1]) return Number.parseFloat(px[1]);
  const rem = /^(-?\d+(?:\.\d+)?)(?:rem|em)$/.exec(trimmed);
  if (rem?.[1]) return Number.parseFloat(rem[1]) * 16;
  const num = /^(-?\d+(?:\.\d+)?)$/.exec(trimmed);
  if (num?.[1]) return Number.parseFloat(num[1]);
  return null;
}

function formatDimension(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return `${value}px`;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '0') return '0px';
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function resolveToken(fm: Record<string, unknown>, value: unknown, depth = 0): unknown {
  if (depth > 8 || typeof value !== 'string') return value;
  const ref = /^\{([\w.-]+)\}$/.exec(value.trim());
  if (!ref?.[1]) return value;
  let current: unknown = fm;
  for (const key of ref[1].split('.')) {
    current = record(current)[key];
  }
  return current === undefined ? value : resolveToken(fm, current, depth + 1);
}

function classifyColorGroup(key: string): DesignSystemColorGroup['id'] {
  const lower = key.toLowerCase();
  if (
    /^(bg|background|surface|canvas|panel|card|popover|paper|sheet|elevated|overlay)/i.test(lower)
  )
    return 'surfaces';
  if (
    /^(text|fg|foreground|ink|muted|subtle|border|divider|line|outline|ring|hairline|stroke)/i.test(
      lower,
    )
  )
    return 'text-borders';
  if (
    /^(success|warning|warn|error|danger|destructive|info|positive|negative|alert|status)/i.test(
      lower,
    )
  )
    return 'semantic';
  if (
    /^(primary|secondary|accent|brand|highlight|gradient|link|focus|interactive|cta)/i.test(lower)
  )
    return 'brand-accents';
  return 'extended';
}

const COLOR_GROUP_META: ReadonlyArray<{
  id: DesignSystemColorGroup['id'];
  label: string;
}> = [
  { id: 'surfaces', label: 'Surfaces' },
  { id: 'text-borders', label: 'Text & Borders' },
  { id: 'brand-accents', label: 'Brand & Accents' },
  { id: 'semantic', label: 'Semantic Status' },
  { id: 'extended', label: 'Extended Palette' },
];

export type ArchetypeInput =
  | DesignMdDocument
  | {
      frontmatter?: Record<string, unknown>;
      body?: string;
      bodySections?: Array<{ heading: string; content: string }>;
    };

/** Deterministically select one of 4 show-don't-tell board archetypes from parsed DESIGN.md data. */
export function detectDesignSystemArchetype(parsed: ArchetypeInput): DesignSystemArchetype {
  const fm = record('frontmatter' in parsed ? parsed.frontmatter : parsed);
  const colors = record(fm['colors']);
  const typography = record(fm['typography']);
  const rounded = record(fm['rounded']);
  const sections = Array.isArray(parsed.bodySections) ? parsed.bodySections : [];
  const body = typeof parsed.body === 'string' ? parsed.body : '';

  const bgHex = typeof colors['background'] === 'string' ? colors['background'] : '#ffffff';
  const bgRgb = parseHexColor(bgHex);
  if (bgRgb && relativeLuminance(bgRgb) < 0.18) {
    return 'dark-immersive';
  }

  const primaryRadiusRaw = rounded['control'] ?? rounded['md'] ?? rounded['sm'];
  const primaryRadiusPx = parseDimensionPx(primaryRadiusRaw);
  const nonFullRadii = Object.entries(rounded)
    .filter(([key]) => key.toLowerCase() !== 'full' && key.toLowerCase() !== 'pill')
    .map(([, val]) => parseDimensionPx(val))
    .filter((n): n is number => n !== null);
  const hasLowRadius =
    (primaryRadiusPx !== null && primaryRadiusPx <= 2) ||
    (nonFullRadii.length > 0 && Math.max(...nonFullRadii) <= 2);
  if (hasLowRadius) {
    return 'enterprise-grid';
  }

  const monoEntry = record(typography['mono']);
  const hasMono =
    typeof monoEntry['fontFamily'] === 'string' && monoEntry['fontFamily'].trim().length > 0;
  const accentHex =
    typeof colors['accent'] === 'string'
      ? colors['accent']
      : typeof colors['primary'] === 'string'
        ? colors['primary']
        : '';
  const secondaryHex = typeof colors['secondary'] === 'string' ? colors['secondary'] : '';
  const accentRgb = parseHexColor(accentHex);
  const secondaryRgb = parseHexColor(secondaryHex);
  const overviewText = [
    typeof fm['description'] === 'string' ? fm['description'] : '',
    ...sections.filter((s) => /overview|brand|colors/i.test(s.heading)).map((s) => s.content),
    body.slice(0, 800),
  ].join('\n');
  const accentIsNeutral =
    accentRgb !== null &&
    (hexSaturation(accentRgb) < 0.18 ||
      relativeLuminance(accentRgb) < 0.05 ||
      relativeLuminance(accentRgb) > 0.92);
  const monochromeDeclared =
    /\bmonochrome\b/i.test(overviewText) &&
    (accentIsNeutral ||
      (secondaryRgb !== null &&
        (hexSaturation(secondaryRgb) < 0.18 || relativeLuminance(secondaryRgb) < 0.06)));
  if (hasMono && (accentIsNeutral || monochromeDeclared)) {
    return 'minimal-mono';
  }

  const elevationText = sections
    .filter((s) => /elevation|depth/i.test(s.heading))
    .map((s) => s.content)
    .join('\n');
  if (
    /\b(rigorously flat|no drop shadows?|no shadows?|zero shadows?|strictly flat|flat surfaces?)\b/i.test(
      elevationText,
    )
  ) {
    return 'enterprise-grid';
  }

  return 'editorial-expressive';
}

export function detectSampleMode(source: string): DesignSystemSampleMode {
  const match = SAMPLE_DATA_MARKER.exec(source);
  if (!match?.[1]) return 'custom';
  try {
    const parsed: unknown = JSON.parse(match[1]);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? 'generated'
      : 'custom';
  } catch {
    return 'custom';
  }
}

export function defaultDesignMd(name: string): string {
  return `---
version: alpha
name: ${JSON.stringify(name)}
colors:
  background: "#ffffff"
  surface: "#f4f5f7"
  text: "#202124"
  muted: "#616773"
  border: "#d8dde5"
  accent: "#28665c"
typography:
  display:
    fontFamily: system-ui
    fontSize: 40px
    fontWeight: 600
  body:
    fontFamily: system-ui
    fontSize: 16px
    lineHeight: 1.5
rounded:
  control: 8px
spacing:
  unit: 8px
components:
  primaryButton:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: 12px
---

## Overview

A clear, approachable interface. Refine this draft for the intended audience.

## Layout

Use shared spacing and a clear reading order. Keep forms and data views consistent.

## Components

Primary actions use the accent color. Preserve readable text, visible focus and disabled states.
`;
}

function buildDesignSystemPayload(raw: string, style: string) {
  let parsed: DesignMdDocument = {
    frontmatter: {},
    frontmatterText: '',
    body: '',
    bodySections: [],
  };
  try {
    parsed = parseDesignMd(raw);
  } catch {
    /* Invalid imports remain repairable drafts. */
  }
  const fm = parsed.frontmatter;
  const archetype = detectDesignSystemArchetype(parsed);
  const rawColors = record(fm['colors']);
  const colors: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawColors)) {
    const resolved = resolveToken(fm, value);
    if (typeof resolved === 'string' && resolved.trim().length > 0) {
      colors[key] = resolved.trim();
    }
  }

  const typography = record(fm['typography']);
  const body = record(typography['body']);
  const display = record(typography['display']);
  const mono = record(typography['mono']);
  const rounded = record(fm['rounded']);
  const spacing = record(fm['spacing']);
  const components = record(fm['components']);

  const primaryKey =
    Object.keys(components).find((key) =>
      /^(primaryButton|button-primary|buttonPrimary)$/i.test(key),
    ) ?? 'primaryButton';
  const primary = record(components[primaryKey]);

  const first = (map: Record<string, unknown>, keys: string[], fallback: string): string => {
    for (const key of keys) {
      const resolved = resolveToken(fm, map[key]);
      if (typeof resolved === 'string' && resolved.trim().length > 0) return resolved.trim();
    }
    return fallback;
  };

  const background = first(colors, ['background'], '#ffffff');
  const surface = first(colors, ['surface'], '#f4f5f7');
  const text = first(colors, ['text'], '#202124');
  const muted = first(colors, ['muted', 'text'], '#616773');
  const border = first(colors, ['border'], '#d8dde5');
  const accent = first(colors, ['accent', 'primary'], '#28665c');

  const bgRgb = parseHexColor(background) ?? [255, 255, 255];
  const textRgb = parseHexColor(text) ?? [32, 33, 36];

  const groupedColors = new Map<DesignSystemColorGroup['id'], DesignSystemColorItem[]>();
  for (const meta of COLOR_GROUP_META) groupedColors.set(meta.id, []);
  for (const [key, value] of Object.entries(colors)) {
    const rgb = parseHexColor(value);
    let ratio = 1;
    let against: 'bg' | 'text' = 'bg';
    if (rgb) {
      const vsBg = contrastRatio(rgb, bgRgb);
      const vsText = contrastRatio(rgb, textRgb);
      if (key.toLowerCase() === 'background' || (vsBg < 1.15 && vsText > vsBg)) {
        ratio = vsText;
        against = 'text';
      } else {
        ratio = vsBg;
        against = 'bg';
      }
    }
    const item: DesignSystemColorItem = {
      key,
      value,
      contrast: `${ratio.toFixed(1)}:1`,
      wcag: wcagGrade(ratio),
      against,
      onColor: readableOnColor(value),
    };
    const bucket = groupedColors.get(classifyColorGroup(key));
    if (bucket) bucket.push(item);
  }
  const colorGroups: DesignSystemColorGroup[] = COLOR_GROUP_META.map((meta) => ({
    id: meta.id,
    label: meta.label,
    items: groupedColors.get(meta.id) ?? [],
  })).filter((group) => group.items.length > 0);

  const typographyList: DesignSystemTypographyItem[] = [];
  for (const [key, value] of Object.entries(typography)) {
    const entry = record(value);
    if (Object.keys(entry).length === 0) continue;
    const fontFamily = first(entry, ['fontFamily'], 'system-ui');
    const item: DesignSystemTypographyItem = { key, fontFamily };
    const fontSize = formatDimension(resolveToken(fm, entry['fontSize']));
    if (fontSize) item.fontSize = fontSize;
    const fontWeight = resolveToken(fm, entry['fontWeight']);
    if (typeof fontWeight === 'number' && Number.isFinite(fontWeight)) item.fontWeight = fontWeight;
    const lineHeight = resolveToken(fm, entry['lineHeight']);
    if (typeof lineHeight === 'number' || typeof lineHeight === 'string')
      item.lineHeight = lineHeight;
    const letterSpacing = formatDimension(resolveToken(fm, entry['letterSpacing']));
    if (letterSpacing) item.letterSpacing = letterSpacing;
    if (typeof entry['fontFeature'] === 'string') item.fontFeature = entry['fontFeature'];
    if (typeof entry['fontVariation'] === 'string') item.fontVariation = entry['fontVariation'];
    typographyList.push(item);
  }

  const roundedList: DesignSystemRoundedItem[] = [];
  for (const [key, value] of Object.entries(rounded)) {
    const formatted = formatDimension(resolveToken(fm, value));
    if (formatted !== null) roundedList.push({ key, value: formatted });
  }

  const spacingList: DesignSystemSpacingItem[] = [];
  for (const [key, value] of Object.entries(spacing)) {
    const resolved = resolveToken(fm, value);
    const formatted = formatDimension(resolved);
    if (formatted !== null) {
      spacingList.push({
        key,
        value: formatted,
        px: Math.max(0, parseDimensionPx(resolved) ?? 0),
      });
    }
  }

  const componentList: DesignSystemComponentItem[] = [];
  for (const [key, value] of Object.entries(components)) {
    const entry = record(value);
    if (Object.keys(entry).length === 0) continue;
    const rawProps: Record<string, string> = {};
    const resolvedProps: Record<string, string> = {};
    let resolvedTypography: DesignSystemComponentItem['typography'];
    for (const [propKey, propVal] of Object.entries(entry)) {
      if (typeof propVal === 'string' || typeof propVal === 'number') {
        rawProps[propKey] = String(propVal);
      }
      const resolved = resolveToken(fm, propVal);
      if (propKey === 'typography' && typeof resolved === 'object' && resolved !== null) {
        const typoRec = record(resolved);
        const typoFontSize = formatDimension(typoRec['fontSize']);
        const typoLetterSpacing = formatDimension(typoRec['letterSpacing']);
        resolvedTypography = {
          ...(typeof typoRec['fontFamily'] === 'string'
            ? { fontFamily: typoRec['fontFamily'] }
            : {}),
          ...(typoFontSize !== null ? { fontSize: typoFontSize } : {}),
          ...(typeof typoRec['fontWeight'] === 'number'
            ? { fontWeight: typoRec['fontWeight'] }
            : {}),
          ...(typeof typoRec['lineHeight'] === 'number' || typeof typoRec['lineHeight'] === 'string'
            ? { lineHeight: typoRec['lineHeight'] }
            : {}),
          ...(typoLetterSpacing !== null ? { letterSpacing: typoLetterSpacing } : {}),
        };
        if (typeof propVal === 'string') resolvedProps[propKey] = propVal;
      } else {
        const formatted = formatDimension(resolved);
        if (formatted !== null) resolvedProps[propKey] = formatted;
      }
    }
    componentList.push({
      key,
      raw: rawProps,
      resolved: resolvedProps,
      ...(resolvedTypography ? { typography: resolvedTypography } : {}),
    });
  }

  const resolvedButtonBg = resolveToken(fm, primary['backgroundColor']);
  const resolvedButtonText = resolveToken(fm, primary['textColor']);
  const resolvedButtonRadius = resolveToken(fm, primary['rounded']);
  const resolvedButtonPadding = resolveToken(fm, primary['padding']);

  return {
    payloadVersion: 2 as const,
    archetype,
    name: typeof fm['name'] === 'string' ? fm['name'] : 'Design system',
    description: typeof fm['description'] === 'string' ? fm['description'] : '',
    style,
    primaryKey,
    // v1 flat keys preserved for full backwards compatibility with legacy/custom templates.
    background,
    surface,
    text,
    muted,
    border,
    accent,
    font: first(body, ['fontFamily'], 'system-ui'),
    displayFont: first(display, ['fontFamily'], first(body, ['fontFamily'], 'system-ui')),
    monoFont: first(mono, ['fontFamily'], 'ui-monospace, SFMono-Regular, Menlo, monospace'),
    radius:
      formatDimension(
        resolveToken(fm, rounded['control'] ?? rounded['md'] ?? rounded['sm'] ?? rounded['none']),
      ) ?? '8px',
    unit:
      typeof spacing['unit'] === 'number'
        ? `${spacing['unit']}px`
        : first(spacing, ['unit', 'md'], '8px'),
    colors,
    bodySize: first(body, ['fontSize'], '16px'),
    displaySize: first(display, ['fontSize'], '44px'),
    displayWeight: typeof display['fontWeight'] === 'number' ? display['fontWeight'] : 600,
    lineHeight:
      typeof body['lineHeight'] === 'number' || typeof body['lineHeight'] === 'string'
        ? body['lineHeight']
        : 1.5,
    buttonBackground: typeof resolvedButtonBg === 'string' ? resolvedButtonBg : accent,
    buttonText:
      typeof resolvedButtonText === 'string'
        ? resolvedButtonText
        : readableOnColor(typeof resolvedButtonBg === 'string' ? resolvedButtonBg : accent),
    buttonRadius:
      formatDimension(resolvedButtonRadius) ??
      formatDimension(
        resolveToken(fm, rounded['control'] ?? rounded['md'] ?? rounded['sm'] ?? rounded['none']),
      ) ??
      '8px',
    buttonPadding: formatDimension(resolvedButtonPadding) ?? '10px 18px',
    // v2 structured full-token collections.
    colorGroups,
    typographyList,
    roundedList,
    spacingList,
    componentList,
  };
}

/** Imported documents are data. Only this fixed JSX template is executable. */
export function generateDesignSystemSample(raw: string, style = 'neutral'): string {
  const data = buildDesignSystemPayload(raw, style);
  const css = `*{box-sizing:border-box}body{margin:0}button,input,select{font:inherit}button{cursor:pointer}
.ds{min-height:100vh;color:var(--ds-text);background:var(--ds-bg);padding:24px;line-height:var(--ds-line-height)}
.ds-inner{max-width:1200px;margin:0 auto;display:grid;gap:20px}
.ds-header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--ds-border);padding-bottom:14px;gap:16px;flex-wrap:wrap}
.ds-brand{display:flex;align-items:center;gap:10px;min-width:0}
.ds-brand-dot{width:10px;height:10px;border-radius:var(--ds-radius);background:var(--ds-accent);flex-shrink:0}
.ds-chip{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border:1px solid var(--ds-border);border-radius:var(--ds-radius);font-family:var(--ds-mono-font);font-size:11px;color:var(--ds-muted);background:var(--ds-surface)}
.ds nav{display:flex;gap:6px;flex-wrap:wrap}
.ds nav button{border:0;background:transparent;padding:7px 12px;color:var(--ds-muted);border-bottom:2px solid transparent;font-size:13px;font-weight:500}
.ds nav button[aria-current=page]{color:var(--ds-text);border-bottom-color:var(--ds-accent)}
.ds-top{display:grid;grid-template-columns:1.15fr 1fr;gap:18px;align-items:stretch}
.ds-hero{display:flex;flex-direction:column;justify-content:space-between;gap:14px;padding:20px;border:1px solid var(--ds-border);border-radius:var(--ds-radius);background:var(--ds-surface)}
.ds-hero-kicker{font-family:var(--ds-mono-font);font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-muted)}
.ds h1{font-size:var(--ds-display-size);line-height:1.08;letter-spacing:-.025em;margin:6px 0 8px;font-weight:var(--ds-display-weight)}
.ds-sub{color:var(--ds-muted);margin:0;max-width:56ch;font-size:14px}
.ds-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.ds-button{padding:var(--ds-button-padding);border:1px solid var(--ds-button-bg);border-radius:var(--ds-button-radius);background:var(--ds-button-bg);color:var(--ds-button-text);font-weight:500;font-size:13px;transition:opacity .15s}
.ds-button:hover{opacity:.88}.ds-button:disabled{opacity:.42;cursor:default}
.ds-button.secondary{background:transparent;color:var(--ds-text);border-color:var(--ds-border)}
.ds-status{margin:0;font-size:12px;color:var(--ds-muted);font-family:var(--ds-mono-font)}
.ds-slice{border:1px solid var(--ds-border);border-radius:var(--ds-radius);background:var(--ds-bg);padding:16px;display:flex;flex-direction:column;gap:12px}
.ds-slice-bar{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.ds-slice-controls{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:end}
.ds label{display:grid;gap:4px;font-size:12px;color:var(--ds-muted)}
.ds input,.ds select{width:100%;padding:7px 10px;border:1px solid var(--ds-border);border-radius:var(--ds-radius);color:var(--ds-text);background:var(--ds-bg);font-size:13px}
.ds button:focus-visible,.ds input:focus-visible,.ds select:focus-visible{outline:2px solid var(--ds-accent);outline-offset:2px}
.ds table{width:100%;border-collapse:collapse;text-align:left;font-size:13px}
.ds th{padding:7px 8px;border-bottom:1px solid var(--ds-border);color:var(--ds-muted);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em}
.ds td{padding:8px;border-bottom:1px solid var(--ds-border)}
.ds[data-density=Compact] td,.ds[data-density=Compact] th{padding:5px 8px;font-size:12px}
.ds-mono{font-family:var(--ds-mono-font);font-variant-numeric:tabular-nums}
.ds-section{border:1px solid var(--ds-border);border-radius:var(--ds-radius);padding:16px;background:var(--ds-bg);display:grid;gap:14px}
.ds-section-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;border-bottom:1px solid var(--ds-border);padding-bottom:8px}
.ds-section-head h2{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em}
.ds-section-head span{font-family:var(--ds-mono-font);font-size:11px;color:var(--ds-muted)}
.ds-color-groups{display:grid;gap:14px}
.ds-group-label{font-family:var(--ds-mono-font);font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ds-muted);margin:0 0 6px}
.ds-swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(146px,1fr));gap:10px}
.ds-swatch{border:1px solid var(--ds-border);border-radius:var(--ds-radius);overflow:hidden;background:var(--ds-surface);min-width:0}
.ds-swatch-fill{height:44px;display:flex;align-items:flex-end;justify-content:flex-end;padding:5px 7px;border-bottom:1px solid var(--ds-border)}
.ds-wcag{font-family:var(--ds-mono-font);font-size:10px;padding:1px 5px;border-radius:3px;background:rgba(0,0,0,.22);backdrop-filter:none}
.ds-swatch-meta{padding:7px 8px;font-size:12px;display:grid;gap:2px;overflow-wrap:anywhere}
.ds-swatch-meta strong{font-size:12px;font-weight:600}
.ds-swatch-meta small{font-family:var(--ds-mono-font);font-size:11px;color:var(--ds-muted)}
.ds-two-col{display:grid;grid-template-columns:1.15fr 1fr;gap:18px;align-items:start}
.ds-type-list{display:grid;gap:12px}
.ds-type-item{border:1px solid var(--ds-border);border-radius:var(--ds-radius);padding:12px 14px;background:var(--ds-surface);display:grid;gap:6px}
.ds-type-meta{display:flex;flex-wrap:wrap;gap:6px;font-family:var(--ds-mono-font);font-size:11px;color:var(--ds-muted)}
.ds-radii-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:10px}
.ds-radius-tile{border:1px solid var(--ds-border);padding:10px;background:var(--ds-surface);display:grid;gap:6px;place-items:center;text-align:center}
.ds-radius-box{width:46px;height:46px;border:2px solid var(--ds-accent);background:var(--ds-bg)}
.ds-spacing-list{display:grid;gap:8px}
.ds-spacing-row{display:grid;grid-template-columns:72px 58px 1fr;gap:10px;align-items:center;font-size:12px}
.ds-spacing-track{height:12px;background:var(--ds-surface);border:1px solid var(--ds-border);border-radius:var(--ds-radius);overflow:hidden;display:flex;align-items:center}
.ds-spacing-bar{height:100%;background:var(--ds-accent);min-width:2px}
.ds-comp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.ds-comp-card{border:1px solid var(--ds-border);border-radius:var(--ds-radius);padding:14px;background:var(--ds-surface);display:grid;gap:10px;align-content:start}
.ds-comp-preview{padding:12px;border:1px dashed var(--ds-border);border-radius:var(--ds-radius);background:var(--ds-bg);display:flex;align-items:center;justify-content:flex-start}
.ds-comp-props{display:grid;gap:3px;font-family:var(--ds-mono-font);font-size:11px;color:var(--ds-muted);overflow-wrap:anywhere}
.ds-footer{padding-top:4px;color:var(--ds-muted);font-size:12px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
/* Archetype 1: dark-immersive */
.ds[data-archetype=dark-immersive] .ds-hero{background:linear-gradient(155deg,var(--ds-surface),var(--ds-bg))}
.ds[data-archetype=dark-immersive] .ds-slice,.ds[data-archetype=dark-immersive] .ds-section{background:var(--ds-surface)}
.ds[data-archetype=dark-immersive] .ds-swatch,.ds[data-archetype=dark-immersive] .ds-type-item,.ds[data-archetype=dark-immersive] .ds-comp-card,.ds[data-archetype=dark-immersive] .ds-radius-tile{background:var(--ds-bg)}
/* Archetype 2: enterprise-grid */
.ds[data-archetype=enterprise-grid] .ds-hero,.ds[data-archetype=enterprise-grid] .ds-slice,.ds[data-archetype=enterprise-grid] .ds-section,.ds[data-archetype=enterprise-grid] .ds-swatch,.ds[data-archetype=enterprise-grid] .ds-type-item,.ds[data-archetype=enterprise-grid] .ds-comp-card{border-radius:0;box-shadow:none}
.ds[data-archetype=enterprise-grid] .ds-header{border-bottom-width:2px}
.ds[data-archetype=enterprise-grid] .ds-top{grid-template-columns:1fr 1.15fr}
/* Archetype 3: minimal-mono */
.ds[data-archetype=minimal-mono] .ds-hero{background:var(--ds-bg);border-width:1px;border-style:solid}
.ds[data-archetype=minimal-mono] .ds-header{font-family:var(--ds-mono-font)}
.ds[data-archetype=minimal-mono] .ds-section{border-left:0;border-right:0;border-radius:0;padding-left:0;padding-right:0}
/* Archetype 4: editorial-expressive */
.ds[data-archetype=editorial-expressive] .ds-hero{background:linear-gradient(125deg,var(--ds-surface) 0%,var(--ds-bg) 100%);box-shadow:0 12px 30px -22px rgba(15,23,42,.28)}
.ds[data-archetype=editorial-expressive] .ds-slice,.ds[data-archetype=editorial-expressive] .ds-section{box-shadow:0 8px 24px -20px rgba(15,23,42,.22)}
@media(max-width:860px){.ds{padding:16px}.ds-top,.ds-two-col{grid-template-columns:1fr}}`;

  return `const DESIGN_SYSTEM = /*DESIGN-SYSTEM-DATA-BEGIN*/${json(data)}/*DESIGN-SYSTEM-DATA-END*/;
function App() {
  const d = DESIGN_SYSTEM;
  const [tab, setTab] = React.useState('Overview');
  const [query, setQuery] = React.useState('');
  const [density, setDensity] = React.useState('Comfortable');
  const [saved, setSaved] = React.useState(false);
  const allRows = [
    { id: 'TOK-01', name: 'Workspace foundations', group: 'Colors', state: saved ? 'Synced' : 'Ready / 可用' },
    { id: 'TOK-02', name: 'Component guidelines', group: 'Components', state: 'Verified' },
    { id: 'TOK-03', name: '中文排版规范', group: 'Typography', state: 'Active' },
  ];
  const rows = allRows.filter((row) =>
    (row.name + ' ' + row.group + ' ' + row.id).toLowerCase().includes(query.toLowerCase()),
  );
  const maxSpacing = Math.max(1, ...d.spacingList.map((s) => s.px || 0));
  const tokens = {
    '--ds-bg': d.background,
    '--ds-surface': d.surface,
    '--ds-text': d.text,
    '--ds-muted': d.muted,
    '--ds-border': d.border,
    '--ds-accent': d.accent,
    '--ds-radius': d.radius,
    '--ds-unit': d.unit,
    '--ds-button-bg': d.buttonBackground,
    '--ds-button-text': d.buttonText,
    '--ds-button-radius': d.buttonRadius,
    '--ds-button-padding': d.buttonPadding,
    '--ds-display-size': d.displaySize,
    '--ds-display-weight': d.displayWeight,
    '--ds-line-height': d.lineHeight,
    '--ds-mono-font': d.monoFont || 'ui-monospace, monospace',
  };
  return (
    <main
      className="ds"
      data-style={d.style}
      data-archetype={d.archetype}
      data-density={density}
      style={{ ...tokens, fontFamily: d.font + ', system-ui, sans-serif', fontSize: d.bodySize }}
    >
      <style>{${json(css)}}</style>
      <div className="ds-inner" data-design-system-canvas>
        <header className="ds-header">
          <div className="ds-brand">
            <span className="ds-brand-dot" aria-hidden="true" />
            <strong>{d.name}</strong>
            <span className="ds-chip">{d.archetype}</span>
          </div>
          <nav data-design-system="components.navigation" role="tablist" aria-label="Board sections">
            {['Overview', 'Tokens', 'Components'].map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={tab === item}
                aria-current={tab === item ? 'page' : undefined}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </nav>
        </header>

        <div className="ds-top">
          <section className="ds-hero" data-design-system="typography.display">
            <div>
              <div className="ds-hero-kicker">
                {tab} · {Object.keys(d.colors).length} colors · {d.typographyList.length} type styles
              </div>
              <h1 style={{ fontFamily: d.displayFont + ', system-ui, sans-serif' }}>
                Clear decisions.
                <br />
                {d.name} system language.
              </h1>
              <p className="ds-sub">
                {d.description || 'Live token grammar rendered directly from DESIGN.md.'}
              </p>
            </div>
            <div>
              <div className="ds-actions">
                <button
                  type="button"
                  className="ds-button"
                  data-design-system={'components.' + d.primaryKey}
                  data-design-system-role="primary-button"
                  onClick={() => setSaved((v) => !v)}
                >
                  {saved ? 'Saved / 已保存' : 'Apply tokens / 应用规范'}
                </button>
                <button
                  type="button"
                  className="ds-button secondary"
                  data-design-system="components.secondaryButton"
                  onClick={() => {
                    setSaved(false);
                    setQuery('');
                  }}
                >
                  Reset
                </button>
                <button
                  type="button"
                  className="ds-button"
                  disabled
                  data-design-system={'components.' + d.primaryKey}
                  data-design-system-role="primary-button"
                >
                  Disabled
                </button>
              </div>
              <p className="ds-status" role="status" style={{ marginTop: 8 }}>
                {saved ? 'Tokens applied · 修改已保存。' : 'Interactive specimen · ' + tab}
              </p>
            </div>
          </section>

          <section className="ds-slice" data-design-system="components.table">
            <div className="ds-slice-bar">
              <strong style={{ fontSize: 13 }}>Live UI Slice / 真实界面切片</strong>
              <span className="ds-chip">{d.archetype === 'dark-immersive' ? '⌘K Ready' : density}</span>
            </div>
            <div className="ds-slice-controls">
              <label data-design-system="components.input">
                Filter tokens / 过滤项
                <input
                  aria-label="Search guidelines"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter rows..."
                />
              </label>
              <label data-design-system="components.select">
                Density
                <select value={density} onChange={(e) => setDensity(e.target.value)}>
                  <option value="Comfortable">Comfortable</option>
                  <option value="Compact">Compact</option>
                </select>
              </label>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Surface / Item</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="ds-mono">{row.id}</td>
                      <td>{row.name}</td>
                      <td>{row.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p className="ds-sub">No matching entries.</p>}
            </div>
          </section>
        </div>

        <section className="ds-section" data-design-system="colors">
          <div className="ds-section-head">
            <h2>Color Palette / 全量语义色板</h2>
            <span>{Object.keys(d.colors).length} tokens · WCAG 2.1</span>
          </div>
          <div className="ds-color-groups">
            {d.colorGroups.map((group) => (
              <div key={group.id}>
                <p className="ds-group-label">{group.label}</p>
                <div className="ds-swatches">
                  {group.items.map((swatch) => (
                    <div
                      className="ds-swatch"
                      key={swatch.key}
                      data-design-system={'colors.' + swatch.key}
                    >
                      <div
                        className="ds-swatch-fill"
                        style={{ background: swatch.value, color: swatch.onColor }}
                      >
                        <span className="ds-wcag">
                          {swatch.wcag} {swatch.contrast}
                        </span>
                      </div>
                      <div className="ds-swatch-meta">
                        <strong>{swatch.key}</strong>
                        <small>{swatch.value}</small>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="ds-two-col">
          <section className="ds-section" data-design-system="typography">
            <div className="ds-section-head">
              <h2>Typography / 字体与字阶</h2>
              <span>{d.typographyList.length} styles</span>
            </div>
            <div className="ds-type-list">
              {d.typographyList.map((item) => (
                <div
                  className="ds-type-item"
                  key={item.key}
                  data-design-system={'typography.' + item.key}
                >
                  <div
                    style={{
                      fontFamily: item.fontFamily,
                      fontSize:
                        item.fontSize ||
                        (item.key === 'display' ? '30px' : item.key === 'mono' ? '13px' : '15px'),
                      fontWeight: item.fontWeight || 400,
                      lineHeight: item.lineHeight || 1.35,
                      letterSpacing: item.letterSpacing || 'normal',
                    }}
                  >
                    {item.key === 'mono'
                      ? '0123456789 · const token = "DESIGN.md";'
                      : item.key === 'display'
                        ? 'Optical hierarchy · 清晰层级'
                        : 'Readable interface copy calibrated for scanning and clarity.'}
                  </div>
                  <div className="ds-type-meta">
                    <span>{item.key}</span>
                    <span>{item.fontFamily.split(',')[0]}</span>
                    {item.fontSize && <span>{item.fontSize}</span>}
                    {item.fontWeight !== undefined && <span>w{item.fontWeight}</span>}
                    {item.lineHeight !== undefined && <span>lh {String(item.lineHeight)}</span>}
                    {item.letterSpacing && <span>ls {item.letterSpacing}</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div style={{ display: 'grid', gap: 18 }}>
            {d.roundedList.length > 0 && (
              <section className="ds-section" data-design-system="rounded">
                <div className="ds-section-head">
                  <h2>Radii / 圆角几何</h2>
                  <span>{d.roundedList.length} tokens</span>
                </div>
                <div className="ds-radii-grid">
                  {d.roundedList.map((item) => (
                    <div
                      className="ds-radius-tile"
                      key={item.key}
                      data-design-system={'rounded.' + item.key}
                    >
                      <div className="ds-radius-box" style={{ borderRadius: item.value }} />
                      <strong style={{ fontSize: 12 }}>{item.key}</strong>
                      <span className="ds-mono" style={{ fontSize: 11, color: 'var(--ds-muted)' }}>
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {d.spacingList.length > 0 && (
              <section className="ds-section" data-design-system="spacing">
                <div className="ds-section-head">
                  <h2>Spacing / 间距标尺</h2>
                  <span>{d.spacingList.length} steps</span>
                </div>
                <div className="ds-spacing-list">
                  {d.spacingList.map((item) => (
                    <div
                      className="ds-spacing-row"
                      key={item.key}
                      data-design-system={'spacing.' + item.key}
                    >
                      <strong className="ds-mono">{item.key}</strong>
                      <span className="ds-mono" style={{ color: 'var(--ds-muted)' }}>
                        {item.value}
                      </span>
                      <div className="ds-spacing-track">
                        <div
                          className="ds-spacing-bar"
                          style={{
                            width:
                              Math.min(100, Math.max(2, Math.round((item.px / maxSpacing) * 100))) +
                              '%',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        {d.componentList.length > 0 && (
          <section className="ds-section" data-design-system="components">
            <div className="ds-section-head">
              <h2>Components / 组件规范实例</h2>
              <span>{d.componentList.length} entries</span>
            </div>
            <div className="ds-comp-grid">
              {d.componentList.map((comp) => {
                const bg = comp.resolved.backgroundColor || d.surface;
                const fg = comp.resolved.textColor || d.text;
                const rad = comp.resolved.rounded || d.radius;
                const pad = comp.resolved.padding || '10px 14px';
                const typo = comp.typography || {};
                const isButton = /button|btn/i.test(comp.key);
                return (
                  <div
                    className="ds-comp-card"
                    key={comp.key}
                    data-design-system={'components.' + comp.key}
                  >
                    <strong style={{ fontSize: 13 }}>{comp.key}</strong>
                    <div className="ds-comp-preview">
                      {isButton ? (
                        <button
                          type="button"
                          onClick={() => setSaved((v) => !v)}
                          style={{
                            background: bg,
                            color: fg,
                            borderRadius: rad,
                            padding: pad,
                            border: '1px solid ' + d.border,
                            fontFamily: typo.fontFamily || d.font,
                            fontSize: typo.fontSize || '13px',
                            fontWeight: typo.fontWeight || 500,
                            lineHeight: typo.lineHeight || 1.2,
                            letterSpacing: typo.letterSpacing || 'normal',
                          }}
                        >
                          {comp.key}
                        </button>
                      ) : (
                        <div
                          style={{
                            width: '100%',
                            background: bg,
                            color: fg,
                            borderRadius: rad,
                            padding: pad,
                            border: '1px solid ' + d.border,
                            fontFamily: typo.fontFamily || d.font,
                            fontSize: typo.fontSize || '13px',
                            fontWeight: typo.fontWeight || 400,
                            lineHeight: typo.lineHeight || 1.4,
                          }}
                        >
                          <strong style={{ display: 'block', marginBottom: 4 }}>{comp.key}</strong>
                          <span style={{ opacity: 0.78 }}>Resolved from DESIGN.md tokens</span>
                        </div>
                      )}
                    </div>
                    <div className="ds-comp-props">
                      {Object.entries(comp.resolved).map(([k, v]) => (
                        <span key={k}>
                          {k}: {v}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <footer className="ds-footer">
          <span>{d.name} · Design System Board</span>
          <span className="ds-mono">
            {d.archetype} · offline local specimen
          </span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
`;
}

/** Refresh only derived token data; preserve agent-authored components and layout. */
export function syncDesignSystemSample(raw: string, source: string): string {
  if (detectSampleMode(source) !== 'generated') return source;
  const existing = SAMPLE_DATA_MARKER.exec(source);
  if (!existing?.[1]) return source;
  try {
    const data = record(JSON.parse(existing[1]));
    const generated = generateDesignSystemSample(
      raw,
      typeof data['style'] === 'string' ? data['style'] : 'neutral',
    );
    const next = SAMPLE_DATA_MARKER.exec(generated)?.[0];
    return next ? source.replace(SAMPLE_DATA_MARKER, () => next) : source;
  } catch {
    return source;
  }
}
