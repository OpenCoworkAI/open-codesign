/**
 * done — self-check tool the agent calls when it believes the artifact is
 * complete. Two layers:
 *   1. Static lint over `App.jsx` (or legacy `index.html`) for unclosed tags,
 *      duplicate IDs, and missing alt text. Cheap and host-free; runs in every
 *      environment.
 *   2. Optional runtime verifier injected by the host. The desktop app passes
 *      a callback that loads the artifact in a hidden Electron BrowserWindow,
 *      captures `console-message` + `did-fail-load` for ~3s, and returns the
 *      collected errors. Without this callback (e.g. in vitest), step 2 is
 *      skipped and only static issues are reported.
 *
 * Result: `{ status: 'ok' | 'has_errors', errors: [...] }`. The agent
 * self-heals via `str_replace_based_edit_tool` and calls `done` again.
 */

import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import { DEFAULT_SOURCE_ENTRY, LEGACY_SOURCE_ENTRY, validateDesignMd } from '@open-codesign/shared';
import { Type } from '@sinclair/typebox';
import type { TextEditorFsCallbacks } from './text-editor.js';

const DoneParams = Type.Object({
  summary: Type.Optional(Type.String()),
  path: Type.Optional(Type.String()),
});

const DESIGN_MD_ENTRY = 'DESIGN.md';

/** `source` of the advisory warnings the host's layout checks report. */
export const LAYOUT_WARNING_SOURCE = 'layout';

const STOP_LINES = [
  'STOP. The design is verified. Your only remaining action is a short',
  '2–3 sentence natural-language summary of the design decisions — no',
  'code, no fenced blocks, no `<artifact>` tags, no file re-emission.',
  'Do NOT call `done` again. Do NOT call any other tool. The host',
  'extracts the artifact from the virtual filesystem automatically;',
  "anything else you emit is wasted tokens and pollutes the user's chat.",
];

/** Layout warnings are advice, so the agent may fix one it agrees with, but not by looping on `done`. */
const LAYOUT_ADVICE_LINES = [
  'The design is verified. The layout and accessibility warnings below are advice, not errors.',
  'If you agree one is a real defect, fix it with one edit and check it with',
  '`preview`; do not call `done` again. Otherwise your only remaining action',
  'is a short 2–3 sentence natural-language summary of the design decisions —',
  'no code, no fenced blocks, no `<artifact>` tags, no file re-emission.',
];

export interface DoneError {
  message: string;
  source?: string;
  lineno?: number;
}

export interface DoneDetails {
  status: 'ok' | 'has_errors';
  path: string;
  errors: DoneError[];
  warnings?: DoneError[];
  summary?: string;
}

export interface DoneToolOptions {
  requireDesignMd?: boolean;
}

function resolveDonePath(fs: TextEditorFsCallbacks, requested: string | undefined): string {
  if (requested && requested.trim().length > 0) return requested;
  if (fs.view(DEFAULT_SOURCE_ENTRY) !== null) return DEFAULT_SOURCE_ENTRY;
  if (fs.view(LEGACY_SOURCE_ENTRY) !== null) return LEGACY_SOURCE_ENTRY;
  return DEFAULT_SOURCE_ENTRY;
}

function isRenderableDesignSourcePath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.jsx') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm')
  );
}

function isUserDesignSourcePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\.\/+/, '');
  const lower = normalized.toLowerCase();
  if (
    lower.startsWith('frames/') ||
    lower.startsWith('skills/') ||
    lower.startsWith('_starters/') ||
    lower.startsWith('assets/') ||
    lower === DESIGN_MD_ENTRY.toLowerCase()
  ) {
    return false;
  }
  return isRenderableDesignSourcePath(normalized);
}

function validateDesignMdContent(content: string): { errors: DoneError[]; warnings: DoneError[] } {
  const errors: DoneError[] = [];
  const warnings: DoneError[] = [];
  for (const finding of validateDesignMd(content)) {
    if (finding.severity === 'info') continue;
    const target = finding.severity === 'error' ? errors : warnings;
    target.push({
      message: `${finding.path}: ${finding.message}`,
      source: DESIGN_MD_ENTRY,
    });
  }
  return { errors, warnings };
}

