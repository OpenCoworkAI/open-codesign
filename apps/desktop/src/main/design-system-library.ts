import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { mapTokensToDesignFields, type TokenImport } from '@open-codesign/core';
import type {
  CreateLibraryDesignSystemInput,
  DesignSystemImportExample,
  DesignSystemImportSummary,
  ImportDirectoryResult,
  LibraryDesignSystem,
  LibraryDesignSystemDetail,
  LibraryDesignSystemSampleMode,
} from '@open-codesign/shared';
import {
  parseDesignMd,
  serializeDesignMd,
  validateDesignMd,
} from '@open-codesign/shared/design-md';
import {
  defaultDesignMd,
  detectSampleMode,
  generateDesignSystemSample,
  syncDesignSystemSample,
} from './design-system-sample';
import { scanTokenSources, type TokenScan } from './design-system-tokens';

const VALIDATION_VERSION = 2;
const MAX_BUILTIN_CACHE_ENTRIES = 64;
const MAX_IMPORT_EXAMPLES = 20;
const MAX_IMPORT_EXAMPLE_CHARS = 160;

interface Validation {
  validationVersion?: number;
  fingerprint: string;
  issues: string[];
  warnings?: string[];
  thumbnail: string | null;
}
interface Metadata {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  source: LibraryDesignSystem['source'];
  sessionDesignId: string | null;
  validation?: Validation;
  importSummary?: DesignSystemImportSummary;
}
interface BuiltinBrandMetadata {
  name: string;
  url: string;
  description: string;
  category: string;
}

interface BuiltinBrandSpec {
  slug: string;
  name: string;
  category?: string;
  directory: string;
  designMdFile: string;
}

interface BuiltinSummaryCacheEntry {
  mtimeKey: string;
  description: string;
  sampleMode: LibraryDesignSystemSampleMode;
  freshIssues: string[];
  fullFingerprint?: string;
  fullFreshIssues?: string[];
}

const builtinSummaryCache = new Map<string, BuiltinSummaryCacheEntry>();

