import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  collectCodebaseStyleExcerpts,
  DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
} from './codebase-style-excerpts';

const tempDirs: string[] = [];

async function makeRepo(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codesign-style-excerpts-'));
  tempDirs.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(root, relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content);
  }
  return root;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('collectCodebaseStyleExcerpts', () => {
  it('selects style-relevant files with relative paths only and marks excerpts untrusted', async () => {
    const root = await makeRepo({
      'tailwind.config.ts': 'export default { theme: { extend: {} } };',
      'src/styles/globals.css': 'body { color: #111; }',
      'src/styles/tokens.scss': '$brand: #ff0066;',
      'src/styles/theme.less': '@ink: #222;',
      'src/theme.ts': 'export const theme = { primary: "#123456" };',
      'src/design-tokens.json': '{"accent": "#00ff88"}',
      'package.json': JSON.stringify({
        name: 'demo-app',
        scripts: { deploy: 'API_KEY=super-secret-value ./deploy.sh' },
        dependencies: { tailwindcss: '^4.0.0' },
        devDependencies: { vite: '^6.0.0' },
      }),
      'src/index.ts': 'export const app = 1;',
      'README.md': '# Hello',
    });

    const result = await collectCodebaseStyleExcerpts(root);

    expect(result.directoryName).toBe(path.basename(root));
    expect(result.truncated).toBe(false);
    expect(result.visitedFiles).toBe(9);
    const paths = result.excerpts.map((e) => e.relativePath);
    expect(paths).toContain('tailwind.config.ts');
    expect(paths).toContain('src/styles/globals.css');
    expect(paths).toContain('src/styles/tokens.scss');
    expect(paths).toContain('src/styles/theme.less');
    expect(paths).toContain('src/theme.ts');
    expect(paths).toContain('src/design-tokens.json');
    expect(paths).toContain('package.json');
    expect(paths).not.toContain('src/index.ts');
    expect(paths).not.toContain('README.md');

    for (const excerpt of result.excerpts) {
      expect(excerpt.untrusted).toBe(true);
      expect(path.isAbsolute(excerpt.relativePath)).toBe(false);
      expect(excerpt.relativePath).not.toContain(root);
      expect(excerpt.bytes).toBe(Buffer.byteLength(excerpt.content, 'utf8'));
    }

    // package.json should be sanitized so scripts/secrets do not leak.
    const pkgExcerpt = result.excerpts.find((e) => e.relativePath === 'package.json');
    expect(pkgExcerpt?.content).toContain('"tailwindcss"');
    expect(pkgExcerpt?.content).not.toContain('super-secret-value');
  });

  it('strictly excludes secret files even when names look style-related', async () => {
    const root = await makeRepo({
      '.env': 'SECRET=1',
      '.env.local': 'SECRET=2',
      '.env.theme': 'SECRET=3',
      'cert.pem': '-----BEGIN CERTIFICATE-----',
      'private.key': '-----BEGIN PRIVATE KEY-----',
      'secrets.json': '{"token":"abc"}',
      'src/secret-theme.css': ':root { --a: #fff; }',
      'secrets/tokens.css': ':root { --b: #fff; }',
      'credentials.json': '{"key":"xyz"}',
      'src/theme-credentials.ts': 'export const x = 1;',
      id_rsa: 'PRIVATE',
      'id_rsa.pub': 'PUBLIC',
      id_ed25519: 'PRIVATE',
      '.npmrc': '//registry/:_authToken=123',
      'src/styles/app.css': 'body { background: #fff; }',
    });

    const result = await collectCodebaseStyleExcerpts(root);

    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['src/styles/app.css']);
  });

  it('enforces maxFiles, maxFileBytes, and maxTotalBytes caps safely', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 12; i++) {
      files[`src/s${String(i).padStart(2, '0')}.css`] = `/* ${'x'.repeat(200)} */`;
    }
    const root = await makeRepo(files);

    const cappedCount = await collectCodebaseStyleExcerpts(root, {
      ...DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
      maxFiles: 8,
    });
    expect(cappedCount.excerpts).toHaveLength(8);
    expect(cappedCount.truncated).toBe(true);

    const cappedPerFile = await collectCodebaseStyleExcerpts(root, {
      ...DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
      maxFiles: 4,
      maxFileBytes: 50,
      maxTotalBytes: 120,
    });
    expect(cappedPerFile.truncated).toBe(true);
    expect(cappedPerFile.totalBytes).toBeLessThanOrEqual(120);
    for (const excerpt of cappedPerFile.excerpts) {
      expect(excerpt.bytes).toBeLessThanOrEqual(50);
    }
  });

  it('truncates multi-byte UTF-8 text cleanly without producing replacement characters', async () => {
    const root = await makeRepo({
      'src/theme.css': `/* ${'设计系统'.repeat(30)} */`,
    });
    const result = await collectCodebaseStyleExcerpts(root, {
      ...DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
      maxFileBytes: 20,
    });
    expect(result.excerpts).toHaveLength(1);
    const excerpt = result.excerpts[0];
    expect(excerpt?.truncated).toBe(true);
    expect(excerpt?.bytes).toBeLessThanOrEqual(20);
    expect(excerpt?.content).not.toContain('\uFFFD');
  });

  it('ignores node_modules and other ignored directories', async () => {
    const root = await makeRepo({
      'node_modules/pkg/theme.css': 'body { color: red; }',
      'dist/app.css': 'body { color: blue; }',
      'src/app.css': 'body { color: green; }',
    });
    const result = await collectCodebaseStyleExcerpts(root);
    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['src/app.css']);
  });

  it('rejects symlink/junction root directories and skips symlinked directories inside root', async () => {
    const outside = await makeRepo({ 'outside.css': 'body { color: red; }' });
    const root = await makeRepo({ 'inside.css': 'body { color: green; }' });
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const linkedRoot = path.join(os.tmpdir(), `codesign-linked-root-${Date.now()}`);
    tempDirs.push(linkedRoot);
    await symlink(root, linkedRoot, linkType);
    await symlink(outside, path.join(root, 'linked-dir'), linkType);

    await expect(collectCodebaseStyleExcerpts(linkedRoot)).rejects.toThrow(/symlink/i);

    const result = await collectCodebaseStyleExcerpts(root);
    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['inside.css']);
  });

  it.skipIf(process.platform === 'win32')('skips symlinked files inside root', async () => {
    const outside = await makeRepo({ 'outside.css': 'body { color: red; }' });
    const root = await makeRepo({ 'inside.css': 'body { color: green; }' });
    await symlink(path.join(outside, 'outside.css'), path.join(root, 'linked.css'));

    const result = await collectCodebaseStyleExcerpts(root);
    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['inside.css']);
  });

  it('excludes oversized (>64 KiB) package.json instead of falling through to raw unsanitized text', async () => {
    const oversizedPkg = JSON.stringify({
      name: 'oversized-app',
      scripts: { deploy: 'API_KEY=oversized-secret-value ./deploy.sh' },
      dependencies: { tailwindcss: '^4.0.0' },
      padding: 'x'.repeat(70_000),
    });
    const root = await makeRepo({
      'package.json': oversizedPkg,
      'src/styles/app.css': 'body { color: #111; }',
    });

    const result = await collectCodebaseStyleExcerpts(root);
    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['src/styles/app.css']);
    expect(result.excerpts.some((e) => e.content.includes('oversized-secret-value'))).toBe(false);
  });

  it('excludes malformed package.json instead of falling through to raw unsanitized text', async () => {
    const malformedPkg =
      '{"name":"broken","scripts":{"deploy":"TOKEN=malformed-secret-value"}, invalid-json';
    const root = await makeRepo({
      'package.json': malformedPkg,
      'src/styles/app.css': 'body { color: #222; }',
    });

    const result = await collectCodebaseStyleExcerpts(root);
    expect(result.excerpts.map((e) => e.relativePath)).toEqual(['src/styles/app.css']);
    expect(result.excerpts.some((e) => e.content.includes('malformed-secret-value'))).toBe(false);
  });
});
