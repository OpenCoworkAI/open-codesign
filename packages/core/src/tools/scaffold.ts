import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import { normalizeLegacyEditmodeBlock } from '@open-codesign/shared';
import { withWorkspaceFileWriter } from '@open-codesign/shared/workspace-file-lock';
import { Type } from '@sinclair/typebox';

/**
 * `scaffold` tool. Copies a prebuilt starter file from the user-visible
 * templates tree (`<userData>/templates/scaffolds/`) into the current
 * workspace. The templates directory is seeded from the app bundle and upgraded
 * by adding missing files only, so user edits to existing files persist across
 * launches.
 *
 * All filesystem paths come from `getScaffoldsRoot()` — no package-relative
 * resolution, no `import.meta.url`. That keeps the tool working after
 * electron-vite bundles `packages/core` into a single file, and lets tests
 * seed a tmpdir without touching the user's real templates.
 */

export interface ScaffoldManifestEntry {
  description: string;
  path: string;
  category?: string | undefined;
  aliases?: string[] | undefined;
  license: string;
  source: string;
  sizeBytes?: number | undefined;
}

export interface ScaffoldManifest {
  schemaVersion: number;
  scaffolds: Record<string, ScaffoldManifestEntry>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new Error(`${field} must contain only non-empty strings`);
    }
    out.push(item);
  }
  return out;
}

function parseScaffoldManifest(value: unknown): ScaffoldManifest {
  if (!isRecord(value)) {
    throw new Error('manifest must be an object');
  }
  if (value['schemaVersion'] !== 1) {
    throw new Error('manifest.schemaVersion must be 1');
  }
  const scaffolds = value['scaffolds'];
  if (!isRecord(scaffolds)) {
    throw new Error('manifest.scaffolds must be an object');
  }
  const parsed = Object.create(null) as Record<string, ScaffoldManifestEntry>;
  for (const [kind, rawEntry] of Object.entries(scaffolds)) {
    if (kind.trim().length === 0) {
      throw new Error('manifest scaffold kind must be non-empty');
    }
    if (!isRecord(rawEntry)) {
      throw new Error(`manifest.scaffolds.${kind} must be an object`);
    }
    if (typeof rawEntry['description'] !== 'string') {
      throw new Error(`manifest.scaffolds.${kind}.description must be a string`);
    }
    if (typeof rawEntry['path'] !== 'string' || rawEntry['path'].trim().length === 0) {
      throw new Error(`manifest.scaffolds.${kind}.path must be a non-empty string`);
    }
    if (typeof rawEntry['license'] !== 'string' || rawEntry['license'].trim().length === 0) {
      throw new Error(`manifest.scaffolds.${kind}.license must be a non-empty string`);
    }
    if (typeof rawEntry['source'] !== 'string' || rawEntry['source'].trim().length === 0) {
      throw new Error(`manifest.scaffolds.${kind}.source must be a non-empty string`);
    }
    const entry: ScaffoldManifestEntry = {
      description: rawEntry['description'],
      path: rawEntry['path'],
      license: rawEntry['license'],
      source: rawEntry['source'],
    };
    if (rawEntry['category'] !== undefined) {
      if (typeof rawEntry['category'] !== 'string') {
        throw new Error(`manifest.scaffolds.${kind}.category must be a string`);
      }
      entry.category = rawEntry['category'];
    }
    if (rawEntry['aliases'] !== undefined) {
      entry.aliases = parseStringArray(rawEntry['aliases'], `manifest.scaffolds.${kind}.aliases`);
    }
    if (rawEntry['sizeBytes'] !== undefined) {
      if (
        typeof rawEntry['sizeBytes'] !== 'number' ||
        !Number.isInteger(rawEntry['sizeBytes']) ||
        rawEntry['sizeBytes'] < 0
      ) {
        throw new Error(`manifest.scaffolds.${kind}.sizeBytes must be a non-negative integer`);
      }
      entry.sizeBytes = rawEntry['sizeBytes'];
    }
    parsed[kind] = entry;
  }
  return { schemaVersion: 1, scaffolds: parsed };
}

export async function loadScaffoldManifest(scaffoldsRoot: string): Promise<ScaffoldManifest> {
  const manifestPath = path.join(scaffoldsRoot, 'manifest.json');
  const raw = await readFile(manifestPath, 'utf8');
  return parseScaffoldManifest(JSON.parse(raw) as unknown);
}