function designMdWorkspaceFindings(
  fs: TextEditorFsCallbacks,
  activePath: string,
): { errors: DoneError[]; warnings: DoneError[] } {
  const errors: DoneError[] = [];
  const designFile = fs.view(DESIGN_MD_ENTRY);
  if (designFile !== null) {
    return validateDesignMdContent(designFile.content);
  }
  const renderable = fs
    .listDir('.')
    .filter((path) => isUserDesignSourcePath(path))
    .filter((path) => path !== activePath);
  if (isUserDesignSourcePath(activePath)) renderable.push(activePath);
  const uniqueRenderable = [...new Set(renderable)];
  if (uniqueRenderable.length > 1) {
    errors.push({
      message: `Multiple design sources found (${uniqueRenderable.join(', ')}); create a Google-compatible DESIGN.md before finishing multi-screen work.`,
      source: DESIGN_MD_ENTRY,
    });
  }
  return { errors, warnings: [] };
}

function formatWarnings(warnings: DoneError[]): string {
  return warnings.length === 0
    ? ''
    : `\n\nNon-blocking warnings:\n${warnings
        .map((warning) => `- ${warning.source}: ${warning.message}`)
        .join('\n')}`;
}

function requiredDesignMdErrors(fs: TextEditorFsCallbacks, activePath: string): DoneError[] {
  if (!isUserDesignSourcePath(activePath)) return [];
  if (fs.view(DESIGN_MD_ENTRY) !== null) return [];
  return [
    {
      message:
        'DESIGN.md is required before finishing substantive design work. Create a minimal Google-compatible DESIGN.md with version, name, colors, typography, rounded, spacing, and an Overview section.',
      source: DESIGN_MD_ENTRY,
    },
  ];
}

/** What the host observed when it ran the artifact: console and load `errors`
 *  that make `done` fail, and advisory `warnings` that never do. */
export interface DoneRuntimeResult {
  errors: DoneError[];
  warnings: DoneError[];
}

/** Host-injected runtime verifier. Receives the raw artifact source (the
 *  agent's JSX module, NOT a fully-built srcdoc) and returns what the host
 *  observed when it actually executed it. */
export type DoneRuntimeVerifier = (
  artifactSource: string,
  context?: { path: string; signal?: AbortSignal },
) => Promise<DoneRuntimeResult>;

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function findUnclosedTags(html: string): DoneError[] {
  const issues: DoneError[] = [];
  const stack: Array<{ tag: string; lineno: number }> = [];
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/)?>/g;
  let match = tagRe.exec(html);
  while (match !== null) {
    const name = (match[1] ?? '').toLowerCase();
    const isClose = match[0].startsWith('</');
    const selfClosing = match[2] === '/' || VOID_ELEMENTS.has(name);
    if (selfClosing) {
      match = tagRe.exec(html);
      continue;
    }
    const lineno = html.slice(0, match.index).split('\n').length;
    if (isClose) {
      const top = stack[stack.length - 1];
      if (top && top.tag === name) stack.pop();
      else
        issues.push({
          message: `Closing </${name}> without matching open`,
          lineno,
          source: 'html',
        });
    } else {
      stack.push({ tag: name, lineno });
    }
    match = tagRe.exec(html);
  }
  for (const { tag, lineno } of stack) {
    issues.push({ message: `Unclosed <${tag}>`, lineno, source: 'html' });
  }
  return issues;
}

function findDuplicateIds(html: string): DoneError[] {
  const seen = new Map<string, number>();
  const tagRe = /<([A-Za-z][A-Za-z0-9-]*)\b([^>]*)>/g;
  let tag = tagRe.exec(html);
  while (tag !== null) {
    const tagName = tag[1] ?? '';
    const attrs = tag[2] ?? '';
    const isCustomComponent = /^[A-Z]/.test(tagName);
    if (!isCustomComponent) {
      const idRe = /\bid\s*=\s*["']([^"']+)["']/g;
      let idMatch = idRe.exec(attrs);
      while (idMatch !== null) {
        const id = idMatch[1] ?? '';
        seen.set(id, (seen.get(id) ?? 0) + 1);
        idMatch = idRe.exec(attrs);
      }
    }
    tag = tagRe.exec(html);
  }
  const dupes: DoneError[] = [];
  for (const [id, count] of seen) {
    if (count > 1)
      dupes.push({ message: `Duplicate id="${id}" (${count} occurrences)`, source: 'html' });
  }
  return dupes;
}

