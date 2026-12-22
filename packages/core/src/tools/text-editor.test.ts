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

  it('recovers from consecutive exact-edit lockout after valid view_range, hard-locks after 6 unrecovered misses, and resets both counters on successful edit', async () => {
    const tool = makeTextEditorTool(makeFs(['one', 'two', 'three', 'four'].join('\n')));
    await tool.execute('view-initial', { command: 'view', path: 'App.jsx' });

    // 1. Healthy long session: 3 scattered rounds of 2 misses + 1 successful edit (6 misses total) must NEVER hard-lock.
    for (let round = 0; round < 3; round += 1) {
      await tool.execute(`healthy-miss-${round}-a`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `nope-${round}-a`,
        new_str: 'x',
      });
      await tool.execute(`healthy-miss-${round}-b`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `nope-${round}-b`,
        new_str: 'x',
      });
      const okEdit = await tool.execute(`healthy-ok-${round}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: round === 0 ? 'one' : round === 1 ? 'ONE' : 'ONE-2',
        new_str: round === 0 ? 'ONE' : round === 1 ? 'ONE-2' : 'ONE-3',
      });
      expect(okEdit.content[0]?.type === 'text' ? okEdit.content[0].text : '').toContain(
        'Edited App.jsx',
      );
    }

    // 2. Three consecutive misses hit soft lockout (recoverable by valid view_range).
    for (let i = 0; i < 3; i += 1) {
      await tool.execute(`miss-a-${i}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `missing-a-${i}`,
        new_str: 'x',
      });
    }
    const softLockedInsert = await tool.execute('locked-insert', {
      command: 'insert',
      path: 'App.jsx',
      insert_line: 1,
      new_str: '// note',
    });
    expect(softLockedInsert.details).toMatchObject({
      command: 'insert',
      path: 'App.jsx',
      result: {
        blocked: true,
        reason: 'too_many_failed_edits',
        failureCount: 3,
        unrecoveredFailureCount: 3,
        recoverableByRangeView: true,
      },
    });
    expect(
      softLockedInsert.content[0]?.type === 'text' ? softLockedInsert.content[0].text : '',
    ).toContain('view(view_range)');

    // 3. Repeated full-file summary view and invalid/inverted/out-of-bounds view_range must NOT unlock.
    await tool.execute('summary-view', { command: 'view', path: 'App.jsx' });
    for (const badRange of [
      [3, 1],
      [99, 100],
      [0, 1],
      [-2, 2],
      [-1, 1],
    ]) {
      await tool.execute(`bad-range-${badRange.join('-')}`, {
        command: 'view',
        path: 'App.jsx',
        view_range: badRange,
      });
    }
    const stillLocked = await tool.execute('still-locked', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'two',
      new_str: 'TWO',
    });
    expect(stillLocked.details).toMatchObject({
      command: 'str_replace',
      result: { blocked: true, recoverableByRangeView: true },
    });

    // 4. Valid view_range (including [1, -1]) unlocks retries; 3 more unrecovered misses hit the hard cap (6).
    await tool.execute('valid-range-1', {
      command: 'view',
      path: 'App.jsx',
      view_range: [1, -1],
    });
    for (let i = 0; i < 3; i += 1) {
      await tool.execute(`miss-b-${i}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `missing-b-${i}`,
        new_str: 'x',
      });
    }
    await tool.execute('valid-range-2', {
      command: 'view',
      path: 'App.jsx',
      view_range: [1, 4],
    });
    const hardLocked = await tool.execute('hard-locked', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'two',
      new_str: 'TWO',
    });
    expect(hardLocked.details).toMatchObject({
      command: 'str_replace',
      path: 'App.jsx',
      result: {
        blocked: true,
        reason: 'too_many_failed_edits',
        unrecoveredFailureCount: 6,
        recoverableByRangeView: false,
      },
    });
    expect(hardLocked.content[0]?.type === 'text' ? hardLocked.content[0].text : '').toContain(
      'Stop using str_replace/insert on this file in this run',
    );

    // 5. create resets both counters and restores exact edits.
    await tool.execute('rewrite', {
      command: 'create',
      path: 'App.jsx',
      file_text: 'fresh\nlines',
    });
    const afterCreate = await tool.execute('after-create', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'fresh',
      new_str: 'FRESH',
    });
    expect(afterCreate.content[0]?.type === 'text' ? afterCreate.content[0].text : '').toContain(
      'Edited App.jsx',
    );
  });

  it('unlocks consecutive misses on the first full-file view after create and serializes concurrent misses on the same path', async () => {
    const files = new Map<string, string>();
    const baseFs = makeMapFs(files);
    const asyncFs: TextEditorFsCallbacks = {
      ...baseFs,
      strReplace: async (path, oldStr, newStr) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return baseFs.strReplace(path, oldStr, newStr);
      },
    };
    const tool = makeTextEditorTool(asyncFs);
    await tool.execute('create-1', {
      command: 'create',
      path: 'App.jsx',
      file_text: 'alpha\nbeta',
    });

    // Launch 3 failing str_replace calls concurrently on the same path: per-path lock must count all 3 (no lost updates).
    const concurrentMisses = await Promise.all([
      tool.execute('c-miss-1', {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: 'missing-1',
        new_str: 'x',
      }),
      tool.execute('c-miss-2', {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: 'missing-2',
        new_str: 'x',
      }),
      tool.execute('c-miss-3', {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: 'missing-3',
        new_str: 'x',
      }),
    ]);
    expect((concurrentMisses[2].details.result as { failureCount?: number })?.failureCount).toBe(3);

    // First full-file view (count === 1) returns full content and unlocks the consecutive lockout.
    await tool.execute('first-full-view', { command: 'view', path: 'App.jsx' });
    const recovered = await tool.execute('after-first-view', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'alpha',
      new_str: 'ALPHA',
    });
    expect(recovered.content[0]?.type === 'text' ? recovered.content[0].text : '').toContain(
      'Edited App.jsx',
    );

    // Aborted signal while queued behind an in-flight mutation must reject without touching fs.
    let releaseHolder!: () => void;
    const holderDone = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let replaceCalls = 0;
    const queuedFs: TextEditorFsCallbacks = {
      ...baseFs,
      strReplace: async (path, oldStr, newStr) => {
        replaceCalls += 1;
        if (replaceCalls === 1) await holderDone;
        return baseFs.strReplace(path, oldStr, newStr);
      },
    };
    const queuedTool = makeTextEditorTool(queuedFs);
    await queuedTool.execute('q-view', { command: 'view', path: 'App.jsx' });
    const queuedAbort = new AbortController();
    const firstEdit = queuedTool.execute('q-first', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'ALPHA',
      new_str: 'ALPHA-1',
    });
    const secondEdit = queuedTool.execute(
      'q-second',
      { command: 'str_replace', path: 'App.jsx', old_str: 'ALPHA-1', new_str: 'SHOULD-NOT-RUN' },
      queuedAbort.signal,
    );
    queuedAbort.abort(new Error('queued cancelled'));
    releaseHolder();
    await expect(firstEdit).resolves.toMatchObject({ details: { command: 'str_replace' } });
    await expect(secondEdit).rejects.toThrow(/queued cancelled/);
    expect(replaceCalls).toBe(1);
    expect(files.get('App.jsx')).toBe('ALPHA-1\nbeta');
  });

  it('rethrows AbortSignal cancellations during in-flight str_replace/insert, does not poison path lock on throw, and enforces alternating-miss hard cap', async () => {
    const files = new Map<string, string>([['App.jsx', 'line1\nline2\nline3']]);
    const baseFs = makeMapFs(files);
    const inFlightAbort = new AbortController();
    let mode: 'normal' | 'abort-replace' | 'write-fail' | 'throw-create' = 'normal';

    const fs: TextEditorFsCallbacks = {
      ...baseFs,
      create: async (path, content) => {
        if (mode === 'throw-create') throw new Error('disk full');
        return baseFs.create(path, content);
      },
      strReplace: async (path, oldStr, newStr) => {
        if (mode === 'abort-replace') {
          inFlightAbort.abort(new Error('user stopped'));
          throw new Error(`Workspace write-through failed for ${path}: This operation was aborted`);
        }
        if (mode === 'write-fail') {
          throw new Error(`Workspace write-through failed for ${path}: permission denied`);
        }
        return baseFs.strReplace(path, oldStr, newStr);
      },
    };

    const tool = makeTextEditorTool(fs);
    await tool.execute('v1', { command: 'view', path: 'App.jsx' });

    // In-flight abort during str_replace must reject, NOT return ok(workspace_write_failed).
    mode = 'abort-replace';
    await expect(
      tool.execute(
        'abort-r',
        { command: 'str_replace', path: 'App.jsx', old_str: 'line1', new_str: 'X' },
        inFlightAbort.signal,
      ),
    ).rejects.toThrow(/user stopped/);

    // In-flight abort during insert must also reject.
    const insertAbort = new AbortController();
    mode = 'normal';
    const insertFs: TextEditorFsCallbacks = {
      ...baseFs,
      insert: async () => {
        insertAbort.abort(new Error('insert cancelled'));
        throw new Error('This operation was aborted');
      },
    };
    const insertTool = makeTextEditorTool(insertFs);
    await insertTool.execute('v-ins', { command: 'view', path: 'App.jsx' });
    await expect(
      insertTool.execute(
        'abort-i',
        { command: 'insert', path: 'App.jsx', insert_line: 1, new_str: '// x' },
        insertAbort.signal,
      ),
    ).rejects.toThrow(/insert cancelled/);

    // A thrown create error must not poison the per-path lock for subsequent calls.
    mode = 'throw-create';
    await expect(
      tool.execute('fail-create', { command: 'create', path: 'App.jsx', file_text: 'x' }),
    ).rejects.toThrow(/disk full/);
    mode = 'normal';

    // Workspace write failure at 2 misses must not push count to 3, and insert success resets unrecovered count.
    for (let i = 0; i < 2; i += 1) {
      await tool.execute(`m-${i}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `nope-${i}`,
        new_str: 'x',
      });
    }
    mode = 'write-fail';
    const writeFail = await tool.execute('wf', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'line1',
      new_str: 'LINE1',
    });
    expect(writeFail.details.result).toMatchObject({ reason: 'workspace_write_failed' });
    mode = 'normal';
    const insertOk = await tool.execute('ins-reset', {
      command: 'insert',
      path: 'App.jsx',
      insert_line: 1,
      new_str: '// inserted',
    });
    expect(insertOk.content[0]?.type === 'text' ? insertOk.content[0].text : '').toContain(
      'Inserted at App.jsx:1',
    );

    // Alternating 1 miss + view_range six times still hits the unrecovered cap (6) and hard-locks.
    // Asserting exact unrecoveredFailureCount === i + 1 also proves insert reset the counter to 0.
    for (let i = 0; i < 6; i += 1) {
      const miss = await tool.execute(`alt-miss-${i}`, {
        command: 'str_replace',
        path: 'App.jsx',
        old_str: `alt-missing-${i}`,
        new_str: 'x',
      });
      expect(miss.details.result).toMatchObject({
        failed: true,
        unrecoveredFailureCount: i + 1,
      });
      await tool.execute(`alt-view-${i}`, {
        command: 'view',
        path: 'App.jsx',
        view_range: [-1, -1],
      });
    }
    const locked = await tool.execute('alt-locked', {
      command: 'str_replace',
      path: 'App.jsx',
      old_str: 'line2',
      new_str: 'LINE2',
    });
    expect(locked.details).toMatchObject({
      command: 'str_replace',
      result: {
        blocked: true,
        unrecoveredFailureCount: 6,
        recoverableByRangeView: false,
      },
    });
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
});