export async function listScaffoldKinds(scaffoldsRoot: string): Promise<string[]> {
  const manifest = await loadScaffoldManifest(scaffoldsRoot);
  return Object.keys(manifest.scaffolds).sort();
}

export function scaffoldCategoryForEntry(entry: ScaffoldManifestEntry): string {
  if (entry.category && entry.category.trim().length > 0) return entry.category.trim();
  const normalized = entry.path.replace(/\\/g, '/');
  return normalized.split('/')[0] || 'other';
}

export function scaffoldDestHint(
  kind: string,
  entry: Pick<ScaffoldManifestEntry, 'path' | 'category'>,
): string {
  const ext = path.extname(entry.path) || '.txt';
  const stem = kind.replace(/-frame$/i, '');
  const category = entry.category;
  if (category === 'device-frame') return `frames/${stem}${ext}`;
  if (category === 'background' || category === 'surface') return `styles/${kind}${ext}`;
  if (category === 'design-system') return 'DESIGN.md';
  if (ext === '.jsx' || ext === '.tsx') return `App${ext}`;
  if (ext === '.html') return 'index.html';
  return `${kind}${ext}`;
}

export function resolveScaffoldEntry(
  manifest: ScaffoldManifest,
  kindOrAlias: string,
): { kind: string; entry: ScaffoldManifestEntry } | null {
  if (Object.hasOwn(manifest.scaffolds, kindOrAlias)) {
    const exact = manifest.scaffolds[kindOrAlias];
    if (exact) return { kind: kindOrAlias, entry: exact };
  }
  for (const kind of Object.keys(manifest.scaffolds).sort((a, b) => a.localeCompare(b, 'en'))) {
    const entry = manifest.scaffolds[kind];
    if (entry?.aliases?.includes(kindOrAlias)) {
      return { kind, entry };
    }
  }
  return null;
}

export interface ScaffoldListItem {
  kind: string;
  category: string;
  ext: string;
  description: string;
  aliases: string[];
  destPathHint: string;
}

export interface ListScaffoldsResult {
  ok: boolean;
  reason?: string;
  category?: string;
  categories: string[];
  entries: ScaffoldListItem[];
}

export async function listScaffolds(opts: {
  scaffoldsRoot: string;
  category?: string | undefined;
  signal?: AbortSignal | undefined;
}): Promise<ListScaffoldsResult> {
  opts.signal?.throwIfAborted();
  let manifest: ScaffoldManifest;
  try {
    manifest = await loadScaffoldManifest(opts.scaffoldsRoot);
  } catch (err) {
    opts.signal?.throwIfAborted();
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `scaffold manifest unavailable: ${reason}`,
      categories: [],
      entries: [],
    };
  }
  opts.signal?.throwIfAborted();
  const allItems: ScaffoldListItem[] = Object.entries(manifest.scaffolds)
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([kind, entry]) => ({
      kind,
      category: scaffoldCategoryForEntry(entry),
      ext: path.extname(entry.path).toLowerCase() || '.txt',
      description: entry.description,
      aliases: entry.aliases ?? [],
      destPathHint: scaffoldDestHint(kind, entry),
    }));
  const categories = [...new Set(allItems.map((item) => item.category))].sort((a, b) =>
    a.localeCompare(b, 'en'),
  );
  const requestedCategory = opts.category?.trim();
  if (requestedCategory && requestedCategory.length > 0) {
    const lower = requestedCategory.toLowerCase();
    const filtered = allItems.filter((item) => item.category.toLowerCase() === lower);
    if (filtered.length === 0) {
      return {
        ok: false,
        category: requestedCategory,
        categories,
        entries: [],
        reason: `unknown scaffold category: ${requestedCategory}. Available categories: ${categories.join(', ')}`,
      };
    }
    return {
      ok: true,
      category: filtered[0]?.category ?? requestedCategory,
      categories,
      entries: filtered,
    };
  }
  return { ok: true, categories, entries: allItems };
}