function findMissingAlt(html: string): DoneError[] {
  const issues: DoneError[] = [];
  const imgRe = /<img\b[^>]*>/gi;
  let m = imgRe.exec(html);
  while (m !== null) {
    if (!/\balt\s*=/i.test(m[0])) {
      const lineno = html.slice(0, m.index).split('\n').length;
      issues.push({ message: '<img> without alt attribute', lineno, source: 'html' });
    }
    m = imgRe.exec(html);
  }
  return issues;
}

function findBrokenHashLinks(html: string): DoneError[] {
  const ids = new Set<string>();
  const idRe = /\bid\s*=\s*["']([^"']+)["']/g;
  let idMatch = idRe.exec(html);
  while (idMatch !== null) {
    const id = idMatch[1];
    if (id !== undefined) ids.add(id);
    idMatch = idRe.exec(html);
  }

  const issues: DoneError[] = [];
  const hrefRe = /\bhref\s*=\s*["'](#[^"']*)["']/g;
  let hrefMatch = hrefRe.exec(html);
  while (hrefMatch !== null) {
    const href = hrefMatch[1] ?? '';
    const lineno = html.slice(0, hrefMatch.index).split('\n').length;
    if (href === '#') {
      issues.push({
        message: 'Anchor href="#" has no real destination; use a button for placeholder actions.',
        lineno,
        source: 'html',
      });
    } else if (!href.startsWith('#/')) {
      const targetId = href.slice(1);
      if (!ids.has(targetId)) {
        issues.push({
          message: `Anchor href="${href}" targets no element id="${targetId}"; use a button unless the destination exists.`,
          lineno,
          source: 'html',
        });
      }
    }
    hrefMatch = hrefRe.exec(html);
  }
  return issues;
}

function isFullHtmlDocument(src: string): boolean {
  return (
    /<!doctype\s+html/i.test(src) ||
    /<html[\s>]/i.test(src) ||
    (/<head[\s>]/i.test(src) && /<body[\s>]/i.test(src))
  );
}

function isJsxShaped(src: string): boolean {
  if (isFullHtmlDocument(src)) return false;
  return (
    /ReactDOM\.createRoot\s*\(/.test(src) ||
    /\/\*\s*EDITMODE-BEGIN\s*\*\//.test(src) ||
    /(?:^|\n)\s*function\s+App\s*\(/.test(src) ||
    /(?:^|\n)\s*const\s+App\s*=/.test(src) ||
    /<[A-Z][A-Za-z0-9]*(?:\s|>|\/)/.test(src)
  );
}

const EXPR_START_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'of',
  'new',
  'await',
  'yield',
  'else',
  'do',
  'export',
  'default',
]);

const STMT_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

type JsxScanFrame =
  | {
      kind: 'js';
      braceDepth: number;
      lastToken: 'exprStart' | 'exprEnd';
      lastKeyword: string;
      afterDot: boolean;
      parenStack: Array<'stmt' | 'expr'>;
      returnTo?: 'jsxChildren' | 'jsxTag' | 'template';
    }
  | { kind: 'template' }
  | { kind: 'jsxTag'; tagName: string; lineno: number }
  | { kind: 'jsxChildren'; tagName: string; lineno: number };

interface JsxScanResult {
  issues: DoneError[];
  createRootOpenParens: number[];
}

function lineNumberAt(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (src[i] === '\n') line += 1;
  }
  return line;
}

function isIdentStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_$]/.test(ch);
}

function isIdentPart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_$]/.test(ch);
}

function isJsxTagChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_$.:-]/.test(ch);
}

function skipWsAndComments(src: string, start: number): number {
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch !== undefined && /\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return src.length;
      i = end + 2;
      continue;
    }
    break;
  }
  return i;
}

