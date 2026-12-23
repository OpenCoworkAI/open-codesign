import { describe, expect, it } from 'vitest';
import { makeTextEditorTool, type TextEditorFsCallbacks } from './text-editor.js';

function makeFs(content: string, extraFiles: Record<string, string> = {}): TextEditorFsCallbacks {
  const files = new Map<string, string>([['App.jsx', content], ...Object.entries(extraFiles)]);
  return makeMapFs(files);
}

function makeMapFs(files: Map<string, string>): TextEditorFsCallbacks {
  return {
    view: (path) => {
      const file = files.get(path);
      return file === undefined ? null : { content: file, numLines: file.split('\n').length };
    },
    create: (path, fileText) => {
      files.set(path, fileText);
      return { path };
    },
    strReplace: (path, oldStr, newStr) => {
      const current = files.get(path);
      if (current === undefined) throw new Error(`missing ${path}`);
      if (!current.includes(oldStr)) throw new Error(`old_str not found in ${path}`);
      files.set(path, current.replace(oldStr, newStr));
      return { path };
    },
    insert: (path, line, text) => {
      const current = files.get(path);
      if (current === undefined) throw new Error(`missing ${path}`);
      const lines = current.split('\n');
      lines.splice(line, 0, text);
      files.set(path, lines.join('\n'));
      return { path };
    },
    listDir: (dir) => {
      if (dir !== '.') return [];
      return Array.from(files.keys()).sort();
    },
  };
}

function makeEmptyFs(): TextEditorFsCallbacks {
  return makeMapFs(new Map());
}

