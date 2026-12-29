import {
  collapseWhitespace,
  decodeHtmlEntities,
  extractHtmlElementInner,
  getHtmlAttribute,
  removeHtmlComments,
  removeHtmlElementBlocks,
  stripHtmlTags,
} from '@open-codesign/shared/html-utils';
import type { ExportResult } from './index';
import {
  type BrowserRenderOptions,
  buildExportHtmlDocument,
  renderArtifactBodyHtml,
  shouldRenderForStaticDom,
} from './rendered-html';

export interface MarkdownMeta {
  title?: string;
  schemaVersion: 1;
}

export interface ExportMarkdownOptions extends BrowserRenderOptions {
  meta?: Partial<MarkdownMeta>;
}

export async function exportMarkdown(
  artifactSource: string,
  destinationPath: string,
  opts: ExportMarkdownOptions = {},
): Promise<ExportResult> {
  const fs = await import('node:fs/promises');
  const html = shouldRenderForStaticDom(artifactSource, opts)
    ? await renderArtifactBodyHtml(artifactSource, {
        ...opts,
        injectTailwind: opts.injectTailwind ?? false,
      })
    : await buildExportHtmlDocument(artifactSource, opts);
  const md = htmlToMarkdown(html, {
    title: opts.meta?.title ?? deriveTitle(html),
    schemaVersion: 1,
  });
  await fs.writeFile(destinationPath, md, 'utf8');
  const stat = await fs.stat(destinationPath);
  return { bytes: stat.size, path: destinationPath };
}

/**
 * Convert a small subset of HTML to Markdown using regex passes. We never aim
 * for perfect parity — anything we cannot map cleanly is dropped. The output
 * always begins with a YAML frontmatter block carrying the schemaVersion so
 * older readers can refuse to parse a future bump.
 */
export function htmlToMarkdown(html: string, meta: MarkdownMeta): string {
  const frontmatter = renderFrontmatter(meta);
  const body = convertBody(html ?? '');
  const combined = body ? `${frontmatter}\n${body}` : frontmatter;
  return `${combined.trimEnd()}\n`;
}

function renderFrontmatter(meta: MarkdownMeta): string {
  const lines = ['---'];
  if (meta.title) lines.push(`title: ${escapeYaml(meta.title)}`);
  lines.push(`schemaVersion: ${meta.schemaVersion}`);
  lines.push('---');
  return `${lines.join('\n')}\n`;
}

// YAML 1.2 reserved indicator chars that, at the start of a plain scalar,
// change parsing (sequence/flow/anchor/alias/directive/etc). Strings with
// leading/trailing whitespace also need quoting to round-trip correctly.
const YAML_LEADING_INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`]/;
const YAML_NEEDS_QUOTING = /[:#"'\n]/;

function escapeYaml(value: string): string {
  if (
    YAML_NEEDS_QUOTING.test(value) ||
    YAML_LEADING_INDICATOR.test(value) ||
    value !== value.trim()
  ) {
    return JSON.stringify(value);
  }
  return value;
}

function deriveTitle(html: string): string {
  const title = extractHtmlElementInner(html ?? '', 'title');
  if (title) return decodeEntities(stripTags(title)).trim();
  const h1 = extractHtmlElementInner(html ?? '', 'h1');
  if (h1) return decodeEntities(stripTags(h1)).trim();
  return 'open-codesign export';
}

function convertInlineEmphasis(html: string): string {
  let out = html;
  out = out.replace(
    /<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (_m, _t, inner: string) => `**${stripTags(inner).trim()}**`,
  );
  out = out.replace(
    /<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (_m, _t, inner: string) => `*${stripTags(inner).trim()}*`,
  );
  return out;
}

function stripCodeHtmlTags(input: string): string {
  let out = '';
  let inTag = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '<') {
      const next = input[i + 1] ?? '';
      const code = next.toLowerCase().charCodeAt(0);
      const startsTag = next === '/' || next === '!' || next === '?' || (code >= 97 && code <= 122);
      if (!startsTag) {
        out += ch;
        continue;
      }
      inTag = true;
      continue;
    }
    if (ch === '>' && inTag) {
      inTag = false;
      continue;
    }
    if (!inTag) out += ch;
  }
  return out;
}

function formatFencedCode(code: string): string {
  const normalized = code.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
  const runs = normalized.match(/`+/g);
  const maxRun = runs ? Math.max(...runs.map((run) => run.length)) : 0;
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  return `${fence}\n${normalized}\n${fence}`;
}

