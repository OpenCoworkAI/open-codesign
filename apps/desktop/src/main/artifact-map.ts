/**
 * Host-side lazy AST-backed Design Artifact Map builder (Slice 5.2a).
 *
 * Reuses `@babel/parser` and `parse5` already shipped in `apps/desktop` (lazy-
 * imported on first call so app startup pays zero parser cost) and
 * `@open-codesign/shared`'s non-throwing `inspectEditmodeSpan`.
 */

import { lstat, readFile } from 'node:fs/promises';
import {
  scanMarkdownHeadings,
  type WorkspaceArtifactMap,
  type WorkspaceFileOutline,
  type WorkspaceSymbolEntry,
} from '@open-codesign/core';
import {
  findArtifactSourceReference,
  resolveArtifactSourceReferencePath,
} from '@open-codesign/runtime';
import { inspectEditmodeSpan } from '@open-codesign/shared';
import type { DefaultTreeAdapterTypes } from 'parse5';
import { assertWorkspacePathVisible, resolveSafeWorkspaceChildPath } from './workspace-reader';

const MAX_MAPPED_SOURCE_FILES = 4;
const MAX_SOURCE_FILE_BYTES = 256 * 1024;
const MAX_SYMBOLS_PER_FILE = 20;
const MAX_MOTION_STAGE_SYMBOLS = 4;
const MAX_MOTION_WALK_DEPTH = 16;
const MAX_MOTION_WALK_NODES = 2_000;
const MAX_DESIGN_MD_BYTES = 256 * 1024;

interface BabelNodeLike {
  type?: string;
  id?: { name?: string } | null;
  declarations?: Array<{
    id?: { type?: string; name?: string };
    init?: { type?: string } | null;
    loc?: { start?: { line?: number }; end?: { line?: number } } | null;
  }>;
  declaration?: BabelNodeLike | null;
  loc?: { start?: { line?: number }; end?: { line?: number } } | null;
}

function lineSpanOf(
  loc: { start?: { line?: number }; end?: { line?: number } } | null | undefined,
): { startLine: number; endLine: number } | null {
  const startLine = loc?.start?.line;
  const endLine = loc?.end?.line;
  if (typeof startLine !== 'number' || typeof endLine !== 'number') return null;
  return { startLine, endLine };
}

function isJsxOrJsPath(filePath: string): boolean {
  return /\.(?:jsx|tsx|js|ts|mjs|cjs)$/i.test(filePath);
}

function isHtmlPath(filePath: string): boolean {
  return /\.html?$/i.test(filePath);
}

function sourceRank(filePath: string): number {
  const lower = filePath.replace(/\\/g, '/').toLowerCase();
  if (lower === 'app.jsx') return 0;
  if (lower === 'app.tsx') return 1;
  if (lower === 'index.html') return 2;
  if (lower.endsWith('/app.jsx') || lower.endsWith('/app.tsx')) return 3;
  if (lower.endsWith('/index.html')) return 4;
  if (/\.(?:jsx|tsx)$/i.test(lower)) return 5;
  if (/\.(?:html?)$/i.test(lower)) return 6;
  return 10;
}

async function readSafeBoundedTextFile(
  workspaceRoot: string,
  relPath: string,
  maxBytes: number,
): Promise<{ content: string } | { skipped: string } | null> {
  try {
    assertWorkspacePathVisible(relPath);
    const absPath = await resolveSafeWorkspaceChildPath(workspaceRoot, relPath);
    const info = await lstat(absPath);
    if (!info.isFile()) return null;
    if (info.size > maxBytes) {
      return { skipped: `${relPath} (> ${Math.round(maxBytes / 1024)}KB)` };
    }
    const content = await readFile(absPath, 'utf8');
    return { content };
  } catch {
    return null;
  }
}

