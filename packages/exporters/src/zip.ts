import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import {
  collectLocalAssetsFromHtml,
  type LocalAssetOptions,
  readCanonicalWorkspaceFile,
  rewriteCssLocalAssetReferences,
  rewriteHtmlLocalAssetReferences,
} from './assets';
import { buildHtmlDocument } from './html';
import type { ExportResult } from './index';
import { removeTempDirBestEffort } from './rendered-html';

export interface ZipAsset {
  /** Path inside the archive, e.g. `assets/logo.svg`. */
  path: string;
  /** Raw bytes or UTF-8 string. */
  content: Buffer | string;
}

export interface ExportZipOptions extends LocalAssetOptions {
  /** Extra files to bundle alongside `index.html` and the README. */
  assets?: ZipAsset[];
  /** Automatically bundle local src/href/url() references when assetBasePath is set. */
  collectLocalAssets?: boolean;
  /** Include the original source under source/<sourcePath>. Defaults to true. */
  includeSource?: boolean;
  /** Override the README banner. */
  readmeTitle?: string;
}

const README_TEMPLATE = (title: string, generatedAt: string) => `# ${title}

This bundle was exported from [open-codesign](https://github.com/OpenCoworkAI/open-codesign).

## Layout

\`\`\`
.
├── index.html      The exported design (open in any browser)
├── manifest.json   Machine-readable export metadata
├── source/         Original design source used for this export
├── DESIGN.md       Design system handoff file (when present in workspace)
├── assets/         Linked assets (images, fonts, scripts)
└── README.md       This file
\`\`\`

## Notes

- Generated: ${generatedAt}
- \`index.html\` is the portable rendered handoff.
- \`source/\` preserves the editable source used to produce this export.
`;

/**
 * Bundle a design source artifact + assets into a portable ZIP using `zip-lib`.
 * JSX sources are first exported as browser-openable `index.html`.
 *
 * Tier 1: deterministic layout (`index.html` at root, assets under `assets/`,
 * README at root). We pick zip-lib over yauzl/jszip because it ships ~80 KB,
 * MIT, zero deps, and handles streamed writes without buffering the whole
 * archive in memory (PRINCIPLES §1).
 */