function formatScaffoldListText(result: ListScaffoldsResult): string {
  const byCategory = new Map<string, ScaffoldListItem[]>();
  for (const item of result.entries) {
    const group = byCategory.get(item.category) ?? [];
    group.push(item);
    byCategory.set(item.category, group);
  }
  const sections = [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([category, items]) => {
      const lines = items.map((item) => {
        const aliases = item.aliases.length > 0 ? ` aliases: ${item.aliases.join(', ')}.` : '';
        return `  - ${item.kind} (${item.ext}): ${item.description}${aliases} Suggested: scaffold({kind: "${item.kind}", destPath: "${item.destPathHint}"}).`;
      });
      return [`- ${category}: ${items.length} scaffold(s)`, ...lines].join('\n');
    });
  return sections.join('\n');
}

function unknownKindSuggestion(manifest: ScaffoldManifest, requested: string): string {
  const lower = requested.toLowerCase();
  const tokens = lower.split(/[^a-z0-9]+/).filter((token) => token.length >= 2);
  const matches = Object.entries(manifest.scaffolds)
    .filter(([kind, entry]) => {
      const haystack = [kind, ...(entry.aliases ?? []), scaffoldCategoryForEntry(entry)]
        .join(' ')
        .toLowerCase();
      return haystack.includes(lower) || tokens.some((token) => haystack.includes(token));
    })
    .map(([kind]) => kind)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .slice(0, 5);
  const categories = [
    ...new Set(Object.values(manifest.scaffolds).map(scaffoldCategoryForEntry)),
  ].sort((a, b) => a.localeCompare(b, 'en'));
  const hint =
    matches.length > 0
      ? ` Matching kinds: ${matches.join(', ')}.`
      : ` Available categories: ${categories.join(', ')}.`;
  return `unknown scaffold kind: ${requested}.${hint} Call scaffold({action: "list"}) to inspect descriptions and aliases.`;
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function resolveChildPath(root: string, relPath: string): string {
  const absRoot = path.resolve(root);
  const absPath = path.resolve(absRoot, relPath);
  if (!isWithinRoot(absRoot, absPath)) {
    throw new Error('path outside root');
  }
  return absPath;
}

async function resolveSafeChildPath(root: string, relPath: string): Promise<string> {
  const absRoot = path.resolve(root);
  const absPath = resolveChildPath(absRoot, relPath);
  const rel = path.relative(absRoot, absPath);
  if (rel.length === 0) return absPath;

  const parts = rel.split(path.sep).filter((part) => part.length > 0);
  let cursor = absRoot;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    try {
      const entry = await lstat(cursor);
      if (entry.isSymbolicLink()) {
        throw new Error(`path traverses symbolic link: ${path.relative(absRoot, cursor)}`);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') break;
      throw err;
    }
  }
  return absPath;
}

export interface ScaffoldRequest {
  kind: string;
  destPath: string;
  workspaceRoot: string;
  scaffoldsRoot: string;
  signal?: AbortSignal;
  /** Optional guard rejecting destinations inside reserved read-only reference roots. */
  isReadOnlyDestPath?: ((destPath: string) => boolean) | undefined;
}

export interface ScaffoldResult {
  ok: boolean;
  reason?: string;
  kind?: string;
  requestedKind?: string;
  destPath?: string;
  requestedDestPath?: string;
  written?: string;
  bytes?: number;
  normalizedEditmode?: boolean;
}

function destinationPathForSource(destPath: string, sourcePath: string): string {
  const normalizedDestPath = destPath.replace(/\\/g, '/');
  const sourceExt = path.extname(sourcePath);
  if (sourceExt.length === 0) return normalizedDestPath;
  const parsed = path.posix.parse(normalizedDestPath);
  if (parsed.ext.toLowerCase() === sourceExt.toLowerCase()) return normalizedDestPath;
  return path.posix.join(parsed.dir, `${parsed.name}${sourceExt}`);
}

export async function runScaffold(req: ScaffoldRequest): Promise<ScaffoldResult> {
  req.signal?.throwIfAborted();
  let manifest: ScaffoldManifest;
  try {
    manifest = await loadScaffoldManifest(req.scaffoldsRoot);
  } catch (err) {
    req.signal?.throwIfAborted();
    const reason = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `scaffold manifest unavailable: ${reason}` };
  }
  req.signal?.throwIfAborted();
  const resolved = resolveScaffoldEntry(manifest, req.kind);
  if (!resolved) {
    return { ok: false, reason: unknownKindSuggestion(manifest, req.kind) };
  }
  const { kind: canonicalKind, entry } = resolved;

  const templatesRoot = path.dirname(path.resolve(req.scaffoldsRoot));
  let source: string;
  try {
    const sourceRel = path.relative(templatesRoot, path.resolve(req.scaffoldsRoot, entry.path));
    source = await resolveSafeChildPath(templatesRoot, sourceRel);
  } catch (err) {
    req.signal?.throwIfAborted();
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `scaffold source outside templates root: ${entry.path}: ${reason}`,
    };
  }
  req.signal?.throwIfAborted();
  if (!isWithinRoot(templatesRoot, source)) {
    return { ok: false, reason: `scaffold source outside templates root: ${entry.path}` };
  }
  let contents: string;
  try {
    contents = await readFile(source, 'utf8');
  } catch (err) {
    req.signal?.throwIfAborted();
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `scaffold source not found for kind ${canonicalKind} (${entry.path}): ${reason}`,
    };
  }
  req.signal?.throwIfAborted();
  const normalizedContents = normalizeLegacyEditmodeBlock(contents);
  const normalizedEditmode = normalizedContents !== null;
  if (normalizedContents !== null) {
    contents = normalizedContents;
  }

  let dest: string;
  const actualDestPath = destinationPathForSource(req.destPath, source);
  if (req.isReadOnlyDestPath?.(actualDestPath)) {
    return {
      ok: false,
      reason: `destination "${actualDestPath}" is inside a read-only extracted reference directory`,
    };
  }
  try {
    dest = await resolveSafeChildPath(req.workspaceRoot, actualDestPath);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: reason.includes('outside root') ? 'destination outside workspace' : reason,
    };
  }
  await withWorkspaceFileWriter(dest, async () => {
    req.signal?.throwIfAborted();
    await mkdir(path.dirname(dest), { recursive: true });
    req.signal?.throwIfAborted();
    await writeFile(dest, contents, 'utf8');
  });
  return {
    ok: true,
    kind: canonicalKind,
    ...(canonicalKind !== req.kind ? { requestedKind: req.kind } : {}),
    destPath: actualDestPath,
    ...(actualDestPath !== req.destPath ? { requestedDestPath: req.destPath } : {}),
    written: dest,
    bytes: Buffer.byteLength(contents, 'utf8'),
    ...(normalizedEditmode ? { normalizedEditmode } : {}),
  };
}