function scanJsxSource(
  src: string,
  stopOnZeroParen = false,
  startIndex = 0,
): JsxScanResult & { stopIndex: number } {
  const issues: DoneError[] = [];
  const createRootOpenParens: number[] = [];
  const counters = { '(': 0, '{': 0, '[': 0 };
  const stack: JsxScanFrame[] = [
    {
      kind: 'js',
      braceDepth: 0,
      lastToken: 'exprStart',
      lastKeyword: '',
      afterDot: false,
      parenStack: [],
    },
  ];
  let prevIdent = '';
  let prevWasReactDomDot = false;

  const setParentJsExprEnd = (): void => {
    const top = stack[stack.length - 1];
    if (top?.kind === 'js') {
      top.lastToken = 'exprEnd';
      top.lastKeyword = '';
      top.afterDot = false;
    }
  };

  for (let i = startIndex; i < src.length; i += 1) {
    const frame = stack[stack.length - 1];
    if (!frame) break;
    const ch = src[i] ?? '';
    const next = src[i + 1];

    if (frame.kind === 'template') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '`') {
        stack.pop();
        setParentJsExprEnd();
        continue;
      }
      if (ch === '$' && next === '{') {
        counters['{'] += 1;
        i += 1;
        stack.push({
          kind: 'js',
          braceDepth: 1,
          lastToken: 'exprStart',
          lastKeyword: '',
          afterDot: false,
          parenStack: [],
          returnTo: 'template',
        });
      }
      continue;
    }

    if (frame.kind === 'jsxTag') {
      if (/\s/.test(ch)) continue;
      if (ch === '/' && next === '/') {
        while (i < src.length && src[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        const end = src.indexOf('*/', i + 2);
        if (end < 0) {
          issues.push({
            message: 'Unterminated block comment inside JSX tag.',
            lineno: lineNumberAt(src, i),
            source: 'syntax',
          });
          i = src.length;
          break;
        }
        i = end + 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const close = src.indexOf(ch, i + 1);
        if (close < 0) {
          issues.push({
            message: 'Unterminated JSX attribute string.',
            lineno: lineNumberAt(src, i),
            source: 'syntax',
          });
          i = src.length;
          break;
        }
        i = close;
        continue;
      }
      if (ch === '{') {
        counters['{'] += 1;
        stack.push({
          kind: 'js',
          braceDepth: 1,
          lastToken: 'exprStart',
          lastKeyword: '',
          afterDot: false,
          parenStack: [],
          returnTo: 'jsxTag',
        });
        continue;
      }
      if (ch === '/' && next === '>') {
        stack.pop();
        setParentJsExprEnd();
        i += 1;
        continue;
      }
      if (ch === '>') {
        stack[stack.length - 1] = {
          kind: 'jsxChildren',
          tagName: frame.tagName,
          lineno: frame.lineno,
        };
      }
      continue;
    }

    if (frame.kind === 'jsxChildren') {
      if (ch === '{') {
        counters['{'] += 1;
        stack.push({
          kind: 'js',
          braceDepth: 1,
          lastToken: 'exprStart',
          lastKeyword: '',
          afterDot: false,
          parenStack: [],
          returnTo: 'jsxChildren',
        });
        continue;
      }
      if (ch === '<') {
        if (next === '/') {
          let j = i + 2;
          while (j < src.length && /\s/.test(src[j] ?? '')) j += 1;
          const nameStart = j;
          while (j < src.length && isJsxTagChar(src[j])) j += 1;
          const closeName = src.slice(nameStart, j);
          while (j < src.length && /\s/.test(src[j] ?? '')) j += 1;
          if (src[j] === '>') {
            let matchIdx = -1;
            for (let k = stack.length - 1; k >= 0; k -= 1) {
              const candidate = stack[k];
              if (candidate?.kind !== 'jsxChildren') break;
              if (candidate.tagName === closeName) {
                matchIdx = k;
                break;
              }
            }
            if (matchIdx >= 0) {
              for (let k = stack.length - 1; k > matchIdx; k -= 1) {
                const unclosed = stack[k];
                if (unclosed?.kind === 'jsxChildren') {
                  issues.push({
                    message: unclosed.tagName
                      ? `Unclosed JSX tag <${unclosed.tagName}>.`
                      : 'Unclosed JSX fragment <>.',
                    lineno: unclosed.lineno,
                    source: 'syntax',
                  });
                }
              }
              stack.length = matchIdx;
              setParentJsExprEnd();
            } else {
              issues.push({
                message: closeName
                  ? `Closing </${closeName}> without matching JSX open tag.`
                  : 'Closing </> without matching JSX fragment.',
                lineno: lineNumberAt(src, i),
                source: 'syntax',
              });
            }
            i = j;
            continue;
          }
        } else {
          let j = i + 1;
          while (j < src.length && /\s/.test(src[j] ?? '')) j += 1;
          if (src[j] === '>') {
            stack.push({ kind: 'jsxChildren', tagName: '', lineno: lineNumberAt(src, i) });
            i = j;
            continue;
          }
          if (isIdentStart(src[j])) {
            const nameStart = j;
            while (j < src.length && isJsxTagChar(src[j])) j += 1;
            const tagName = src.slice(nameStart, j);
            stack.push({ kind: 'jsxTag', tagName, lineno: lineNumberAt(src, i) });
            i = j - 1;
            continue;
          }
        }
      }
      continue;
    }

    // JS mode
    if (/\s/.test(ch)) continue;
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) {
        issues.push({
          message: 'Unterminated block comment.',
          lineno: lineNumberAt(src, i),
          source: 'syntax',
        });
        i = src.length;
        break;
      }
      i = end + 1;
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'") {
      const startLine = lineNumberAt(src, i);
      let closed = false;
      for (i += 1; i < src.length; i += 1) {
        const cur = src[i];
        if (cur === '\\') {
          i += 1;
          continue;
        }
        if (cur === ch) {
          closed = true;
          break;
        }
        if (cur === '\n') break;
      }
      if (!closed) {
        issues.push({
          message: 'Unterminated string literal.',
          lineno: startLine,
          source: 'syntax',
        });
      }
      frame.lastToken = 'exprEnd';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }

    // Template literals
    if (ch === '`') {
      stack.push({ kind: 'template' });
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }

    // Regex literal vs division operator
    if (ch === '/') {
      if (frame.lastToken === 'exprStart') {
        const startLine = lineNumberAt(src, i);
        let inCharClass = false;
        let closed = false;
        for (i += 1; i < src.length; i += 1) {
          const cur = src[i];
          if (cur === '\\') {
            if (src[i + 1] === '\n' || i + 1 >= src.length) break;
            i += 1;
            continue;
          }
          if (cur === '\n') break;
          if (cur === '[') {
            inCharClass = true;
            continue;
          }
          if (cur === ']') {
            inCharClass = false;
            continue;
          }
          if (cur === '/' && !inCharClass) {
            closed = true;
            while (i + 1 < src.length && /[a-zA-Z]/.test(src[i + 1] ?? '')) i += 1;
            break;
          }
        }
        if (!closed) {
          issues.push({
            message: 'Unterminated regular expression literal.',
            lineno: startLine,
            source: 'syntax',
          });
        }
        frame.lastToken = 'exprEnd';
        frame.lastKeyword = '';
        frame.afterDot = false;
      } else {
        if (next === '=') i += 1;
        frame.lastToken = 'exprStart';
        frame.lastKeyword = '';
        frame.afterDot = false;
      }
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }

    // JSX opening tag or fragment in expression-start position
    if (ch === '<' && frame.lastToken === 'exprStart') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j] ?? '')) j += 1;
      if (src[j] === '>') {
        stack.push({ kind: 'jsxChildren', tagName: '', lineno: lineNumberAt(src, i) });
        i = j;
        prevIdent = '';
        prevWasReactDomDot = false;
        continue;
      }
      if (isIdentStart(src[j])) {
        const nameStart = j;
        while (j < src.length && isJsxTagChar(src[j])) j += 1;
        const tagName = src.slice(nameStart, j);
        stack.push({ kind: 'jsxTag', tagName, lineno: lineNumberAt(src, i) });
        i = j - 1;
        prevIdent = '';
        prevWasReactDomDot = false;
        continue;
      }
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      const start = i;
      while (i + 1 < src.length && isIdentPart(src[i + 1])) i += 1;
      const word = src.slice(start, i + 1);
      const wasAfterDot = frame.afterDot;
      frame.afterDot = false;
      if (!wasAfterDot && EXPR_START_KEYWORDS.has(word)) {
        frame.lastToken = 'exprStart';
      } else {
        frame.lastToken = 'exprEnd';
      }
      frame.lastKeyword = wasAfterDot ? '' : word;
      if (wasAfterDot && prevIdent === 'ReactDOM' && word === 'createRoot') {
        prevWasReactDomDot = true;
      } else {
        prevWasReactDomDot = false;
      }
      prevIdent = word;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      while (i + 1 < src.length && /[0-9a-zA-Z_.]/.test(src[i + 1] ?? '')) i += 1;
      frame.lastToken = 'exprEnd';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }

    // Delimiters
    if (ch === '(') {
      if (prevWasReactDomDot) {
        createRootOpenParens.push(i);
      }
      counters['('] += 1;
      frame.parenStack.push(STMT_PAREN_KEYWORDS.has(frame.lastKeyword) ? 'stmt' : 'expr');
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if (ch === ')') {
      counters['('] -= 1;
      const parenKind = frame.parenStack.pop() ?? 'expr';
      frame.lastToken = parenKind === 'stmt' ? 'exprStart' : 'exprEnd';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      if (stopOnZeroParen && stack.length === 1 && counters['('] === 0) {
        return { issues, createRootOpenParens, stopIndex: i };
      }
      continue;
    }
    if (ch === '[') {
      counters['['] += 1;
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if (ch === ']') {
      counters['['] -= 1;
      frame.lastToken = 'exprEnd';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if (ch === '{') {
      counters['{'] += 1;
      frame.braceDepth += 1;
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if (ch === '}') {
      counters['{'] -= 1;
      frame.braceDepth -= 1;
      prevIdent = '';
      prevWasReactDomDot = false;
      if (frame.braceDepth === 0 && frame.returnTo !== undefined) {
        stack.pop();
        continue;
      }
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      frame.afterDot = false;
      continue;
    }

    // Operators and punctuation
    if (ch === '=' && next === '>') {
      i += 1;
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      i += 1;
      frame.lastKeyword = '';
      frame.afterDot = false;
      prevIdent = '';
      prevWasReactDomDot = false;
      continue;
    }
    if (ch === '.') {
      frame.afterDot = true;
      frame.lastToken = 'exprStart';
      frame.lastKeyword = '';
      prevWasReactDomDot = false;
      continue;
    }

    frame.lastToken = 'exprStart';
    frame.lastKeyword = '';
    frame.afterDot = false;
    prevIdent = '';
    prevWasReactDomDot = false;
  }

  if (stopOnZeroParen) {
    return { issues, createRootOpenParens, stopIndex: -1 };
  }

  for (let k = stack.length - 1; k >= 1; k -= 1) {
    const remaining = stack[k];
    if (remaining?.kind === 'template') {
      issues.push({ message: 'Unterminated template literal.', source: 'syntax' });
    } else if (remaining?.kind === 'jsxTag' || remaining?.kind === 'jsxChildren') {
      issues.push({
        message: remaining.tagName
          ? `Unclosed JSX tag <${remaining.tagName}>.`
          : 'Unclosed JSX fragment <>.',
        lineno: remaining.lineno,
        source: 'syntax',
      });
    }
  }
  if (counters['('] !== 0) {
    issues.push({
      message: `Unbalanced parentheses: ${counters['(']} extra '(' (negative = extra ')').`,
      source: 'syntax',
    });
  }
  if (counters['{'] !== 0) {
    issues.push({
      message: `Unbalanced braces: ${counters['{']} extra '{' (negative = extra '}').`,
      source: 'syntax',
    });
  }
  if (counters['['] !== 0) {
    issues.push({
      message: `Unbalanced brackets: ${counters['[']} extra '[' (negative = extra ']').`,
      source: 'syntax',
    });
  }

  return { issues, createRootOpenParens, stopIndex: -1 };
}

function findLastCreateRootRenderEnd(src: string, createRootOpenParens: readonly number[]): number {
  let lastEnd = -1;
  for (const openCreateRoot of createRootOpenParens) {
    const closeCreateRoot = scanJsxSource(src, true, openCreateRoot).stopIndex;
    if (closeCreateRoot < 0) continue;
    let pos = skipWsAndComments(src, closeCreateRoot + 1);
    if (src[pos] !== '.') continue;
    pos = skipWsAndComments(src, pos + 1);
    if (!src.startsWith('render', pos) || isIdentPart(src[pos + 6])) continue;
    pos = skipWsAndComments(src, pos + 6);
    if (src[pos] !== '(') continue;
    const closeRender = scanJsxSource(src, true, pos).stopIndex;
    if (closeRender < 0) continue;
    pos = skipWsAndComments(src, closeRender + 1);
    if (src[pos] === ';') pos += 1;
    lastEnd = pos;
  }
  return lastEnd;
}

/**
 * Cheap structural JSX sanity check — catches the 90% of agent mistakes that
 * break Babel compile before the 3-second runtime BrowserWindow load even
 * has a chance. These are SYNCHRONOUS and deterministic so they surface in
 * every `done` call, not just when the error happens on first paint.
 *
 * Only fires for JSX-shaped artifacts. Pure HTML (legacy pastes, tests) is
 * skipped — those have their own checks via findUnclosedTags etc.
 */
function findJsxStructuralIssues(src: string): DoneError[] {
  // Plain HTML files are first-class for legacy sources and imported files.
  // New generated designs default to App.jsx, but HTML should not be coerced
  // into React just to satisfy JSX-only checks.
  // Skip the JSX structural checks entirely when the source looks like an
  // HTML document, otherwise the "missing ReactDOM.createRoot" error trains
  // the agent to rewrite the file as React, which is a regression.
  if (!isJsxShaped(src)) return [];

  const issues: DoneError[] = [];

  // Markdown code fences that sometimes leak when the agent slips into prose
  // mode and wraps JSX in ```jsx ... ```.
  const fenceMatch = src.match(/^```/m);
  if (fenceMatch) {
    const lineno = src.slice(0, fenceMatch.index ?? 0).split('\n').length;
    issues.push({
      message: 'Leftover markdown code fence (```) inside JSX — remove it.',
      lineno,
      source: 'syntax',
    });
  }

  const scan = scanJsxSource(src);
  issues.push(...scan.issues);

  // Required JSX anchors — without them the runtime can't mount.
  if (scan.createRootOpenParens.length === 0) {
    const legacyRender = /(?:^|\n)\s*render\s*\(\s*<([A-Z][A-Za-z0-9]*)\b/.exec(src);
    issues.push({
      message:
        legacyRender !== null
          ? `Legacy render(<${legacyRender[1]} />) helper is not available. Define function App() and mount with ReactDOM.createRoot(document.getElementById('root')).render(<App />).`
          : 'Missing ReactDOM.createRoot(...) call — the artifact will not mount.',
      source: 'syntax',
    });
  }
  if (!/(?:function\s+App\s*\(|const\s+App\s*=|let\s+App\s*=)/.test(src)) {
    issues.push({
      message: 'Missing `function App()` or `const App = ...` declaration.',
      source: 'syntax',
    });
  }

  // After the final ReactDOM.createRoot(...).render(...) call there should
  // only be whitespace or comments. Stray tokens here are the exact failure
  // mode that produced "Unexpected token (line:0)" in production.
  const lastRenderEnd = findLastCreateRootRenderEnd(src, scan.createRootOpenParens);
  if (lastRenderEnd >= 0) {
    const tail = src.slice(lastRenderEnd);
    const stripped = tail
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/[^\n]*$/gm, '')
      .trim();
    if (stripped.length > 0) {
      const lineno = lineNumberAt(src, lastRenderEnd);
      issues.push({
        message: `Unexpected content after ReactDOM.createRoot(...).render(...): "${stripped.slice(0, 80)}${stripped.length > 80 ? '…' : ''}"`,
        lineno,
        source: 'syntax',
      });
    }
  }

  return issues;
}