describe('str_replace_based_edit_tool', () => {
  it('treats -1 range bounds as EOF instead of a full-file range', async () => {
    const tool = makeTextEditorTool(makeFs(['one', 'two', 'three'].join('\n')));

    const result = await tool.execute('call-1', {
      command: 'view',
      path: 'App.jsx',
      view_range: [-1, -1],
    });

    const first = result.content[0];
    expect(first?.type).toBe('text');
    const text = first?.type === 'text' ? first.text : '';
    expect(text).toContain('App.jsx · lines 3-3 of 3');
    expect(text).toContain('three');
    expect(text).not.toContain('one');
    expect(text).not.toContain('two');
  });

  it('rejects command-specific missing fields instead of silently defaulting them', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    await expect(
      tool.execute('call-1', {
        command: 'create',
        path: 'new.html',
      }),
    ).rejects.toThrow(/create requires file_text/);

    await expect(
      tool.execute('call-2', {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: 'one',
      }),
    ).rejects.toThrow(/str_replace requires new_str/);

    await expect(
      tool.execute('call-3', {
        command: 'insert',
        path: 'App.jsx',
        new_str: 'two',
      }),
    ).rejects.toThrow(/insert requires numeric insert_line/);
  });

  it('normalizes Windows path separators before touching the virtual workspace', async () => {
    const tool = makeTextEditorTool(makeMapFs(new Map([['src/App.jsx', 'one']])));

    const result = await tool.execute('call-1', {
      command: 'view',
      path: 'src\\App.jsx',
    });

    expect(result.details).toMatchObject({ command: 'view', path: 'src/App.jsx' });
    expect(result.content[0]?.type === 'text' ? result.content[0].text : '').toBe('one');
  });

  it('rejects absolute and traversal paths before reaching the virtual workspace', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    await expect(
      tool.execute('call-1', {
        command: 'view',
        path: '../App.jsx',
      }),
    ).rejects.toThrow(/workspace-relative/);

    await expect(
      tool.execute('call-2', {
        command: 'view',
        path: 'C:\\Users\\Musson\\App.jsx',
      }),
    ).rejects.toThrow(/workspace-relative/);

    await expect(
      tool.execute('call-3', {
        command: 'view',
        path: '/tmp/App.jsx',
      }),
    ).rejects.toThrow(/workspace-relative/);
  });

  it('returns a recoverable error when editing an existing file before viewing it', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    const result = await tool.execute('call-1', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'two',
    });

    const first = result.content[0];
    expect(first?.type).toBe('text');
    expect(first?.type === 'text' ? first.text : '').toContain(
      'View App.jsx before editing it in this run',
    );
  });

  it('allows str_replace after viewing the file', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    await tool.execute('call-1', { command: 'view', path: 'App.jsx' });
    const result = await tool.execute('call-2', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'two',
    });

    expect(result.details).toMatchObject({ command: 'str_replace', path: 'App.jsx' });
  });

  it('allows insert after a range view of the file', async () => {
    const tool = makeTextEditorTool(makeFs(['one', 'two'].join('\n')));

    await tool.execute('call-1', { command: 'view', path: 'App.jsx', view_range: [1, 1] });
    const result = await tool.execute('call-2', {
      command: 'insert',
      path: 'App.jsx',
      insert_line: 1,
      new_str: 'inserted',
    });

    expect(result.details).toMatchObject({ command: 'insert', path: 'App.jsx' });
  });

  it('allows mutating a file created in the same run without a separate view', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    await tool.execute('call-1', { command: 'create', path: 'new.jsx', file_text: 'alpha' });
    const result = await tool.execute('call-2', {
      command: 'str_replace',
      path: 'new.jsx',
      old_str: 'alpha',
      new_str: 'beta',
    });

    expect(result.details).toMatchObject({ command: 'str_replace', path: 'new.jsx' });
  });

  it('allows a complete first App.jsx create instead of forcing incremental writes', async () => {
    const tool = makeTextEditorTool(makeEmptyFs());
    const completeSource = [
      'function App() {',
      '  return <main>',
      ...Array.from({ length: 230 }, (_, i) => `    <section>Row ${i}</section>`),
      '  </main>;',
      '}',
      "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
    ].join('\n');

    const result = await tool.execute('complete-create', {
      command: 'create',
      path: 'App.jsx',
      file_text: completeSource,
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    expect(text).toContain('Created App.jsx');
    expect(result.details).toMatchObject({
      command: 'create',
      path: 'App.jsx',
      result: { path: 'App.jsx' },
    });
  });

  it('allows a compact first App.jsx create', async () => {
    const fs = makeEmptyFs();
    const tool = makeTextEditorTool(fs);

    const result = await tool.execute('small-create', {
      command: 'create',
      path: 'App.jsx',
      file_text:
        "function App() { return <main>Draft</main>; }\nReactDOM.createRoot(document.getElementById('root')).render(<App />);",
    });

    expect(result.content[0]?.type === 'text' ? result.content[0].text : '').toContain(
      'Created App.jsx',
    );
    expect(fs.view('App.jsx')).not.toBeNull();
  });

  it('blocks repeated failed exact edits until the agent rewrites the file', async () => {
    const tool = makeTextEditorTool(makeFs('one two three'));
    await tool.execute('view', { command: 'view', path: 'App.jsx' });

    for (let i = 0; i < 3; i += 1) {
      const result = await tool.execute(`miss-${i}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `missing-${i}`,
        new_str: 'replacement',
      });
      expect(result.content[0]?.type).toBe('text');
      expect(result.content[0]?.type === 'text' ? result.content[0].text : '').toContain(
        'Edit failed',
      );
    }

    const blocked = await tool.execute('blocked', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'ONE',
    });
    expect(blocked.content[0]?.type === 'text' ? blocked.content[0].text : '').toContain(
      'Too many failed exact edits',
    );

    await tool.execute('rewrite', {
      command: 'create',
      path: 'App.jsx',
      file_text: 'one two three',
    });
    const afterRewrite = await tool.execute('after-rewrite', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'ONE',
    });
    expect(afterRewrite.content[0]?.type === 'text' ? afterRewrite.content[0].text : '').toContain(
      'Edited App.jsx',
    );
  });

  it('does not treat workspace write failures as exact edit misses', async () => {
    const fs = makeFs('one');
    const originalReplace = fs.strReplace;
    let failOnce = true;
    fs.strReplace = (path, oldStr, newStr) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Workspace write-through failed for App.jsx: permission request timed out');
      }
      return originalReplace(path, oldStr, newStr);
    };
    const tool = makeTextEditorTool(fs);
    await tool.execute('view', { command: 'view', path: 'App.jsx' });

    const failed = await tool.execute('write-fail', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'two',
    });
    const failedText = failed.content[0]?.type === 'text' ? failed.content[0].text : '';
    expect(failedText).toContain('could not write App.jsx to the workspace');
    expect(failedText).toContain('Stop retrying this edit');

    const afterWriteRestored = await tool.execute('write-ok', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'one',
      new_str: 'two',
    });
    expect(
      afterWriteRestored.content[0]?.type === 'text' ? afterWriteRestored.content[0].text : '',
    ).toContain('Edited App.jsx');
  });

  it('does not tell the agent to re-read after workspace insert write failures', async () => {
    const fs = makeFs('jsx', { 'App.css': 'body {}' });
    const originalInsert = fs.insert;
    let failOnce = true;
    fs.insert = (path, line, text) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Workspace write-through failed for App.css: permission request timed out');
      }
      return originalInsert(path, line, text);
    };
    const tool = makeTextEditorTool(fs);
    await tool.execute('view-css', { command: 'view', path: 'App.css' });

    const failed = await tool.execute('insert-fail', {
      command: 'insert',
      path: 'App.css',
      insert_line: 1,
      new_str: '.card {}',
    });
    const failedText = failed.content[0]?.type === 'text' ? failed.content[0].text : '';
    expect(failedText).toContain('could not write App.css to the workspace');
    expect(failedText).not.toContain('Re-read the target range');

    const afterWriteRestored = await tool.execute('insert-ok', {
      command: 'insert',
      path: 'App.css',
      insert_line: 1,
      new_str: '.card {}',
    });
    expect(
      afterWriteRestored.content[0]?.type === 'text' ? afterWriteRestored.content[0].text : '',
    ).toContain('Inserted at App.css:1');
  });

  it('does not treat a directory view as viewing a concrete file', async () => {
    const tool = makeTextEditorTool(makeFs('one'));

    await tool.execute('call-1', { command: 'view', path: '.' });
    const result = await tool.execute('call-2', {
      command: 'insert',
      path: 'App.jsx',
      insert_line: 1,
      new_str: 'inserted',
    });

    const first = result.content[0];
    expect(first?.type).toBe('text');
    expect(first?.type === 'text' ? first.text : '').toContain(
      'View App.jsx before editing it in this run',
    );
  });

  it('re-enables a fresh full-file view when the shared viewCountByPath entry is evicted', async () => {
    const viewCountByPath = new Map<string, number>();
    const fullSource = Array.from({ length: 40 }, (_, i) => `const line${i} = ${i};`).join('\n');
    const tool = makeTextEditorTool(makeFs(fullSource), { viewCountByPath });

    const first = await tool.execute('v1', { command: 'view', path: 'App.jsx' });
    expect(first.content[0]?.type === 'text' ? first.content[0].text : '').toBe(fullSource);

    const repeat = await tool.execute('v2', { command: 'view', path: 'App.jsx' });
    expect(repeat.content[0]?.type === 'text' ? repeat.content[0].text : '').toContain(
      'already viewed 1 time(s)',
    );
    expect(repeat.details).toMatchObject({
      command: 'view',
      path: 'App.jsx',
      result: { summarized: true },
    });

    // Simulate context-prune evicting the prior full view.
    viewCountByPath.delete('App.jsx');

    const reloaded = await tool.execute('v3', { command: 'view', path: 'App.jsx' });
    expect(reloaded.content[0]?.type === 'text' ? reloaded.content[0].text : '').toBe(fullSource);

    // Consecutive repeat after reload is still summarized while the reloaded copy is live.
    const repeatAgain = await tool.execute('v4', { command: 'view', path: 'App.jsx' });
    expect(repeatAgain.content[0]?.type === 'text' ? repeatAgain.content[0].text : '').toContain(
      'already viewed 1 time(s)',
    );
  });

  it('omits raw base64 image data URLs when viewing binary image files via text-editor', async () => {
    const dataUrl = `data:image/png;base64,${'A'.repeat(2000)}`;
    const fs = makeFs('one', { 'source.png': dataUrl, 'assets/hero.png': dataUrl });
    const tool = makeTextEditorTool(fs);

    const fullView = await tool.execute('img-1', { command: 'view', path: 'source.png' });
    const fullText = fullView.content[0]?.type === 'text' ? fullView.content[0].text : '';
    expect(fullText).toContain('source.png is a binary image (image/png');
    expect(fullText).toContain('omitted from text view');
    expect(fullText).not.toContain('AAAA');
    expect(fullView.details).toMatchObject({
      command: 'view',
      path: 'source.png',
      result: { binaryImage: true, mimeType: 'image/png' },
    });

    // Even view_range cannot leak raw base64 bytes into context.
    const rangeView = await tool.execute('img-2', {
      command: 'view',
      path: 'assets/hero.png',
      view_range: [1, 1],
    });
    const rangeText = rangeView.content[0]?.type === 'text' ? rangeView.content[0].text : '';
    expect(rangeText).toContain('assets/hero.png is a binary image');
    expect(rangeText).not.toContain('AAAA');

    // Underlying virtual fs retains the raw data URL for internal tools like visual parity.
    expect(fs.view('source.png')?.content).toBe(dataUrl);
  });

  it('attaches bounded ImageContent on demand for confirmed-vision models, deduplicates, and re-enables after eviction', async () => {
    const viewCountByPath = new Map<string, number>();
    const fs = makeFs('one');
    let calls = 0;
    fs.viewImage = async (p, opts) => {
      if (p !== 'references/figma.png') return null;
      if (!opts?.metadataOnly) calls += 1;
      return {
        mimeType: 'image/jpeg',
        base64: opts?.metadataOnly ? '' : 'ZmFrZS1qcGVn',
        bytes: 1234,
        width: 1280,
        height: 720,
      };
    };

    const visionTool = makeTextEditorTool(fs, { viewCountByPath, supportsVision: true });
    const first = await visionTool.execute('v-img-1', {
      command: 'view',
      path: 'references/figma.png',
    });
    expect(calls).toBe(1);
    expect(first.content).toEqual([
      {
        type: 'text',
        text: 'references/figma.png (image/jpeg, 1280x720, 1234 bytes) — attached as visual reference.',
      },
      { type: 'image', mimeType: 'image/jpeg', data: 'ZmFrZS1qcGVn' },
    ]);
    expect(first.details).toMatchObject({
      command: 'view',
      path: 'references/figma.png',
      result: { binaryImage: true, visualAttached: true, width: 1280, height: 720 },
    });

    // Repeat view while live returns dedup text notice without re-attaching image pixels.
    const second = await visionTool.execute('v-img-2', {
      command: 'view',
      path: 'references/figma.png',
    });
    expect(calls).toBe(1);
    expect(second.content).toHaveLength(1);
    expect(second.details).toMatchObject({
      command: 'view',
      path: 'references/figma.png',
      result: { binaryImage: true, summarized: true },
    });

    // view_range on image stays metadata-only even for vision models.
    const rangeView = await visionTool.execute('v-img-range', {
      command: 'view',
      path: 'references/figma.png',
      view_range: [1, 10],
    });
    expect(rangeView.content).toHaveLength(1);
    expect(rangeView.content[0]?.type === 'text' ? rangeView.content[0].text : '').toContain(
      'references/figma.png is a binary image',
    );

    // Evicting the path re-enables one fresh visual load.
    viewCountByPath.delete('references/figma.png');
    const reloaded = await visionTool.execute('v-img-3', {
      command: 'view',
      path: 'references/figma.png',
    });
    expect(calls).toBe(2);
    expect(reloaded.content[1]).toEqual({
      type: 'image',
      mimeType: 'image/jpeg',
      data: 'ZmFrZS1qcGVn',
    });

    // Text-only models never receive ImageContent.
    const textOnlyTool = makeTextEditorTool(fs, { supportsVision: false });
    const textOnlyRes = await textOnlyTool.execute('v-img-text', {
      command: 'view',
      path: 'references/figma.png',
    });
    expect(textOnlyRes.content).toHaveLength(1);
    expect(textOnlyRes.content[0]?.type).toBe('text');
  });

  it('reserves viewCountByPath before awaiting async viewImage and clears reservation on failure', async () => {
    const viewCountByPath = new Map<string, number>();
    const fs = makeFs('one');
    let fail = true;
    fs.viewImage = async (p) => {
      if (p !== 'references/slow.png') return null;
      if (fail) {
        fail = false;
        return {
          mimeType: 'application/octet-stream',
          base64: '',
          bytes: 0,
          invalidReason: 'Corrupt PNG',
        };
      }
      return { mimeType: 'image/png', base64: 'cG5n', bytes: 3, width: 10, height: 10 };
    };

    const tool = makeTextEditorTool(fs, { viewCountByPath, supportsVision: true });
    const failed = await tool.execute('f1', { command: 'view', path: 'references/slow.png' });
    expect(failed.content).toHaveLength(1);
    expect(failed.content[0]?.type === 'text' ? failed.content[0].text : '').toContain(
      'Corrupt PNG',
    );
    expect(viewCountByPath.has('references/slow.png')).toBe(false);

    // Retry succeeds because failed reservation was cleared.
    const okRes = await tool.execute('f2', { command: 'view', path: 'references/slow.png' });
    expect(okRes.content[1]).toEqual({ type: 'image', mimeType: 'image/png', data: 'cG5n' });
  });

  it('serves paged virtual references read-only and blocks writes before view/retry gates', async () => {
    const fs = makeFs('one');
    fs.isReadOnlyPath = (p) => p.toLowerCase().startsWith('references/_extracted/');
    fs.listVirtualDir = (dir) =>
      dir === '.'
        ? ['references/_extracted/prd.txt']
        : dir === 'references'
          ? ['_extracted/prd.txt']
          : [];
    fs.readVirtualPage = (p, range) =>
      p === 'references/_extracted/prd.txt'
        ? {
            text: `paged ${p} ${range ? range.join('-') : 'full'}`,
            numLines: 100,
            shownRange: range
              ? [range[0], Math.min(range[1] === -1 ? 100 : range[1], range[0] + 19)]
              : [1, 20],
            truncated: true,
            sourceLabel: 'prd.docx',
          }
        : null;

    const tool = makeTextEditorTool(fs);

    const paged = await tool.execute('vref-1', {
      command: 'view',
      path: 'references/_extracted/prd.txt',
      view_range: [1, 20],
    });
    expect(paged.details).toMatchObject({
      command: 'view',
      path: 'references/_extracted/prd.txt',
      result: {
        virtualReference: true,
        numLines: 100,
        viewRange: [1, 20],
        sourceLabel: 'prd.docx',
      },
    });

    // Directory views merge virtual descendants cleanly.
    const rootDir = await tool.execute('dir-1', { command: 'view', path: '.' });
    expect(rootDir.content[0]?.type === 'text' ? rootDir.content[0].text : '').toContain(
      'references/_extracted/prd.txt',
    );

    // All mutations are rejected BEFORE view/retry gates with read_only_reference.
    const c = await tool.execute('ro-c', {
      command: 'create',
      path: 'references/_extracted/new.txt',
      file_text: 'nope',
    });
    expect(c.details).toMatchObject({ result: { blocked: true, reason: 'read_only_reference' } });

    const r = await tool.execute('ro-r', {
      command: 'str_replace',
      path: 'references/_extracted/prd.txt',
      old_str: 'a',
      new_str: 'b',
    });
    expect(r.details).toMatchObject({ result: { blocked: true, reason: 'read_only_reference' } });

    const ins = await tool.execute('ro-i', {
      command: 'insert',
      path: 'references/_extracted/prd.txt',
      insert_line: 1,
      new_str: 'x',
    });
    expect(ins.details).toMatchObject({ result: { blocked: true, reason: 'read_only_reference' } });
  });
});