const ScaffoldParams = Type.Object({
  action: Type.Optional(
    Type.Union([Type.Literal('copy'), Type.Literal('list')], {
      description:
        'Operation to perform. Defaults to "copy" (requires kind and destPath). Use "list" (with optional category) to inspect scaffold descriptions, aliases, and suggested destPaths.',
    }),
  ),
  category: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        'Optional scaffold category filter for action: "list" (e.g. "device-frame", "ui-primitive", "background", "deck").',
    }),
  ),
  kind: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        'Manifest key or alias identifying which prebuilt starter to copy (required when action is "copy"). Keys live in <userData>/templates/scaffolds/manifest.json (user-editable). Open via Settings → \'Open templates folder\'.',
    }),
  ),
  destPath: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        'Workspace-relative destination path (required when action is "copy", e.g. "frames/iphone.jsx"). Parent directories are created. If the source scaffold has a different extension, the tool preserves the source extension and reports the adjusted destPath.',
    }),
  ),
});

export type ScaffoldCopySuccessDetails = {
  ok: true;
  action?: 'copy';
  kind: string;
  requestedKind?: string;
  destPath: string;
  written: string;
  bytes: number;
  normalizedEditmode?: boolean;
  requestedDestPath?: string;
};

export type ScaffoldDetails =
  | ScaffoldCopySuccessDetails
  | {
      ok: true;
      action: 'list';
      category?: string;
      count: number;
      categories: string[];
    }
  | { ok: false; action?: 'copy' | 'list'; kind?: string; destPath?: string; reason: string };

export interface MakeScaffoldToolOptions {
  onScaffolded?: ((details: ScaffoldCopySuccessDetails) => Promise<void> | void) | null;
  isReadOnlyDestPath?: ((destPath: string) => boolean) | undefined;
}