export function makeDoneTool(
  fs: TextEditorFsCallbacks,
  runtimeVerify?: DoneRuntimeVerifier,
  opts: DoneToolOptions = {},
): AgentTool<typeof DoneParams, DoneDetails> {
  return {
    name: 'done',
    label: 'Done — self-check',
    description:
      'Call when you believe the artifact is complete. The host runs static ' +
      'syntax checks AND loads the file in an isolated runtime to capture ' +
      'console errors / load failures, then replies with ' +
      '`{ status: "ok" | "has_errors", errors: [...] }`. If errors come back, ' +
      'fix them with str_replace_based_edit_tool and call `done` again. ' +
      'Stop calling once status is "ok" or after 3 error rounds. If errors still ' +
      'remain with a valid artifact after those repair rounds, the host may ' +
      'keep the latest artifact but will surface warnings to the user.',
    parameters: DoneParams,
    async execute(_id, params, signal): Promise<AgentToolResult<DoneDetails>> {
      signal?.throwIfAborted();
      const path = resolveDonePath(fs, params.path);
      const file = fs.view(path);
      if (file === null) {
        const details: DoneDetails = {
          status: 'has_errors',
          path,
          errors: [{ message: `File not found: ${path}`, source: 'fs' }],
          ...(params.summary !== undefined ? { summary: params.summary } : {}),
        };
        return {
          content: [{ type: 'text', text: `has_errors\n- File not found: ${path}` }],
          details,
        };
      }
      if (path === DESIGN_MD_ENTRY) {
        const { errors, warnings } = validateDesignMdContent(file.content);
        const status: DoneDetails['status'] = errors.length === 0 ? 'ok' : 'has_errors';
        const details: DoneDetails = {
          status,
          path,
          errors,
          ...(warnings.length > 0 ? { warnings } : {}),
          ...(params.summary !== undefined ? { summary: params.summary } : {}),
        };
        const text =
          status === 'ok'
            ? warnings.length > 0
              ? 'ok — DESIGN.md has no blocking errors; non-blocking metadata warnings remain.'
              : 'ok — DESIGN.md is valid Google design.md.'
            : `has_errors\n${errors.map((e) => `- ${e.message}`).join('\n')}`;
        return { content: [{ type: 'text', text: text + formatWarnings(warnings) }], details };
      }
      const designFindings = designMdWorkspaceFindings(fs, path);
      const errors: DoneError[] = [
        ...findJsxStructuralIssues(file.content),
        ...(isJsxShaped(file.content) ? [] : findUnclosedTags(file.content)),
        ...findDuplicateIds(file.content),
        ...findMissingAlt(file.content),
        ...findBrokenHashLinks(file.content),
        ...(opts.requireDesignMd ? requiredDesignMdErrors(fs, path) : []),
        ...designFindings.errors,
      ];
      const warnings: DoneError[] = [...designFindings.warnings];
      if (runtimeVerify && isRenderableDesignSourcePath(path)) {
        try {
          const runtime = await runtimeVerify(file.content, {
            path,
            ...(signal ? { signal } : {}),
          });
          signal?.throwIfAborted();
          errors.push(...runtime.errors);
          warnings.push(...runtime.warnings);
        } catch (err) {
          signal?.throwIfAborted();
          errors.push({
            message: `Runtime verifier failed: ${err instanceof Error ? err.message : String(err)}`,
            source: 'runtime',
          });
        }
      }
      const status: DoneDetails['status'] = errors.length === 0 ? 'ok' : 'has_errors';
      const details: DoneDetails = {
        status,
        path,
        errors,
        ...(warnings.length > 0 ? { warnings } : {}),
        ...(params.summary !== undefined ? { summary: params.summary } : {}),
      };
      const hasLayoutAdvice = warnings.some((warning) => warning.source === LAYOUT_WARNING_SOURCE);
      const text =
        status === 'ok'
          ? [
              runtimeVerify
                ? 'ok — no syntactic or runtime issues detected.'
                : 'ok — no syntactic issues detected. (Runtime verification not configured in this host.)',
              '',
              ...(hasLayoutAdvice ? LAYOUT_ADVICE_LINES : STOP_LINES),
            ].join('\n')
          : `has_errors\n${errors.map((e) => `- ${e.source ? `${e.source}: ` : ''}${e.message}${e.lineno ? ` (line ${e.lineno})` : ''}`).join('\n')}`;
      return {
        content: [{ type: 'text', text: text + formatWarnings(warnings) }],
        details,
      };
    },
  };
}