export async function indexJsxSource(
  filePath: string,
  source: string,
): Promise<WorkspaceFileOutline> {
  const totalLines = source.split('\n').length;
  const symbols: WorkspaceSymbolEntry[] = [];
  const editmode = inspectEditmodeSpan(source);
  const tweakTokens = editmode?.valid && editmode.tokens ? editmode.tokens : undefined;

  let parseError: string | undefined;
  try {
    const { parse } = await import('@babel/parser');
    const ast = parse(source, {
      sourceType: 'unambiguous',
      plugins: ['jsx', 'typescript'],
      errorRecovery: true,
    });
    const body = (ast.program?.body ?? []) as unknown as BabelNodeLike[];
    const recordDecl = (stmt: BabelNodeLike): void => {
      if (symbols.length >= MAX_SYMBOLS_PER_FILE) return;
      if (stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') {
        const name = stmt.id?.name;
        const span = lineSpanOf(stmt.loc);
        if (!name || !span) return;
        const isComponent = /^[A-Z]/.test(name);
        symbols.push({
          name,
          kind: isComponent ? 'component' : 'function',
          startLine: span.startLine,
          endLine: span.endLine,
        });
        return;
      }
      if (stmt.type === 'VariableDeclaration' && Array.isArray(stmt.declarations)) {
        for (const decl of stmt.declarations) {
          if (symbols.length >= MAX_SYMBOLS_PER_FILE) break;
          if (decl.id?.type !== 'Identifier' || typeof decl.id.name !== 'string') continue;
          const name = decl.id.name;
          const span = lineSpanOf(decl.loc) ?? lineSpanOf(stmt.loc);
          if (!span) continue;
          const initType = decl.init?.type ?? '';
          if (name === 'TWEAK_DEFAULTS') {
            symbols.push({
              name,
              kind: 'tweaks',
              startLine: editmode?.startLine ?? span.startLine,
              endLine: editmode?.endLine ?? span.endLine,
              ...(editmode && !editmode.valid ? { detail: 'invalid JSON' } : {}),
            });
            continue;
          }
          if (initType === 'ArrowFunctionExpression' || initType === 'FunctionExpression') {
            symbols.push({
              name,
              kind: /^[A-Z]/.test(name) ? 'component' : 'function',
              startLine: span.startLine,
              endLine: span.endLine,
            });
            continue;
          }
          const isSignificantData =
            (initType === 'ObjectExpression' || initType === 'ArrayExpression') &&
            (span.endLine - span.startLine >= 3 || /^[A-Z0-9_]{3,}$/.test(name));
          if (isSignificantData) {
            symbols.push({
              name,
              kind: 'data',
              startLine: span.startLine,
              endLine: span.endLine,
              ...(name === 'VIDEO_CONFIG' ? { detail: 'video config' } : {}),
            });
          }
        }
      }
    };

    for (const stmt of body) {
      if (symbols.length >= MAX_SYMBOLS_PER_FILE) break;
      if (
        (stmt.type === 'ExportDefaultDeclaration' || stmt.type === 'ExportNamedDeclaration') &&
        stmt.declaration
      ) {
        recordDecl(stmt.declaration);
      } else {
        recordDecl(stmt);
      }
    }

    // Bounded AST walk to index <MotionStage ...> line ranges without displacing
    // top-level App / TWEAK_DEFAULTS symbols.
    const motionStages: WorkspaceSymbolEntry[] = [];
    let visitedNodes = 0;
    const sanitizeStageProp = (value: string): string =>
      value
        .replace(/[\r\n\t\0]+/g, ' ')
        .trim()
        .slice(0, 32);
    const extractMotionStageDetail = (opening: Record<string, unknown>): string | undefined => {
      const attrs = Array.isArray(opening['attributes']) ? opening['attributes'] : [];
      const parts: string[] = [];
      let hasSpread = false;
      for (const rawAttr of attrs) {
        if (!rawAttr || typeof rawAttr !== 'object') continue;
        const attr = rawAttr as Record<string, unknown>;
        if (attr['type'] === 'JSXSpreadAttribute') {
          hasSpread = true;
          continue;
        }
        if (attr['type'] !== 'JSXAttribute') continue;
        const attrName =
          attr['name'] && typeof attr['name'] === 'object'
            ? (attr['name'] as { name?: unknown }).name
            : undefined;
        if (
          attrName !== 'id' &&
          attrName !== 'name' &&
          attrName !== 'durationInFrames' &&
          attrName !== 'posterFrame'
        ) {
          continue;
        }
        const val = attr['value'] as Record<string, unknown> | null | undefined;
        if (!val || typeof val !== 'object') continue;
        if (val['type'] === 'StringLiteral' && typeof val['value'] === 'string') {
          const clean = sanitizeStageProp(val['value']);
          if (clean) parts.push(`${attrName}=${JSON.stringify(clean)}`);
        } else if (val['type'] === 'JSXExpressionContainer') {
          const expr = val['expression'] as Record<string, unknown> | null | undefined;
          if (expr?.['type'] === 'StringLiteral' && typeof expr['value'] === 'string') {
            const clean = sanitizeStageProp(expr['value']);
            if (clean) parts.push(`${attrName}=${JSON.stringify(clean)}`);
          } else if (
            expr?.['type'] === 'NumericLiteral' &&
            typeof expr['value'] === 'number' &&
            Number.isFinite(expr['value'])
          ) {
            parts.push(
              attrName === 'durationInFrames'
                ? `${Math.round(expr['value'])}f`
                : `poster=${Math.round(expr['value'])}`,
            );
          }
        }
      }
      if (hasSpread && parts.length === 0) return undefined;
      const joined = parts.join(' ');
      return joined.length > 0 ? joined.slice(0, 90) : undefined;
    };
    const walkForMotionStages = (current: unknown, depth: number): void => {
      if (
        !current ||
        typeof current !== 'object' ||
        depth > MAX_MOTION_WALK_DEPTH ||
        visitedNodes >= MAX_MOTION_WALK_NODES ||
        motionStages.length >= MAX_MOTION_STAGE_SYMBOLS
      ) {
        return;
      }
      visitedNodes += 1;
      const rec = current as Record<string, unknown>;
      if (rec['type'] === 'JSXElement') {
        const opening = rec['openingElement'] as Record<string, unknown> | null | undefined;
        const tag =
          opening?.['name'] && typeof opening['name'] === 'object'
            ? (opening['name'] as { type?: unknown; name?: unknown })
            : undefined;
        if (tag?.type === 'JSXIdentifier' && tag.name === 'MotionStage') {
          const span = lineSpanOf(
            rec['loc'] as { start?: { line?: number }; end?: { line?: number } } | null | undefined,
          );
          if (span) {
            const detail = opening ? extractMotionStageDetail(opening) : undefined;
            motionStages.push({
              name: '<MotionStage>',
              kind: 'element',
              startLine: span.startLine,
              endLine: span.endLine,
              ...(detail !== undefined ? { detail } : {}),
            });
          }
        }
      }
      for (const [key, value] of Object.entries(rec)) {
        if (key === 'loc' || key === 'tokens' || key === 'comments' || key === 'extra') continue;
        if (Array.isArray(value)) {
          for (const item of value) walkForMotionStages(item, depth + 1);
        } else if (value && typeof value === 'object') {
          walkForMotionStages(value, depth + 1);
        }
      }
    };
    walkForMotionStages(ast.program, 0);
    if (motionStages.length > 0) {
      const available = Math.max(0, MAX_SYMBOLS_PER_FILE - symbols.length);
      if (available >= motionStages.length) {
        symbols.push(...motionStages);
      } else {
        // Reserve room for up to 2 representative MotionStage entries without displacing App or TWEAK_DEFAULTS.
        const keepStages = motionStages.slice(0, Math.min(2, motionStages.length));
        const trimTarget = MAX_SYMBOLS_PER_FILE - keepStages.length;
        const kept: WorkspaceSymbolEntry[] = [];
        for (const sym of symbols) {
          if (sym.kind === 'tweaks' || sym.name === 'App' || sym.name === 'VIDEO_CONFIG') {
            kept.push(sym);
          }
        }
        for (const sym of symbols) {
          if (kept.length >= trimTarget) break;
          if (!kept.includes(sym)) kept.push(sym);
        }
        kept.sort((a, b) => a.startLine - b.startLine);
        symbols.length = 0;
        symbols.push(...kept.slice(0, trimTarget), ...keepStages);
      }
    }
  } catch (err) {
    parseError = err instanceof Error ? err.message.slice(0, 120) : 'parse failed';
  }

  // Ensure TWEAK_DEFAULTS is still indexed if EDITMODE markers exist outside a const binding.
  if (editmode !== null && !symbols.some((sym) => sym.kind === 'tweaks')) {
    symbols.unshift({
      name: 'TWEAK_DEFAULTS',
      kind: 'tweaks',
      startLine: editmode.startLine,
      endLine: editmode.endLine,
      ...(editmode.valid ? {} : { detail: 'invalid JSON' }),
    });
  }

  return {
    path: filePath,
    totalLines,
    symbols: symbols.slice(0, MAX_SYMBOLS_PER_FILE),
    ...(tweakTokens !== undefined ? { tweakTokens } : {}),
    ...(parseError !== undefined ? { parseError } : {}),
  };
}