function formatInlineCode(code: string): string {
  const normalized = code.replace(/\r?\n/g, ' ').trim();
  if (!normalized) return '``';
  const runs = normalized.match(/`+/g);
  const maxRun = runs ? Math.max(...runs.map((run) => run.length)) : 0;
  const fence = '`'.repeat(maxRun + 1);
  const needsPadding = normalized.startsWith('`') || normalized.endsWith('`');
  return needsPadding ? `${fence} ${normalized} ${fence}` : `${fence}${normalized}${fence}`;
}

function formatMarkdownDestination(url: string): string {
  return url.replace(
    /[\s()<>]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
}

function convertBody(html: string): string {
  let out = html;
  out = removeHtmlElementBlocks(out, 'head');
  out = removeHtmlElementBlocks(out, 'script');
  out = removeHtmlElementBlocks(out, 'style');
  out = removeHtmlComments(out);

  let sentinel = 'CODESIGNMDPLACEHOLDER';
  while (out.includes(sentinel)) sentinel += 'X';
  const placeholders: Array<{ token: string; value: string }> = [];
  const stash = (value: string): string => {
    const token = `${sentinel}${placeholders.length}END`;
    placeholders.push({ token, value });
    return token;
  };
  const restore = (text: string): string => {
    let restored = text;
    for (let i = placeholders.length - 1; i >= 0; i -= 1) {
      const entry = placeholders[i];
      if (!entry) continue;
      restored = restored.split(entry.token).join(entry.value);
    }
    return restored;
  };

  out = out.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const text = decodeEntities(stripCodeHtmlTags(inner));
    return `\n\n${stash(formatFencedCode(text))}\n\n`;
  });
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const text = decodeEntities(stripCodeHtmlTags(inner));
    return stash(formatInlineCode(text));
  });

  out = out.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const src = getHtmlAttribute(attrs, 'src') ?? '';
    const alt = decodeEntities(getHtmlAttribute(attrs, 'alt') ?? '');
    const safeSrc = sanitizeUrl(src, 'image');
    return safeSrc ? stash(`![${alt}](${formatMarkdownDestination(safeSrc)})`) : '';
  });

  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
    const href = getHtmlAttribute(attrs, 'href');
    const text = decodeEntities(stripTags(convertInlineEmphasis(inner))).trim();
    if (href === null) return stash(text);
    const safeHref = sanitizeUrl(href, 'link');
    if (!safeHref) return stash(text);
    return stash(`[${text || safeHref}](${formatMarkdownDestination(safeHref)})`);
  });

  out = out.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner: string) => {
    const rendered = renderTable(inner, restore);
    return rendered ? `\n\n${stash(rendered)}\n\n` : '';
  });

  out = convertInlineEmphasis(out);

  out = out.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    const hashes = '#'.repeat(Number(level));
    return `\n\n${hashes} ${stripTags(inner).trim()}\n\n`;
  });

  out = out.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner: string) =>
    renderList(inner, false),
  );
  out = out.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner: string) =>
    renderList(inner, true),
  );

  out = out.replace(/<br\s*\/?>(\s*)/gi, '  \n');
  out = out.replace(
    /<p\b[^>]*>([\s\S]*?)<\/p>/gi,
    (_m, inner: string) => `\n\n${stripTags(inner).trim()}\n\n`,
  );

  out = stripTags(out);
  out = decodeEntities(out);
  out = out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return restore(out);
}

function renderList(inner: string, ordered: boolean): string {
  const items: string[] = [];
  const re = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null = re.exec(inner);
  let i = 1;
  while (m !== null) {
    const text = stripTags(m[1] ?? '')
      .trim()
      .split('\n')
      .map((line) => collapseWhitespace(line).trim())
      .join(' ');
    const prefix = ordered ? `${i}.` : '-';
    items.push(`${prefix} ${text}`);
    i += 1;
    m = re.exec(inner);
  }
  return `\n\n${items.join('\n')}\n\n`;
}