export async function exportZip(
  artifactSource: string,
  destinationPath: string,
  opts: ExportZipOptions = {},
): Promise<ExportResult> {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const os = await import('node:os');
  const { Zip } = await import('zip-lib');

  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codesign-zip-'));
  try {
    const stagingResolved = path.resolve(stagingDir);
    const normalizeArchivePath = (rawPath: string): string => {
      // Normalize backslashes first: on POSIX `path.resolve` treats `\` as a
      // literal char, so a Windows-style ZIP entry like `..\..\etc\passwd`
      // would slip past the containment check unless rewritten to `/`.
      const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const localPath = path.resolve(stagingDir, normalized);
      const rel = path.relative(stagingResolved, localPath);
      if (!normalized || !rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new CodesignError(
          `ZIP export rejected unsafe asset path: ${rawPath}`,
          ERROR_CODES.EXPORTER_ZIP_UNSAFE_PATH,
        );
      }
      return rel.replace(/\\/g, '/');
    };

    // Reserve generated root entries up front (case-insensitively) so neither
    // collected workspace files nor caller-supplied assets can overwrite or
    // duplicate generated `index.html`, `README.md`, or `manifest.json`.
    const claimedKeys = new Set<string>(['index.html', 'readme.md', 'manifest.json']);
    const plannedEntries: Array<{ path: string; content: Buffer | string }> = [];

    let designMdBytes: Buffer | null = null;
    if (opts.assetRootPath) {
      try {
        const designMdFile = await readCanonicalWorkspaceFile(
          path.join(opts.assetRootPath, 'DESIGN.md'),
          opts.assetRootPath,
        );
        if (designMdFile !== null) {
          designMdBytes = designMdFile.content;
          claimedKeys.add('design.md');
          plannedEntries.push({
            path: 'DESIGN.md',
            content: designMdFile.content.toString('utf8'),
          });
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }

    if (opts.includeSource ?? true) {
      const sourcePath = sourceArchivePath(opts.sourcePath ?? 'App.jsx');
      claimedKeys.add(sourcePath.toLowerCase());
      plannedEntries.push({
        path: sourcePath,
        content: artifactSource,
      });
    }

    const collectedAssets =
      (opts.collectLocalAssets ?? true)
        ? await collectLocalAssetsFromHtml(artifactSource, opts)
        : [];
    const pathRewrites = new Map<string, string>();
    const plannedCollected: Array<{
      originalPath: string;
      archivePath: string;
      content: Buffer;
    }> = [];

    for (const asset of collectedAssets) {
      const normalized = normalizeArchivePath(asset.path);
      const key = normalized.toLowerCase();
      if (
        key === 'design.md' &&
        designMdBytes !== null &&
        Buffer.compare(asset.content, designMdBytes) === 0
      ) {
        continue;
      }
      if (claimedKeys.has(key)) {
        const disambiguated = allocateUniqueArchivePath(normalized, claimedKeys);
        claimedKeys.add(disambiguated.toLowerCase());
        pathRewrites.set(asset.path, disambiguated);
        plannedCollected.push({
          originalPath: asset.path,
          archivePath: disambiguated,
          content: asset.content,
        });
      } else {
        claimedKeys.add(key);
        plannedCollected.push({
          originalPath: asset.path,
          archivePath: normalized,
          content: asset.content,
        });
      }
    }

    for (const item of plannedCollected) {
      let content: Buffer | string = item.content;
      if (pathRewrites.size > 0 && path.extname(item.archivePath).toLowerCase() === '.css') {
        content = rewriteCssLocalAssetReferences(
          item.content.toString('utf8'),
          opts,
          item.originalPath,
          pathRewrites,
        );
      }
      plannedEntries.push({ path: item.archivePath, content });
    }

    for (const asset of opts.assets ?? []) {
      const normalized = normalizeArchivePath(asset.path);
      const key = normalized.toLowerCase();
      if (claimedKeys.has(key)) continue;
      claimedKeys.add(key);
      plannedEntries.push({ path: normalized, content: asset.content });
    }

    const exportSource =
      (opts.collectLocalAssets ?? true)
        ? rewriteHtmlLocalAssetReferences(artifactSource, opts, pathRewrites)
        : artifactSource;
    const exportHtml = buildHtmlDocument(exportSource, {
      prettify: false,
      sourcePath: opts.sourcePath,
    });

    const generatedAt = new Date().toISOString();
    const readme = README_TEMPLATE(opts.readmeTitle ?? 'open-codesign export', generatedAt);

    const nonManifestEntries: Array<{ path: string; content: Buffer | string }> = [
      { path: 'index.html', content: exportHtml },
      { path: 'README.md', content: readme },
      ...plannedEntries,
    ];
    const manifestFiles = [...nonManifestEntries.map((entry) => entry.path), 'manifest.json'].sort(
      (a, b) => a.localeCompare(b),
    );
    const manifestContent = `${JSON.stringify(
      {
        schemaVersion: 1,
        generatedAt,
        sourcePath: opts.sourcePath ?? 'App.jsx',
        files: manifestFiles,
      },
      null,
      2,
    )}\n`;
    const finalEntries: Array<{ path: string; content: Buffer | string }> = [
      ...nonManifestEntries,
      { path: 'manifest.json', content: manifestContent },
    ];

    const zip = new Zip();
    for (const entry of finalEntries) {
      const localPath = path.resolve(stagingDir, entry.path);
      await fs.mkdir(path.dirname(localPath), { recursive: true });
      await fs.writeFile(localPath, entry.content);
      zip.addFile(localPath, entry.path);
    }

    await zip.archive(destinationPath);
    const stat = await fs.stat(destinationPath);
    return { bytes: stat.size, path: destinationPath };
  } catch (err) {
    if (err instanceof CodesignError) throw err;
    throw new CodesignError(
      `ZIP export failed: ${err instanceof Error ? err.message : String(err)}`,
      ERROR_CODES.EXPORTER_ZIP_FAILED,
      { cause: err },
    );
  } finally {
    await removeTempDirBestEffort(stagingDir);
  }
}

function allocateUniqueArchivePath(candidate: string, claimedKeys: ReadonlySet<string>): string {
  const slash = candidate.lastIndexOf('/');
  const dir = slash >= 0 ? candidate.slice(0, slash + 1) : '';
  const base = slash >= 0 ? candidate.slice(slash + 1) : candidate;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  let suffix = 1;
  let next = `${dir}${stem}-${suffix}${ext}`;
  while (claimedKeys.has(next.toLowerCase())) {
    suffix += 1;
    next = `${dir}${stem}-${suffix}${ext}`;
  }
  return next;
}

function sourceArchivePath(sourcePath: string): string {
  const normalized = sourcePath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '');
  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(normalized) ||
    normalized.split('/').some((part) => part.length === 0 || part === '.' || part === '..')
  ) {
    return 'source/App.jsx';
  }
  return `source/${normalized}`;
}