function setBuiltinCache(key: string, entry: BuiltinSummaryCacheEntry): void {
  if (builtinSummaryCache.size >= MAX_BUILTIN_CACHE_ENTRIES && !builtinSummaryCache.has(key)) {
    const oldest = builtinSummaryCache.keys().next().value;
    if (oldest !== undefined) builtinSummaryCache.delete(oldest);
  }
  builtinSummaryCache.set(key, entry);
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function truncateText(value: string, maxChars = MAX_IMPORT_EXAMPLE_CHARS): string {
  const normalized = value
    .replaceAll('\u0000', ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 1))}…`;
}

function sanitizeSystemName(raw: string, fallback = 'Codebase system'): string {
  const cleaned = raw
    .replaceAll('\u0000', ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  const candidate = cleaned.length > 0 ? cleaned.slice(0, 160).trim() : fallback;
  return title(candidate.length > 0 ? candidate : fallback);
}

function buildImportSummary(scan: TokenScan, mapped: TokenImport): DesignSystemImportSummary {
  const colorsCount = Object.keys(mapped.fields.colors ?? {}).length;
  const typographyCount = Object.keys(mapped.fields.typography ?? {}).length;
  const roundedCount = Object.keys(mapped.fields.rounded ?? {}).length;
  const spacingCount = Object.keys(mapped.fields.spacing ?? {}).length;
  const bodySectionsCount = mapped.sections.length;
  const totalExtracted =
    colorsCount + typographyCount + roundedCount + spacingCount + bodySectionsCount;

  const completenessWarnings: string[] = [];
  if (totalExtracted > 0) {
    if (colorsCount === 0) {
      completenessWarnings.push('No color tokens were extracted from this codebase.');
    }
    if (typographyCount === 0) {
      completenessWarnings.push('No typography tokens were extracted from this codebase.');
    }
  }

  const examples: DesignSystemImportExample[] = [];
  const pushExample = (
    kind: DesignSystemImportExample['kind'],
    label: string,
    detail: string,
  ): void => {
    if (examples.length >= MAX_IMPORT_EXAMPLES) return;
    examples.push({
      kind,
      label: truncateText(label),
      detail: truncateText(detail),
    });
  };

  for (const entry of mapped.report.clamped) {
    pushExample('clamped', `${entry.source}: ${entry.token}`, `${entry.original} -> ${entry.hex}`);
  }
  for (const entry of mapped.report.unsupported) {
    pushExample(
      'unsupported',
      `${entry.source}: ${entry.token}`,
      `${entry.reason}: ${entry.value}`,
    );
  }
  for (const entry of mapped.report.unresolved) {
    pushExample('unresolved', `${entry.source}: ${entry.token}`, `${entry.reason}: ${entry.value}`);
  }
  for (const entry of mapped.report.otherThemes) {
    pushExample('other-theme', `${entry.source}: ${entry.token}`, `${entry.block}: ${entry.value}`);
  }
  for (const entry of mapped.report.shadowed) {
    pushExample(
      'shadowed',
      `${entry.source}: ${entry.token}`,
      `Shadowed ${entry.path}; kept ${entry.kept.source}:${entry.kept.token}`,
    );
  }
  for (const skipped of scan.skipped) {
    pushExample('skipped', skipped.path, skipped.reason);
  }

  return {
    sourceKind: 'codebase',
    visitedFiles: scan.visitedFiles,
    matchedFiles: scan.sources.length,
    truncated: scan.truncated,
    extractedCounts: {
      colors: colorsCount,
      typography: typographyCount,
      rounded: roundedCount,
      spacing: spacingCount,
      bodySections: bodySectionsCount,
    },
    reportCounts: {
      clamped: mapped.report.clamped.length,
      unsupported: mapped.report.unsupported.length,
      unresolved: mapped.report.unresolved.length,
      otherThemes: mapped.report.otherThemes.length,
      shadowed: mapped.report.shadowed.length,
      skippedFiles: scan.skipped.length,
    },
    completenessWarnings,
    examples,
  };
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const FALLBACK_BRAND_ORDER = ['ibm', 'vercel', 'stripe'] as const;

const BUILTIN_BRAND_METADATA: Record<string, BuiltinBrandMetadata> = {
  ibm: {
    name: 'IBM',
    url: 'https://carbondesignsystem.com',
    description: 'Precise enterprise layouts / 精确紧凑的企业界面',
    category: 'Enterprise',
  },
  vercel: {
    name: 'Vercel',
    url: 'https://vercel.com/geist',
    description: 'Minimal monochrome surfaces / 克制的黑白界面',
    category: 'Dev Tools',
  },
  stripe: {
    name: 'Stripe',
    url: 'https://stripe.com',
    description: 'Expressive typography and surfaces / 富有表现力的排版与层次',
    category: 'Fintech',
  },
  linear: {
    name: 'Linear',
    url: 'https://linear.app',
    description: 'Keyboard-first dark slate interfaces / 键盘优先的深色石板界面',
    category: 'Productivity',
  },
  figma: {
    name: 'Figma',
    url: 'https://figma.com',
    description: 'Playful color accents with clean tool chrome / 鲜明色彩与克制工具栏',
    category: 'Design Tools',
  },
  notion: {
    name: 'Notion',
    url: 'https://notion.so',
    description: 'Warm paper-like document surfaces / 温暖纸质感的文档界面',
    category: 'Productivity',
  },
  apple: {
    name: 'Apple',
    url: 'https://apple.com',
    description: 'Generous whitespace and optical display type / 充裕留白与精致大字排版',
    category: 'Consumer',
  },
  airbnb: {
    name: 'Airbnb',
    url: 'https://airbnb.com',
    description: 'Warm hospitality grids and tactile coral accents / 温暖旅居网格与珊瑚红强调',
    category: 'Consumer',
  },
  spotify: {
    name: 'Spotify',
    url: 'https://spotify.com',
    description: 'Bold dark media canvas with vibrant green accents / 深色媒体画布与鲜亮绿强调',
    category: 'Media',
  },
  cursor: {
    name: 'Cursor',
    url: 'https://cursor.com',
    description: 'Pure-black monochrome editorial developer chrome / 纯黑单色编辑感开发界面',
    category: 'Dev Tools',
  },
  supabase: {
    name: 'Supabase',
    url: 'https://supabase.com',
    description: 'Warm dark developer console with mint accents / 暖深色开发者台与薄荷绿强调',
    category: 'Dev Tools',
  },
  posthog: {
    name: 'PostHog',
    url: 'https://posthog.com',
    description: 'Cream paper surfaces with crisp neo-brutalist borders / 米白纸面与硬朗新粗野边框',
    category: 'Dev Tools',
  },
  framer: {
    name: 'Framer',
    url: 'https://framer.com',
    description: 'Oversized display type with crisp bright-blue accents / 醒目大字排版与明亮蓝强调',
    category: 'Design Tools',
  },
  runwayml: {
    name: 'Runway',
    url: 'https://runwayml.com',
    description: 'Minimal cinema-black creative studio aesthetic / 极简暗黑影像工作室风格',
    category: 'AI',
  },
  mistral: {
    name: 'Mistral',
    url: 'https://mistral.ai',
    description: 'Warm editorial cream paired with flame-orange accents / 暖色编辑米白与烈焰橙强调',
    category: 'AI',
  },
  elevenlabs: {
    name: 'ElevenLabs',
    url: 'https://elevenlabs.io',
    description: 'Monochrome editorial layout built for audio clarity / 单色编辑感与清晰音频层次',
    category: 'AI',
  },
  coinbase: {
    name: 'Coinbase',
    url: 'https://coinbase.com',
    description: 'Clean institutional finance with confident royal blue / 稳健金融界面与皇家蓝强调',
    category: 'Fintech',
  },
  revolut: {
    name: 'Revolut',
    url: 'https://revolut.com',
    description: 'Crisp modern neobank surfaces and bold display type / 现代数字银行与醒目数字排版',
    category: 'Fintech',
  },
  nike: {
    name: 'Nike',
    url: 'https://nike.com',
    description: 'Sharp editorial sportswear grids and bold headlines / 利落运动杂志网格与粗体标题',
    category: 'Retail',
  },
  ferrari: {
    name: 'Ferrari',
    url: 'https://ferrari.com',
    description:
      'Cinematic black surfaces with restrained racing red / 电影感纯黑画布与克制法拉利红',
    category: 'Luxury',
  },
  spacex: {
    name: 'SpaceX',
    url: 'https://spacex.com',
    description: 'Stark mission-control dark canvas and spare chrome / 极简任务控制暗黑界面',
    category: 'Tech',
  },
  starbucks: {
    name: 'Starbucks',
    url: 'https://starbucks.com',
    description: 'Heritage house green warmed by ivory editorial bands / 经典深绿与象牙白柔和层次',
    category: 'Retail',
  },
  shopify: {
    name: 'Shopify',
    url: 'https://shopify.com',
    description: 'Calm commerce-focused surfaces with merchant green / 沉稳电商后台与标志性绿强调',
    category: 'E-commerce',
  },
  raycast: {
    name: 'Raycast',
    url: 'https://raycast.com',
    description:
      'Polished dark command-palette aesthetic with coral red / 精致暗黑命令面板与珊瑚红强调',
    category: 'Productivity',
  },
  'cal-com': {
    name: 'Cal.com',
    url: 'https://cal.com',
    description:
      'Calm monochrome scheduling UI with geometric headings / 克制单色日程界面与几何标题',
    category: 'SaaS',
  },
};
const MAX_BYTES = 4 * 1024 * 1024;

function isWithinDir(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function fallbackBrandRank(slug: string): number {
  const index = FALLBACK_BRAND_ORDER.indexOf(slug as (typeof FALLBACK_BRAND_ORDER)[number]);
  return index === -1 ? FALLBACK_BRAND_ORDER.length : index;
}

function frontmatterDescription(raw: string): string | undefined {
  try {
    const desc = parseDesignMd(raw).frontmatter['description'];
    return typeof desc === 'string' && desc.trim() ? desc.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Reject junctions as well as final-file symlinks before any read/write/delete. */
async function safePath(file: string): Promise<void> {
  const absolute = path.resolve(file);
  let current = path.parse(absolute).root;
  for (const segment of absolute.slice(current.length).split(path.sep)) {
    current = path.join(current, segment);
    const entry = await lstat(current).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (entry?.isSymbolicLink()) throw new Error(`Symbolic links are not supported: ${current}`);
  }
}
function title(value: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 160 ||
    /[\r\n]/.test(value) ||
    value.includes('\u0000')
  )
    throw new Error('Name must contain 1–160 characters');
  return value.trim();
}
function safeDecodeUriComponent(value: string): string {
  return value.replace(/(?:%[0-9a-f]{2})+/gi, (sequence) => {
    try {
      return decodeURIComponent(sequence);
    } catch {
      // Decode any valid single-byte ASCII escapes inside an invalid UTF-8 run
      // so traversal or scheme smuggling cannot hide behind malformed bytes.
      return sequence.replace(/%[0-9a-f]{2}/gi, (pair) => {
        try {
          return decodeURIComponent(pair);
        } catch {
          return pair;
        }
      });
    }
  });
}

function isExternalOrAbsoluteAssetRef(ref: string): boolean {
  return (
    path.isAbsolute(ref) ||
    ref.startsWith('/') ||
    ref.startsWith('\\') ||
    /^[a-z][\w+.-]*:/i.test(ref)
  );
}

function assets(raw: string): string[] {
  const refs = [
    ...raw.matchAll(
      /!?\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|(?:src|href)\s*=\s*["']([^"']+)["']|url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/gi,
    ),
  ];
  const found = new Set<string>();
  for (const match of refs) {
    const rawRef = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!rawRef || /^(?:https?:|data:|blob:|#)/i.test(rawRef)) continue;
    if (isExternalOrAbsoluteAssetRef(rawRef)) {
      throw new Error(`External local asset path: ${rawRef}`);
    }
    const ref = safeDecodeUriComponent(rawRef);
    if (isExternalOrAbsoluteAssetRef(ref)) {
      throw new Error(`External local asset path: ${ref}`);
    }
    const clean = ref.split(/[?#]/)[0]?.replaceAll('\\', '/') ?? '';
    if (clean.startsWith('/')) {
      throw new Error(`External local asset path: ${ref}`);
    }
    const segments = clean.split('/').filter((s) => s !== '.');
    if (
      segments.some((s) => s === '..' || s.startsWith('.')) ||
      segments.some((s) => s.includes(':') || s.includes('\u0000'))
    )
      throw new Error(`Unsafe resource path: ${ref}`);
    if (/\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|css)$/i.test(clean))
      found.add(segments.join('/'));
  }
  if (found.size > 64) throw new Error('Too many referenced resources');
  return [...found];
}
async function boundedRead(file: string): Promise<Buffer> {
  await safePath(file);
  const info = await lstat(file);
  if (!info.isFile() || info.size > MAX_BYTES)
    throw new Error(`Missing or oversized resource: ${path.basename(file)}`);
  return readFile(file);
}

async function sampleResources(directory: string, source: string): Promise<string[]> {
  const result = new Set(assets(source));
  async function walk(dir: string, depth: number): Promise<void> {
    await safePath(dir);
    if (depth > 6) throw new Error('Sample resource directory is too deep');
    const entries = await readdir(dir, { withFileTypes: true }).catch(
      (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return [];
        throw err;
      },
    );
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      await safePath(file);
      if (entry.isDirectory()) await walk(file, depth + 1);
      else if (/\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|css)$/i.test(entry.name))
        result.add(path.relative(directory, file).replaceAll('\\', '/'));
      if (result.size > 64) throw new Error('Too many sample resources');
    }
  }
  for (const folder of ['assets', 'fonts', 'images']) await walk(path.join(directory, folder), 0);
  return [...result];
}
async function copyData(source: string, destination: string, files: string[]): Promise<void> {
  await safePath(source);
  await safePath(destination);
  const planned = [];
  for (const relative of files) {
    const from = path.join(source, relative);
    const to = path.join(destination, relative);
    const bytes = await boundedRead(from);
    await safePath(to);
    const existing = await lstat(to).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (existing) throw new Error(`Refusing to overwrite existing file: ${relative}`);
    planned.push({ bytes, to });
  }
  const created: string[] = [];
  try {
    for (const entry of planned) {
      await safePath(entry.to);
      await mkdir(path.dirname(entry.to), { recursive: true });
      await writeFile(entry.to, entry.bytes, { flag: 'wx' });
      created.push(entry.to);
    }
  } catch (err) {
    for (const file of created.reverse()) await rm(file, { force: true });
    throw err;
  }
}

export class DesignSystemLibrary {
  readonly root: string;
  readonly builtinRoot: string;
  constructor(options: { root: string; builtinRoot: string }) {
    this.root = path.resolve(options.root);
    this.builtinRoot = path.resolve(options.builtinRoot);
  }
  private directory(id: string): string {
    if (!/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(id)) throw new Error('Invalid design system id');
    return path.join(this.root, id);
  }
  private async save(directory: string, metadata: Metadata): Promise<void> {
    await safePath(directory);
    await safePath(path.join(directory, 'system.json'));
    const temp = path.join(directory, `.system-${randomUUID()}.tmp`);
    await writeFile(temp, `${JSON.stringify(metadata, null, 2)}\n`, { flag: 'wx' });
    await rename(temp, path.join(directory, 'system.json'));
  }
  private async resolveBuiltins(): Promise<BuiltinBrandSpec[]> {
    await safePath(this.builtinRoot);
    const manifestPath = path.join(this.builtinRoot, 'manifest.json');
    try {
      const raw = (await boundedRead(manifestPath)).toString('utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as { brands?: unknown }).brands)
      ) {
        const specs: BuiltinBrandSpec[] = [];
        const seen = new Set<string>();
        for (const entry of (parsed as { brands: unknown[] }).brands) {
          if (typeof entry !== 'object' || entry === null) continue;
          const record = entry as Record<string, unknown>;
          const slug = typeof record['slug'] === 'string' ? record['slug'].trim() : '';
          const relPath = typeof record['path'] === 'string' ? record['path'].trim() : '';
          if (!SLUG_RE.test(slug) || seen.has(slug) || !relPath) continue;
          const fullPath = path.resolve(this.builtinRoot, relPath);
          if (!isWithinDir(this.builtinRoot, fullPath) || path.basename(fullPath) !== 'DESIGN.md')
            continue;
          const directory = path.dirname(fullPath);
          if (!isWithinDir(this.builtinRoot, directory)) continue;
          const meta = BUILTIN_BRAND_METADATA[slug];
          const name =
            typeof record['name'] === 'string' && record['name'].trim()
              ? record['name'].trim()
              : (meta?.name ?? slug);
          const category =
            typeof record['category'] === 'string' && record['category'].trim()
              ? record['category'].trim()
              : meta?.category;
          seen.add(slug);
          specs.push({
            slug,
            name,
            ...(category ? { category } : {}),
            directory,
            designMdFile: path.basename(fullPath),
          });
        }
        return specs;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }

    const entries = await readdir(this.builtinRoot, { withFileTypes: true }).catch(
      (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return [];
        throw err;
      },
    );
    const slugs = entries
      .filter((entry) => entry.isDirectory() && SLUG_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => {
        const rankDiff = fallbackBrandRank(a) - fallbackBrandRank(b);
        return rankDiff !== 0 ? rankDiff : a.localeCompare(b);
      });
    return slugs.map((slug) => {
      const meta = BUILTIN_BRAND_METADATA[slug];
      return {
        slug,
        name: meta?.name ?? slug,
        ...(meta?.category ? { category: meta.category } : {}),
        directory: path.join(this.builtinRoot, slug),
        designMdFile: 'DESIGN.md',
      };
    });
  }
  private builtinMetadata(spec: BuiltinBrandSpec, description: string): Metadata {
    const brandMeta = BUILTIN_BRAND_METADATA[spec.slug];
    return {
      schemaVersion: 1,
      id: `builtin:${spec.slug}`,
      name: spec.name,
      description,
      source: {
        name: `${spec.slug} reference · Not affiliated / 非官方`,
        ...(brandMeta?.url ? { url: brandMeta.url } : {}),
        license: 'MIT — VoltAgent/awesome-design-md reference',
      },
      sessionDesignId: null,
    };
  }
  private async readBuiltinValidation(slug: string): Promise<Validation | undefined> {
    try {
      return JSON.parse(
        (await boundedRead(path.join(this.root, `.builtin-${slug}.json`))).toString('utf8'),
      ) as Validation;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }
  private async loadBuiltinSummary(spec: BuiltinBrandSpec): Promise<LibraryDesignSystem> {
    const id = `builtin:${spec.slug}`;
    await safePath(spec.directory);
    const validation = await this.readBuiltinValidation(spec.slug);
    const designMdPath = path.join(spec.directory, spec.designMdFile);
    const appPath = path.join(spec.directory, 'App.jsx');
    const designStat = await lstat(designMdPath).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    const appStat = await lstat(appPath).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (designStat?.isSymbolicLink() || appStat?.isSymbolicLink()) {
      return (await this.readSystemState(id, spec)).detail.system;
    }

    const mtimeKey = `${designStat?.mtimeMs ?? -1}:${designStat?.size ?? -1}|${appStat?.mtimeMs ?? -1}:${appStat?.size ?? -1}`;
    const cacheKey = `${this.builtinRoot}::${spec.slug}`;
    const cached = builtinSummaryCache.get(cacheKey);
    const cacheHit = cached?.mtimeKey === mtimeKey ? cached : undefined;

    if (validation) {
      if (
        cacheHit &&
        cacheHit.fullFingerprint !== undefined &&
        cacheHit.fullFreshIssues !== undefined
      ) {
        const current =
          validation.validationVersion === VALIDATION_VERSION &&
          validation.fingerprint === cacheHit.fullFingerprint;
        const issues = dedupeStrings([
          ...cacheHit.fullFreshIssues,
          ...(current ? validation.issues : []),
        ]);
        const warnings = current ? dedupeStrings(validation.warnings ?? []) : [];
        const metadata = this.builtinMetadata(spec, cacheHit.description);
        return {
          schemaVersion: 1,
          id,
          name: metadata.name,
          description: metadata.description,
          ...(spec.category ? { category: spec.category } : {}),
          builtin: true,
          status: issues.length === 0 ? 'ready' : 'draft',
          source: metadata.source,
          sessionDesignId: null,
          workspacePath: spec.directory,
          thumbnail: current ? (validation.thumbnail ?? null) : null,
          issues,
          warnings,
          sampleMode: cacheHit.sampleMode,
        };
      }
      const state = await this.readSystemState(id, spec);
      setBuiltinCache(cacheKey, {
        mtimeKey,
        description: state.detail.system.description,
        sampleMode: state.detail.system.sampleMode ?? 'generated',
        freshIssues: state.freshIssues,
        fullFingerprint: state.detail.fingerprint,
        fullFreshIssues: state.freshIssues,
      });
      return state.detail.system;
    }

    if (cacheHit) {
      const metadata = this.builtinMetadata(spec, cacheHit.description);
      return {
        schemaVersion: 1,
        id,
        name: metadata.name,
        description: metadata.description,
        ...(spec.category ? { category: spec.category } : {}),
        builtin: true,
        status: cacheHit.freshIssues.length === 0 ? 'ready' : 'draft',
        source: metadata.source,
        sessionDesignId: null,
        workspacePath: spec.directory,
        thumbnail: null,
        issues: [...cacheHit.freshIssues],
        warnings: [],
        sampleMode: cacheHit.sampleMode,
      };
    }

    const fileIssues: string[] = [];
    let designMd = '';
    try {
      designMd = (await boundedRead(designMdPath)).toString('utf8');
    } catch (error) {
      fileIssues.push(
        `${spec.designMdFile}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    let sampleMode: LibraryDesignSystemSampleMode = 'generated';
    if (appStat) {
      if (!appStat.isFile() || appStat.size > MAX_BYTES) {
        fileIssues.push('App.jsx: Missing or oversized resource: App.jsx');
      } else {
        sampleMode = 'custom';
      }
    }

    try {
      for (const resource of assets(designMd)) {
        const resPath = path.join(spec.directory, resource);
        try {
          await safePath(resPath);
          const info = await lstat(resPath);
          if (!info.isFile() || info.size > MAX_BYTES) {
            fileIssues.push(
              `${resource}: Missing or oversized resource: ${path.basename(resPath)}`,
            );
          }
        } catch (error) {
          fileIssues.push(`${resource}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error) {
      fileIssues.push(error instanceof Error ? error.message : String(error));
    }

    const brandMeta = BUILTIN_BRAND_METADATA[spec.slug];
    const description =
      brandMeta?.description ?? frontmatterDescription(designMd) ?? `${spec.name} design reference`;
    const schemaIssues = validateDesignMd(designMd)
      .filter((f) => f.severity === 'error')
      .map((f) => `${f.path}: ${f.message}`);
    const freshIssues = dedupeStrings([...fileIssues, ...schemaIssues]);
    setBuiltinCache(cacheKey, {
      mtimeKey,
      description,
      sampleMode,
      freshIssues,
    });
    const metadata = this.builtinMetadata(spec, description);
    return {
      schemaVersion: 1,
      id,
      name: metadata.name,
      description: metadata.description,
      ...(spec.category ? { category: spec.category } : {}),
      builtin: true,
      status: freshIssues.length === 0 ? 'ready' : 'draft',
      source: metadata.source,
      sessionDesignId: null,
      workspacePath: spec.directory,
      thumbnail: null,
      issues: freshIssues,
      warnings: [],
      sampleMode,
    };
  }
  async list(): Promise<LibraryDesignSystem[]> {
    const builtins = await this.resolveBuiltins();
    const result: LibraryDesignSystem[] = await Promise.all(
      builtins.map((spec) => this.loadBuiltinSummary(spec)),
    );
    await safePath(this.root);
    const entries = await readdir(this.root, { withFileTypes: true }).catch(
      (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return [];
        throw err;
      },
    );
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      try {
        result.push((await this.get(entry.name)).system);
      } catch {
        /* A damaged entry must not hide the rest of the library. */
      }
    }
    return result;
  }
  async get(id: string): Promise<LibraryDesignSystemDetail> {
    return (await this.inspectValidationBase(id)).detail;
  }
  async inspectValidationBase(id: string): Promise<{
    detail: LibraryDesignSystemDetail;
    fileIssues: string[];
    schemaIssues: string[];
    freshIssues: string[];
  }> {
    if (id.startsWith('builtin:')) {
      const slug = id.slice('builtin:'.length);
      const builtins = await this.resolveBuiltins();
      const spec = builtins.find((entry) => entry.slug === slug);
      if (!spec) throw new Error('Unknown built-in system');
      return this.readSystemState(id, spec);
    }
    return this.readSystemState(id, null);
  }
  private async readSystemState(
    id: string,
    builtinSpec: BuiltinBrandSpec | null,
  ): Promise<{
    detail: LibraryDesignSystemDetail;
    fileIssues: string[];
    schemaIssues: string[];
    freshIssues: string[];
  }> {
    const slug = builtinSpec?.slug;
    const directory = builtinSpec ? builtinSpec.directory : this.directory(id);
    await safePath(directory);
    const fileIssues: string[] = [];
    const readSource = async (name: string, fallback: string): Promise<string> => {
      try {
        return (await boundedRead(path.join(directory, name))).toString('utf8');
      } catch (error) {
        fileIssues.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        return fallback;
      }
    };
    const designMd = await readSource(builtinSpec?.designMdFile ?? 'DESIGN.md', '');
    const brandMeta = slug ? BUILTIN_BRAND_METADATA[slug] : undefined;
    const metadata: Metadata = builtinSpec
      ? this.builtinMetadata(
          builtinSpec,
          brandMeta?.description ??
            frontmatterDescription(designMd) ??
            `${builtinSpec.name} design reference`,
        )
      : (JSON.parse(
          (await boundedRead(path.join(directory, 'system.json'))).toString('utf8'),
        ) as Metadata);
    if (slug) {
      const builtinValidation = await this.readBuiltinValidation(slug);
      if (builtinValidation) metadata.validation = builtinValidation;
    }
    if (metadata.schemaVersion !== 1 || metadata.id !== id)
      throw new Error('Invalid system metadata');

    let previewSource: string;
    let sampleMode: LibraryDesignSystemSampleMode;
    if (slug) {
      try {
        previewSource = (await boundedRead(path.join(directory, 'App.jsx'))).toString('utf8');
        sampleMode = 'custom';
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          fileIssues.push(`App.jsx: ${error instanceof Error ? error.message : String(error)}`);
        }
        previewSource = generateDesignSystemSample(designMd, slug);
        sampleMode = 'generated';
      }
    } else {
      previewSource = await readSource('App.jsx', generateDesignSystemSample(designMd));
      sampleMode = detectSampleMode(previewSource);
    }
    const hash = createHash('sha256').update(designMd).update('\0').update(previewSource);
    try {
      const resources = new Set([
        ...assets(designMd),
        ...(await sampleResources(directory, previewSource)),
      ]);
      for (const resource of resources) {
        try {
          hash.update(resource).update(await boundedRead(path.join(directory, resource)));
        } catch (error) {
          fileIssues.push(`${resource}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error) {
      fileIssues.push(error instanceof Error ? error.message : String(error));
    }
    const fingerprint = hash.digest('hex');
    const schemaIssues = validateDesignMd(designMd)
      .filter((f) => f.severity === 'error')
      .map((f) => `${f.path}: ${f.message}`);
    const freshIssues = dedupeStrings([...fileIssues, ...schemaIssues]);
    const current =
      metadata.validation?.validationVersion === VALIDATION_VERSION &&
      metadata.validation.fingerprint === fingerprint;
    const cachedIssues = current ? (metadata.validation?.issues ?? []) : [];
    const issues = dedupeStrings([...freshIssues, ...cachedIssues]);
    const warnings = current ? dedupeStrings(metadata.validation?.warnings ?? []) : [];
    return {
      fileIssues: dedupeStrings(fileIssues),
      schemaIssues: dedupeStrings(schemaIssues),
      freshIssues,
      detail: {
        designMd,
        previewSource,
        fingerprint,
        system: {
          schemaVersion: 1,
          id,
          name: metadata.name,
          description: metadata.description,
          ...(builtinSpec?.category ? { category: builtinSpec.category } : {}),
          builtin: Boolean(slug),
          status: (slug || current) && issues.length === 0 ? 'ready' : 'draft',
          source: metadata.source,
          sessionDesignId: metadata.sessionDesignId,
          workspacePath: directory,
          thumbnail: current ? (metadata.validation?.thumbnail ?? null) : null,
          issues,
          warnings,
          sampleMode,
          ...(metadata.importSummary ? { importSummary: metadata.importSummary } : {}),
        },
      },
    };
  }
  async create(input: CreateLibraryDesignSystemInput): Promise<LibraryDesignSystemDetail> {
    const name = title(input.name);
    const id = randomUUID();
    const directory = this.directory(id);
    await safePath(this.root);
    await mkdir(directory, { recursive: true });
    const md = defaultDesignMd(name);
    await writeFile(path.join(directory, 'DESIGN.md'), md, { flag: 'wx' });
    await writeFile(path.join(directory, 'App.jsx'), generateDesignSystemSample(md), {
      flag: 'wx',
    });
    await this.save(directory, {
      schemaVersion: 1,
      id,
      name,
      description: input.description?.slice(0, 2000) ?? '',
      source: { name: 'User authored / 用户创建' },
      sessionDesignId: null,
    });
    return this.get(id);
  }
  async update(
    id: string,
    patch: { name?: string; description?: string; sessionDesignId?: string | null },
  ): Promise<LibraryDesignSystemDetail> {
    const directory = this.directory(id);
    await safePath(directory);
    const metadata = JSON.parse(
      (await boundedRead(path.join(directory, 'system.json'))).toString('utf8'),
    ) as Metadata;
    if (patch.name !== undefined) metadata.name = title(patch.name);
    if (patch.description !== undefined) metadata.description = patch.description.slice(0, 2000);
    if (patch.sessionDesignId !== undefined) metadata.sessionDesignId = patch.sessionDesignId;
    await this.save(directory, metadata);
    return this.get(id);
  }
  async fork(id: string, name?: string): Promise<LibraryDesignSystemDetail> {
    const original = await this.get(id);
    const created = await this.create({
      name: name ?? `${original.system.name} copy`,
      description: original.system.description,
    });
    const directory = created.system.workspacePath;
    try {
      await copyData(original.system.workspacePath, directory, [
        ...new Set([
          ...assets(original.designMd),
          ...(await sampleResources(original.system.workspacePath, original.previewSource)),
        ]),
      ]);
      await writeFile(path.join(directory, 'DESIGN.md'), original.designMd);
      await writeFile(path.join(directory, 'App.jsx'), original.previewSource);
      await this.save(directory, {
        schemaVersion: 1,
        id: created.system.id,
        name: created.system.name,
        description: original.system.description,
        source: { ...original.system.source, systemId: id },
        sessionDesignId: null,
      });
      return await this.get(created.system.id);
    } catch (err) {
      await this.remove(created.system.id);
      throw err;
    }
  }
  async importFile(
    file: string,
    name = path.basename(path.dirname(file)),
  ): Promise<LibraryDesignSystemDetail> {
    if (!/\.md$/i.test(file)) throw new Error('Select a DESIGN.md file');
    const raw = (await boundedRead(file)).toString('utf8');
    const resources = assets(raw);
    for (const resource of resources) await boundedRead(path.join(path.dirname(file), resource));
    const created = await this.create({
      name: title(name),
      description: 'Imported DESIGN.md / 导入的设计规范',
    });
    try {
      await copyData(path.dirname(file), created.system.workspacePath, resources);
      await writeFile(path.join(created.system.workspacePath, 'DESIGN.md'), raw);
      await writeFile(
        path.join(created.system.workspacePath, 'App.jsx'),
        generateDesignSystemSample(raw),
      );
      await this.save(created.system.workspacePath, {
        schemaVersion: 1,
        id: created.system.id,
        name: created.system.name,
        description: created.system.description,
        source: { name: path.basename(file) },
        sessionDesignId: null,
      });
      return await this.get(created.system.id);
    } catch (err) {
      await this.remove(created.system.id);
      throw err;
    }
  }
  async importDirectory(rootPath: string, name?: string): Promise<ImportDirectoryResult> {
    const resolvedRoot = path.resolve(rootPath);
    await safePath(resolvedRoot);
    const rootStat = await lstat(resolvedRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new Error('Select a valid codebase directory');
    }
    const directoryName = path.basename(resolvedRoot) || 'codebase';
    const scan = await scanTokenSources(resolvedRoot);
    const mapped = mapTokensToDesignFields(scan.sources);
    const summary = buildImportSummary(scan, mapped);
    const totalExtracted =
      summary.extractedCounts.colors +
      summary.extractedCounts.typography +
      summary.extractedCounts.rounded +
      summary.extractedCounts.spacing +
      summary.extractedCounts.bodySections;
    if (totalExtracted === 0) {
      return {
        status: 'empty',
        directoryName,
        analysisToken: '',
        summary,
      };
    }

    const systemName = sanitizeSystemName(name ?? directoryName, 'Codebase system');
    const description = `Imported from ${directoryName} codebase`;
    const designMd = serializeDesignMd({
      frontmatter: {
        version: 'alpha',
        name: systemName,
        description,
        ...mapped.fields,
      },
      sections: mapped.sections,
    });
    const sample = generateDesignSystemSample(designMd);
    const id = randomUUID();
    const metadata: Metadata = {
      schemaVersion: 1,
      id,
      name: systemName,
      description,
      source: { name: `Codebase: ${directoryName}` },
      sessionDesignId: null,
      importSummary: summary,
    };

    if (
      Buffer.byteLength(designMd, 'utf8') > MAX_BYTES ||
      Buffer.byteLength(sample, 'utf8') > MAX_BYTES ||
      Buffer.byteLength(JSON.stringify(metadata), 'utf8') > MAX_BYTES
    ) {
      throw new Error('Imported codebase design system exceeds size limit');
    }

    const directory = this.directory(id);
    await safePath(this.root);
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(path.join(directory, 'DESIGN.md'), designMd, { flag: 'wx' });
      await writeFile(path.join(directory, 'App.jsx'), sample, { flag: 'wx' });
      await this.save(directory, metadata);
      const detail = await this.get(id);
      return { status: 'imported', detail, summary };
    } catch (err) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }
  async resetSample(id: string, expectedFingerprint: string): Promise<LibraryDesignSystemDetail> {
    if (id.startsWith('builtin:')) {
      throw new Error('Built-in design systems cannot be reset');
    }
    const detail = await this.get(id);
    if (detail.fingerprint !== expectedFingerprint) {
      throw new Error('System changed before resetting sample; retry');
    }
    const directory = this.directory(id);
    const appFile = path.join(directory, 'App.jsx');
    await safePath(appFile);
    const regenerated = generateDesignSystemSample(detail.designMd);
    await writeFile(appFile, regenerated, 'utf8');
    const metadata = JSON.parse(
      (await boundedRead(path.join(directory, 'system.json'))).toString('utf8'),
    ) as Metadata;
    delete metadata.validation;
    await this.save(directory, metadata);
    return this.get(id);
  }
  async recordValidation(
    id: string,
    fingerprint: string,
    issues: string[],
    thumbnail: string | null = null,
    warnings: string[] = [],
  ): Promise<LibraryDesignSystem> {
    const detail = await this.get(id);
    if (detail.fingerprint !== fingerprint)
      throw new Error('System changed during validation; retry');
    const validation: Validation = {
      validationVersion: VALIDATION_VERSION,
      fingerprint,
      issues: dedupeStrings(issues),
      warnings: dedupeStrings(warnings),
      thumbnail,
    };
    if (detail.system.builtin) {
      await safePath(this.root);
      await mkdir(this.root, { recursive: true });
      const cache = path.join(this.root, `.builtin-${id.slice('builtin:'.length)}.json`);
      await safePath(cache);
      await writeFile(cache, JSON.stringify(validation), 'utf8');
      return (await this.get(id)).system;
    }
    const directory = this.directory(id);
    const metadata = JSON.parse(
      (await boundedRead(path.join(directory, 'system.json'))).toString('utf8'),
    ) as Metadata;
    metadata.validation = validation;
    await this.save(directory, metadata);
    return (await this.get(id)).system;
  }
  async syncPreview(id: string): Promise<LibraryDesignSystemDetail> {
    const detail = await this.get(id);
    if (
      detail.system.builtin ||
      validateDesignMd(detail.designMd).some((f) => f.severity === 'error')
    )
      return detail;
    const synced = syncDesignSystemSample(detail.designMd, detail.previewSource);
    if (synced !== detail.previewSource) {
      const file = path.join(detail.system.workspacePath, 'App.jsx');
      await safePath(file);
      if ((await boundedRead(file)).toString('utf8') !== detail.previewSource)
        throw new Error('Sample changed while updating tokens; retry');
      await writeFile(file, synced, 'utf8');
    }
    return this.get(id);
  }
  async apply(id: string, destination: string): Promise<void> {
    const detail = await this.get(id);
    if (detail.system.status !== 'ready')
      throw new Error('Validate and repair this design system before using it');
    await copyData(detail.system.workspacePath, destination, [
      'DESIGN.md',
      ...assets(detail.designMd),
    ]);
  }
  async remove(id: string): Promise<void> {
    const directory = this.directory(id);
    await safePath(directory);
    await rm(directory, { recursive: true, force: true });
  }
}