function renderTable(inner: string, restore: (value: string) => string): string {
  const rows: string[][] = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null = trRe.exec(inner);
  while (rowMatch !== null) {
    const cells: string[] = [];
    const cellRe = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
    let cellMatch: RegExpExecArray | null = cellRe.exec(rowMatch[1] ?? '');
    while (cellMatch !== null) {
      const decodedProse = decodeEntities(stripTags(convertInlineEmphasis(cellMatch[1] ?? '')));
      const cell = escapeMarkdownTableCell(collapseWhitespace(restore(decodedProse)).trim());
      cells.push(cell);
      cellMatch = cellRe.exec(rowMatch[1] ?? '');
    }
    if (cells.length > 0) rows.push(cells);
    rowMatch = trRe.exec(inner);
  }
  if (rows.length === 0) return '';

  const width = Math.max(...rows.map((row) => row.length));
  const padded = rows.map((row) => [
    ...row,
    ...Array.from({ length: width - row.length }, () => ''),
  ]);
  const header = padded[0] ?? [];
  const separator = Array.from({ length: width }, () => '---');
  const body = padded.slice(1);
  return [header, separator, ...body].map((row) => `| ${row.join(' | ')} |`).join('\n');
}

function escapeMarkdownTableCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

function stripTags(input: string): string {
  return stripHtmlTags(input);
}

/**
 * Allowlist URL schemes for exported Markdown. Anything outside the safe set
 * (http/https/mailto, relative URLs, fragments) returns null so the caller can
 * drop the link wrapper. Inline `data:image/*` is permitted for images only.
 */
export function sanitizeUrl(raw: string, kind: 'link' | 'image'): string | null {
  const decoded = decodeHtmlEntities(raw);
  const output = stripControlChars(decoded).trim();
  if (!output) return null;

  let encodedScheme: string | null = null;
  const colonIdx = output.indexOf(':');
  if (colonIdx > 0) {
    const schemePart = output.slice(0, colonIdx);
    if (hasPercentEncodedByte(schemePart)) {
      try {
        const decodedScheme = stripControlChars(decodeURIComponent(schemePart)).trim();
        encodedScheme = urlScheme(`${decodedScheme}:`);
      } catch {
        // Leave probe untouched; the scheme parser below catches unsafe forms.
      }
    }
  }

  const scheme = urlScheme(output) ?? encodedScheme;
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return output;
  if (kind === 'image' && isAllowedImageDataUrl(output)) {
    return output;
  }
  if (scheme !== null) return null;
  return output;
}

function hasPercentEncodedByte(value: string): boolean {
  for (let i = 0; i + 2 < value.length; i += 1) {
    if (value[i] !== '%') continue;
    if (isHex(value[i + 1] ?? '') && isHex(value[i + 2] ?? '')) return true;
  }
  return false;
}

function isHex(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function urlScheme(value: string): string | null {
  const colon = value.indexOf(':');
  if (colon <= 0) return null;
  const first = value.charCodeAt(0);
  const startsAlpha = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
  if (!startsAlpha) return null;
  for (let i = 1; i < colon; i += 1) {
    const code = value.charCodeAt(i);
    const ok =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      value[i] === '+' ||
      value[i] === '.' ||
      value[i] === '-';
    if (!ok) return null;
  }
  return value.slice(0, colon).toLowerCase();
}

function isAllowedImageDataUrl(value: string): boolean {
  const lower = value.toLowerCase();
  if (!lower.startsWith('data:image/')) return false;
  const semi = lower.indexOf(';');
  if (semi < 0) return false;
  const mime = lower.slice('data:image/'.length, semi);
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg+xml', 'avif', 'bmp'].includes(mime);
}

function decodeEntities(input: string): string {
  return decodeHtmlEntities(input);
}

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) continue;
    out += input[i];
  }
  return out;
}