const LANDMARK_HTML_TAGS = new Set([
  'header',
  'nav',
  'main',
  'section',
  'article',
  'aside',
  'footer',
]);

function attrValue(node: DefaultTreeAdapterTypes.Element, name: string): string | undefined {
  return node.attrs?.find((attr) => attr.name.toLowerCase() === name)?.value;
}

export async function indexHtmlSource(
  filePath: string,
  source: string,
): Promise<{ outline: WorkspaceFileOutline; localScriptSrcs: string[] }> {
  const totalLines = source.split('\n').length;
  const symbols: WorkspaceSymbolEntry[] = [];
  const localScriptSrcs: string[] = [];
  const editmode = inspectEditmodeSpan(source);
  const tweakTokens = editmode?.valid && editmode.tokens ? editmode.tokens : undefined;

  let parseError: string | undefined;
  try {
    const { parse } = await import('parse5');
    const doc = parse(source, { sourceCodeLocationInfo: true });

    const walk = (node: DefaultTreeAdapterTypes.Node, depth: number): void => {
      if (symbols.length >= MAX_SYMBOLS_PER_FILE) return;
      if ('tagName' in node) {
        const el = node as DefaultTreeAdapterTypes.Element;
        const tag = el.tagName.toLowerCase();
        const loc = el.sourceCodeLocation;
        const startLine = loc?.startLine;
        const endLine = loc?.endLine;

        if (tag === 'script') {
          const src = attrValue(el, 'src')?.trim();
          if (src && !/^(?:https?:|data:|\/\/)/i.test(src)) {
            localScriptSrcs.push(src);
          } else if (startLine && endLine && endLine - startLine >= 4) {
            symbols.push({
              name: `<script>`,
              kind: 'section',
              startLine,
              endLine,
            });
          }
          return;
        }
        if (tag === 'style' && startLine && endLine && endLine - startLine >= 4) {
          symbols.push({
            name: `<style>`,
            kind: 'section',
            startLine,
            endLine,
          });
          return;
        }

        const id = attrValue(el, 'id')?.trim();
        const screen =
          attrValue(el, 'data-screen')?.trim() ?? attrValue(el, 'data-section')?.trim();
        if (
          startLine &&
          endLine &&
          depth <= 5 &&
          (LANDMARK_HTML_TAGS.has(tag) || Boolean(id) || Boolean(screen))
        ) {
          const label = id ? `${tag}#${id}` : screen ? `${tag}[${screen}]` : tag;
          symbols.push({
            name: label,
            kind: LANDMARK_HTML_TAGS.has(tag) ? 'section' : 'element',
            startLine,
            endLine,
          });
        }
      }
      if ('childNodes' in node && Array.isArray(node.childNodes)) {
        for (const child of node.childNodes) {
          if (symbols.length >= MAX_SYMBOLS_PER_FILE) break;
          walk(child, depth + 1);
        }
      }
    };

    walk(doc, 0);
  } catch (err) {
    parseError = err instanceof Error ? err.message.slice(0, 120) : 'HTML parse failed';
  }

  if (editmode !== null && !symbols.some((sym) => sym.kind === 'tweaks')) {
    symbols.unshift({
      name: 'TWEAK_DEFAULTS',
      kind: 'tweaks',
      startLine: editmode.startLine,
      endLine: editmode.endLine,
      ...(editmode.valid ? {} : { detail: 'invalid JSON' }),
    });
  }

  return {
    outline: {
      path: filePath,
      totalLines,
      symbols: symbols.slice(0, MAX_SYMBOLS_PER_FILE),
      ...(tweakTokens !== undefined ? { tweakTokens } : {}),
      ...(parseError !== undefined ? { parseError } : {}),
    },
    localScriptSrcs,
  };
}