export function makeScaffoldTool(
  getWorkspaceRoot: () => string | null | undefined,
  getScaffoldsRoot: () => string | null | undefined,
  opts: MakeScaffoldToolOptions = {},
): AgentTool<typeof ScaffoldParams, ScaffoldDetails> {
  return {
    name: 'scaffold',
    label: 'Scaffold',
    description:
      'Copy a concrete starter/source asset into the current workspace, or inspect available starters. ' +
      'Copy: scaffold({kind, destPath}) using any manifest key or alias (e.g. scaffold({kind: "iphone-16-pro-frame", destPath: "frames/iphone.jsx"})). The tool preserves the source extension. ' +
      'Browse details: scaffold({action: "list", category?}) to inspect descriptions, aliases, and suggested destPaths.',
    parameters: ScaffoldParams,
    async execute(_toolCallId, params, signal): Promise<AgentToolResult<ScaffoldDetails>> {
      signal?.throwIfAborted();
      const scaffoldsRoot = getScaffoldsRoot();
      if (!scaffoldsRoot) {
        const reason = 'scaffolds directory not configured for this session';
        return {
          content: [{ type: 'text', text: `scaffold failed: ${reason}` }],
          details: { ok: false, reason },
        };
      }

      if (params.action === 'list') {
        const listed = await listScaffolds({
          scaffoldsRoot,
          ...(params.category !== undefined ? { category: params.category } : {}),
          ...(signal ? { signal } : {}),
        });
        if (!listed.ok) {
          const reason = listed.reason ?? 'failed to list scaffolds';
          return {
            content: [{ type: 'text', text: `scaffold failed: ${reason}` }],
            details: { ok: false, action: 'list', reason },
          };
        }
        return {
          content: [{ type: 'text', text: formatScaffoldListText(listed) }],
          details: {
            ok: true,
            action: 'list',
            ...(listed.category !== undefined ? { category: listed.category } : {}),
            count: listed.entries.length,
            categories: listed.categories,
          },
        };
      }

      const kind = params.kind?.trim() ?? '';
      const destPathArg = params.destPath?.trim() ?? '';
      if (kind.length === 0 || destPathArg.length === 0) {
        const reason =
          'scaffold copy requires both kind and destPath (or pass action: "list" to browse available scaffolds)';
        return {
          content: [{ type: 'text', text: `scaffold failed: ${reason}` }],
          details: { ok: false, action: 'copy', reason },
        };
      }

      const workspaceRoot = getWorkspaceRoot();
      if (!workspaceRoot) {
        const reason = 'no workspace attached to this session';
        return {
          content: [{ type: 'text', text: `scaffold failed: ${reason}` }],
          details: { ok: false, action: 'copy', kind, destPath: destPathArg, reason },
        };
      }
      const result = await runScaffold({
        kind,
        destPath: destPathArg,
        workspaceRoot,
        scaffoldsRoot,
        ...(signal ? { signal } : {}),
        ...(opts.isReadOnlyDestPath ? { isReadOnlyDestPath: opts.isReadOnlyDestPath } : {}),
      });
      if (result.ok && result.written && typeof result.bytes === 'number') {
        const suffix = result.normalizedEditmode ? ' (normalized legacy EDITMODE block)' : '';
        const canonicalKind = result.kind ?? kind;
        const destPath = result.destPath ?? destPathArg;
        const adjusted =
          result.requestedDestPath !== undefined ? ` (destPath adjusted from ${destPathArg})` : '';
        const details: Extract<ScaffoldDetails, { ok: true; destPath: string }> = {
          ok: true,
          kind: canonicalKind,
          ...(result.requestedKind !== undefined ? { requestedKind: result.requestedKind } : {}),
          destPath,
          ...(result.requestedDestPath !== undefined
            ? { requestedDestPath: result.requestedDestPath }
            : {}),
          written: result.written,
          bytes: result.bytes,
          ...(result.normalizedEditmode ? { normalizedEditmode: true } : {}),
        };
        if (opts.onScaffolded) {
          await opts.onScaffolded(details);
        }
        return {
          content: [
            {
              type: 'text',
              text: `Scaffolded ${canonicalKind} -> ${destPath} (${result.bytes} bytes)${suffix}${adjusted}`,
            },
          ],
          details,
        };
      }
      const reason = result.reason ?? 'unknown error';
      return {
        content: [{ type: 'text', text: `scaffold failed: ${reason}` }],
        details: {
          ok: false,
          action: 'copy',
          kind,
          destPath: destPathArg,
          reason,
        },
      };
    },
  };
}