/**
 * Builds a bounded AST-backed artifact map for `inspect_workspace`.
 * Resolves both HTML comment source pointers (`findArtifactSourceReference`)
 * and `<script src="...">` local paths, restricting every read to visible,
 * safely resolved, bounded files inside `workspaceRoot`.
 */
export async function buildWorkspaceArtifactMap(
  workspaceRoot: string,
  listedPaths: readonly string[],
): Promise<WorkspaceArtifactMap | undefined> {
  const normalized = listedPaths
    .map((p) => p.replace(/\\/g, '/'))
    .filter((p) => p.trim().length > 0);
  const sourceCandidates = normalized
    .filter((p) => isJsxOrJsPath(p) || isHtmlPath(p))
    .sort((a, b) => sourceRank(a) - sourceRank(b) || a.localeCompare(b, 'en'));

  const files: WorkspaceFileOutline[] = [];
  const unparsedFiles: string[] = [];
  const visited = new Set<string>();
  const queue = [...sourceCandidates];
  let truncated = false;

  while (queue.length > 0 && files.length < MAX_MAPPED_SOURCE_FILES) {
    const filePath = queue.shift();
    if (!filePath) break;
    const key = filePath.toLowerCase();
    if (visited.has(key)) continue;
    visited.add(key);

    const read = await readSafeBoundedTextFile(workspaceRoot, filePath, MAX_SOURCE_FILE_BYTES);
    if (read === null) continue;
    if ('skipped' in read) {
      unparsedFiles.push(read.skipped);
      continue;
    }

    if (isHtmlPath(filePath)) {
      const { outline, localScriptSrcs } = await indexHtmlSource(filePath, read.content);
      files.push(outline);

      // Follow both HTML comment source pointers and local <script src="..."> links.
      const commentRef = findArtifactSourceReference(read.content);
      const pointerCandidates = [...(commentRef !== null ? [commentRef] : []), ...localScriptSrcs];
      for (const ref of pointerCandidates) {
        const resolved = resolveArtifactSourceReferencePath(filePath, ref);
        if (resolved !== null && !visited.has(resolved.toLowerCase())) {
          queue.unshift(resolved);
        }
      }
    } else if (isJsxOrJsPath(filePath)) {
      files.push(await indexJsxSource(filePath, read.content));
    }
  }

  if (queue.some((p) => !visited.has(p.toLowerCase()))) {
    truncated = true;
  }

  let designMdHeadings: Array<{ heading: string; line: number }> | undefined;
  const designMdPath = normalized.find((p) => p.toLowerCase() === 'design.md');
  if (designMdPath) {
    const read = await readSafeBoundedTextFile(workspaceRoot, designMdPath, MAX_DESIGN_MD_BYTES);
    if (read !== null && 'content' in read) {
      const headings = scanMarkdownHeadings(read.content, { maxHeadings: 16 });
      if (headings.length > 0) designMdHeadings = headings;
    } else if (read !== null && 'skipped' in read) {
      unparsedFiles.push(read.skipped);
    }
  }

  if (files.length === 0 && !designMdHeadings && unparsedFiles.length === 0) {
    return undefined;
  }

  return {
    files,
    ...(designMdHeadings !== undefined ? { designMdHeadings } : {}),
    ...(unparsedFiles.length > 0 ? { unparsedFiles } : {}),
    ...(truncated ? { truncated: true } : {}),
  };
}
