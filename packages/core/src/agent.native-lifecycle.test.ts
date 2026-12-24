import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, AgentMessage, AgentOptions, StreamFn } from '@earendil-works/pi-agent-core';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { type ActiveRunMessageV1, CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveRunMessages } from './active-messages';
import { generateViaAgent } from './agent';
import type { AgentEvent, GenerateInput } from './index';
import type { AskResult } from './tools/ask';
import type { DoneDetails } from './tools/done';
import type { RunPreviewFn } from './tools/preview';
import type { TextEditorFsCallbacks } from './tools/text-editor';

const native = vi.hoisted(() => ({ stream: vi.fn<StreamFn>(), agents: [] as Agent[] }));

// Substitute only pi's streaming boundary; Agent scheduling, tools and recovery are real.
vi.mock('@earendil-works/pi-agent-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@earendil-works/pi-agent-core')>();
  return {
    ...actual,
    Agent: class extends actual.Agent {
      constructor(options: AgentOptions) {
        super({ ...options, streamFn: native.stream });
        native.agents.push(this);
      }
    },
  };
});

const DESIGN = `---
version: alpha
name: Test design
colors:
  primary: "#111111"
typography:
  body:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: 400
rounded:
  sm: 4px
spacing:
  sm: 8px
---

## Overview

An isolated integration fixture.
`;
const SOURCE = `function App() { return <main><h1>First design</h1></main>; }
ReactDOM.createRoot(document.getElementById('root')).render(<App />);`;
const input: GenerateInput = {
  prompt: 'Build a design',
  history: [],
  model: { provider: 'openai', modelId: 'gpt-5' },
  apiKey: 'synthetic-only',
  systemPrompt: 'Use the design tools, then summarize.',
};
type Call = Extract<AssistantMessage['content'][number], { type: 'toolCall' }>;
const call = (name: string, args: Record<string, unknown>, id = name): Call => ({
  type: 'toolCall',
  name,
  arguments: args,
  id,
});
const todos = () => call('set_todos', { items: [{ text: 'Complete design', checked: false }] });
const create = (path: string, text: string) =>
  call(
    'str_replace_based_edit_tool',
    { command: 'create', path, file_text: text },
    `create-${path}`,
  );
const done = () => call('done', { path: 'App.jsx' });
const view = (path = 'App.jsx') =>
  call('str_replace_based_edit_tool', { command: 'view', path }, `view-${path}`);
const missingEdit = () =>
  call('str_replace_based_edit_tool', {
    command: 'str_replace',
    path: 'App.jsx',
    old_str: 'not in the file',
    new_str: 'unused',
  });
const ask = () =>
  call('ask', { questions: [{ id: 'q', type: 'freeform', prompt: 'Required fact?' }] });

function response(
  model: Parameters<StreamFn>[0],
  content: AssistantMessage['content'],
  error?: string,
) {
  const message: AssistantMessage = {
    role: 'assistant',
    api: model.api,
    provider: model.provider,
    model: model.id,
    content,
    timestamp: Date.now(),
    stopReason: error
      ? 'error'
      : content.some((part) => part.type === 'toolCall')
        ? 'toolUse'
        : 'stop',
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    ...(error ? { errorMessage: error } : {}),
  };
  const stream = createAssistantMessageEventStream();
  if (message.stopReason === 'error' || message.stopReason === 'aborted')
    stream.push({ type: 'error', reason: message.stopReason, error: message });
  else stream.push({ type: 'done', reason: message.stopReason, message });
  return stream;
}

function script(batches: Array<Call[] | string>) {
  const requests: AgentMessage[][] = [];
  native.stream.mockImplementation((model, context) => {
    requests.push([...context.messages]);
    const batch = batches.shift();
    if (batch === undefined) throw new Error('Unexpected extra provider call');
    return response(model, typeof batch === 'string' ? [{ type: 'text', text: batch }] : batch);
  });
  return requests;
}

type ToolEnd = { toolName: string; isError: boolean; text: string };
type OnEvent = NonNullable<NonNullable<Parameters<typeof generateViaAgent>[1]>['onEvent']>;
function collectToolEnds(into: ToolEnd[], then?: (end: ToolEnd) => void): OnEvent {
  return (event) => {
    if (event.type !== 'tool_execution_end') return;
    const content = (event.result as { content: Array<{ type: string; text?: string }> }).content;
    const end = {
      toolName: event.toolName,
      isError: event.isError,
      text: content.map((part) => part.text ?? '').join(''),
    };
    into.push(end);
    then?.(end);
  };
}

let root: string;
let fs: TextEditorFsCallbacks;
let writes: string[];
beforeEach(() => {
  native.stream.mockReset();
  native.agents.length = 0;
  root = mkdtempSync(join(tmpdir(), 'codesign-native-lifecycle-'));
  writes = [];
  fs = {
    view(path) {
      if (!readdirSync(root).includes(path)) return null;
      const content = readFileSync(join(root, path), 'utf8');
      return { content, numLines: content.split('\n').length };
    },
    listDir: () => readdirSync(root),
    create(path, content) {
      writeFileSync(join(root, path), content);
      writes.push(path);
      return { path };
    },
    strReplace(path, oldStr, newStr) {
      const current = readFileSync(join(root, path), 'utf8');
      if (!current.includes(oldStr)) throw new Error('Missing exact edit target');
      writeFileSync(join(root, path), current.replace(oldStr, newStr));
      writes.push(path);
      return { path };
    },
    insert() {
      throw new Error('Unexpected insert');
    },
  };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function seed() {
  writeFileSync(join(root, 'App.jsx'), SOURCE);
  writeFileSync(join(root, 'DESIGN.md'), DESIGN);
}

describe('production generateViaAgent with installed pi', () => {
  it('does not enter the model when cancellation arrives during async key resolution', async () => {
    const controller = new AbortController();
    let releaseKey!: (key: string) => void;
    const getApiKey = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseKey = resolve;
        }),
    );
    const running = generateViaAgent({ ...input, signal: controller.signal, getApiKey }, { fs });
    const rejected = expect(running).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    await vi.waitFor(() => expect(getApiKey).toHaveBeenCalledOnce());
    controller.abort();
    releaseKey('synthetic-only');
    await rejected;
    expect(native.stream).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('writes -> previews -> verifies, then revises the same workspace with history exactly once after transport recovery', async () => {
    // Browser executor substitution only: production preview/done validate and pass real source.
    const preview = vi.fn<RunPreviewFn>(async (options) => {
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(options.signal?.aborted).toBe(false);
      expect(readFileSync(join(root, options.path), 'utf8')).toContain('function App()');
      return {
        ok: true,
        consoleErrors: [],
        assetErrors: [],
        metrics: { nodes: 3, width: 1280, height: 800, loadMs: 1 },
      };
    });
    const verify = vi.fn(
      async (source: string, context?: { path: string; signal?: AbortSignal }) => {
        expect(context?.signal).toBeInstanceOf(AbortSignal);
        expect(source).toBe(readFileSync(join(root, 'App.jsx'), 'utf8'));
        return { errors: [], warnings: [] };
      },
    );
    const checks: DoneDetails[] = [];
    const onEvent: NonNullable<Parameters<typeof generateViaAgent>[1]>['onEvent'] = (event) => {
      if (event.type === 'tool_execution_end') {
        expect(event.isError).toBe(false);
        if (event.toolName === 'done') checks.push(event.result.details as DoneDetails);
      }
    };
    script([
      [todos()],
      [create('DESIGN.md', DESIGN), create('App.jsx', SOURCE)],
      [call('preview', { path: 'App.jsx' })],
      [done()],
      'First completed',
    ]);
    const first = await generateViaAgent(
      { ...input, runPreview: preview },
      { fs, runtimeVerify: verify, onEvent },
    );
    expect(first.artifacts).toHaveLength(1);
    expect(first.resourceState?.lastDone?.status).toBe('ok');
    const contexts: AgentMessage[][] = [];
    let index = 0;
    native.stream.mockImplementation((model, context) => {
      contexts.push([...context.messages]);
      const batches = [
        [todos()],
        [call('str_replace_based_edit_tool', { command: 'view', path: 'App.jsx' })],
        [
          call('str_replace_based_edit_tool', {
            command: 'str_replace',
            path: 'App.jsx',
            old_str: 'First design',
            new_str: 'Revised design',
          }),
        ],
        [],
        [call('preview', { path: 'App.jsx' })],
        [done()],
      ];
      const n = index++;
      return response(
        model,
        n >= batches.length ? [{ type: 'text', text: 'Revision completed' }] : (batches[n] ?? []),
        n === 3 ? 'fetch failed: terminated' : undefined,
      );
    });
    const second = await generateViaAgent(
      {
        ...input,
        prompt: 'Revise the heading',
        runPreview: preview,
        history: [
          { role: 'user', content: input.prompt },
          { role: 'assistant', content: first.message },
        ],
        initialResourceState: first.resourceState,
      },
      { fs, runtimeVerify: verify, onEvent },
    );
    expect(readFileSync(join(root, 'App.jsx'), 'utf8')).toContain('Revised design');
    expect(second.resourceState?.lastDone?.status).toBe('ok');
    expect(second.resourceState?.lastDone?.mutationSeq).toBe(second.resourceState?.mutationSeq);
    expect(checks.map((check) => check.status)).toEqual(['ok', 'ok']);
    expect(preview).toHaveBeenCalledTimes(2);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(writes).toEqual(['DESIGN.md', 'App.jsx', 'App.jsx']);
    expect(native.agents).toHaveLength(3);
    expect(contexts[4]?.filter((m) => m.role === 'toolResult')).toHaveLength(3);
    expect(contexts[4]?.filter((m) => m.role === 'user')).toHaveLength(2);
  });

  it.each([
    false,
    true,
  ])('rejects aborted prompt admission (history=%s) without model calls or writes', async (history) => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      generateViaAgent(
        {
          ...input,
          signal: controller.signal,
          history: history ? [{ role: 'user', content: 'Prior turn' }] : [],
        },
        { fs },
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    expect(native.stream).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it.each([
    'fetch failed: terminated',
    'reasoning_content is missing',
  ])('rejects recovery admission cancelled from onRetry: %s', async (error) => {
    native.stream.mockImplementation((model) => response(model, [], error));
    const controller = new AbortController();
    await expect(
      generateViaAgent(
        {
          ...input,
          signal: controller.signal,
          reasoningLevel: 'low',
          history: [{ role: 'user', content: 'Prior turn' }],
        },
        { fs, onRetry: () => controller.abort() },
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    expect(native.stream).toHaveBeenCalledTimes(1);
    expect(writes).toEqual([]);
  });

  it('makes production ask a native sequential barrier for sibling editor and done calls', async () => {
    seed();
    let answer!: (value: AskResult) => void;
    const bridge = vi.fn((_input, signal?: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      return new Promise<AskResult>((resolve) => {
        answer = resolve;
      });
    });
    script([[todos()], [ask(), create('approved.txt', 'User supplied fact'), done()], 'Completed']);
    const running = generateViaAgent({ ...input, askBridge: bridge }, { fs });
    await vi.waitFor(() => expect(bridge).toHaveBeenCalledOnce());
    expect(writes).toEqual([]);
    expect(native.stream).toHaveBeenCalledTimes(2);
    answer({ status: 'answered', answers: [{ questionId: 'q', value: 'User supplied fact' }] });
    await running;
    expect(writes).toEqual(['approved.txt']);
  });

  it.each([
    'follow-up',
    'steer',
  ] as const)('cancels unresolved ask without stale sibling writes or auto-replaying %s', async (mode) => {
    seed();
    const controller = new AbortController();
    const receipts: ActiveRunMessageV1[] = [];
    const active = new ActiveRunMessages(
      'design',
      'run',
      (row) => receipts.push(row),
      controller.signal,
    );
    let answer!: (value: AskResult) => void;
    const bridge = vi.fn(
      () =>
        new Promise<AskResult>((resolve) => {
          answer = resolve;
        }),
    );
    script([[todos()], [ask(), create('after-stop.txt', 'must not write'), done()]]);
    const running = generateViaAgent(
      { ...input, signal: controller.signal, askBridge: bridge },
      { fs, activeMessages: active },
    );
    const rejected = expect(running).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    await vi.waitFor(() => expect(bridge).toHaveBeenCalledOnce());
    active.submit({
      schemaVersion: 1,
      designId: 'design',
      generationId: 'run',
      messageId: 'queued',
      mode,
      text: 'Preserve me for explicit recovery',
    });
    controller.abort();
    await rejected;
    answer({ status: 'cancelled', answers: [] });
    await Promise.resolve();
    expect(writes).toEqual([]);
    expect(native.stream).toHaveBeenCalledTimes(2);
    expect(receipts.map((row) => row.status)).toEqual(['pending', 'not-delivered']);
    expect(native.agents[0]?.hasQueuedMessages()).toBe(false);
  });

  it.each([
    'preview',
    'done',
  ] as const)('forwards the live pi signal through wrappers to %s and cancels siblings', async (tool) => {
    seed();
    const controller = new AbortController();
    let observed: AbortSignal | undefined;
    const wait = (signal?: AbortSignal): Promise<never> => {
      observed = signal;
      return new Promise((_resolve, reject) =>
        signal?.addEventListener('abort', () => reject(new Error('Cancelled executor')), {
          once: true,
        }),
      );
    };
    script([
      [todos()],
      [call(tool, { path: 'App.jsx' }), create('after-stop.txt', 'must not write'), done()],
    ]);
    const running = generateViaAgent(
      { ...input, signal: controller.signal, runPreview: (options) => wait(options.signal) },
      { fs, runtimeVerify: (_source, context) => wait(context?.signal) },
    );
    const rejected = expect(running).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    await vi.waitFor(() => expect(observed).toBeInstanceOf(AbortSignal));
    controller.abort();
    await rejected;
    expect(observed?.aborted).toBe(true);
    expect(writes).toEqual([]);
    expect(native.stream).toHaveBeenCalledTimes(2);
  });

  it('stops a mixed done/write batch at the third failed verification without a fourth provider/verifier attempt', async () => {
    seed();
    const controller = new AbortController();
    const active = new ActiveRunMessages('design', 'run', () => {}, controller.signal);
    const ended: AgentMessage[][] = [];
    const turnEnds: AgentEvent[] = [];
    const verify = vi.fn(async () => ({
      errors: [{ message: 'Broken runtime', source: 'runtime' }],
      warnings: [],
    }));
    script([
      [todos()],
      ...Array.from({ length: 5 }, (_, n) => [
        done(),
        create(`round${n + 1}.txt`, 'must stop at cap'),
      ]),
      'Must not complete',
    ]);
    const running = generateViaAgent(
      { ...input, signal: controller.signal },
      {
        fs,
        activeMessages: active,
        runtimeVerify: verify,
        onEvent: (event) => {
          if (event.type === 'agent_end') ended.push(event.messages);
          if (event.type === 'turn_end') turnEnds.push(event);
          if (
            event.type === 'tool_execution_end' &&
            event.toolName === 'done' &&
            verify.mock.calls.length === 3
          ) {
            active.submit({
              schemaVersion: 1,
              designId: 'design',
              generationId: 'run',
              messageId: 'queued',
              mode: 'steer',
              text: 'Must not reset repair state',
            });
            active.submit({
              schemaVersion: 1,
              designId: 'design',
              generationId: 'run',
              messageId: 'queued-followup',
              mode: 'follow-up',
              text: 'Must not run follow-up after repair cap',
            });
          }
        },
      },
    );
    await expect(running).rejects.toMatchObject({
      code: 'GENERATION_INCOMPLETE',
      message: expect.stringContaining('3 done() error rounds'),
    });
    await expect(running).rejects.toThrow('Broken runtime');
    expect(readFileSync(join(root, 'App.jsx'), 'utf8')).toBe(SOURCE);
    expect(controller.signal.aborted).toBe(false);
    expect(verify).toHaveBeenCalledTimes(3);
    expect(native.stream).toHaveBeenCalledTimes(4);
    expect(writes).toEqual(['round1.txt', 'round2.txt']);
    expect(native.agents[0]?.hasQueuedMessages()).toBe(false);
    expect(ended).toHaveLength(1);
    expect(turnEnds).toHaveLength(4);
    expect(
      native.agents[0]?.state.messages.filter(
        (message) =>
          message.role === 'assistant' &&
          (message.stopReason === 'error' || message.stopReason === 'aborted'),
      ),
    ).toEqual([]);
    expect(
      native.agents[0]?.state.messages.filter((message) => message.role === 'user'),
    ).toHaveLength(1);
  });

  it('cancels cleanly at turn_end without emitting a synthetic blank assistant error, duplicate turn_end, or draining queued follow-up', async () => {
    seed();
    const controller = new AbortController();
    const receipts: ActiveRunMessageV1[] = [];
    const active = new ActiveRunMessages(
      'design',
      'run',
      (row) => receipts.push(row),
      controller.signal,
    );
    const events: AgentEvent[] = [];
    script([[todos()], 'Must not run second turn']);
    const running = generateViaAgent(
      { ...input, signal: controller.signal },
      {
        fs,
        activeMessages: active,
        onEvent: (event) => {
          events.push(event);
          if (event.type === 'tool_execution_end' && event.toolName === 'set_todos') {
            active.submit({
              schemaVersion: 1,
              designId: 'design',
              generationId: 'run',
              messageId: 'queued-followup',
              mode: 'follow-up',
              text: 'Should not run after abort',
            });
          }
          if (event.type === 'turn_end') {
            controller.abort();
          }
        },
      },
    );
    await expect(running).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
    expect(native.stream).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === 'turn_end')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'agent_end')).toHaveLength(1);
    expect(
      native.agents[0]?.state.messages.filter(
        (message) =>
          message.role === 'assistant' &&
          (message.stopReason === 'error' || message.stopReason === 'aborted'),
      ),
    ).toEqual([]);
    expect(
      native.agents[0]?.state.messages.filter((message) => message.role === 'user'),
    ).toHaveLength(1);
    expect(native.agents[0]?.hasQueuedMessages()).toBe(false);
    expect(receipts.map((row) => `${row.messageId}:${row.status}`)).toEqual([
      'queued-followup:pending',
      'queued-followup:not-delivered',
    ]);
  });
  it.each([
    new CodesignError('Observer failed', ERROR_CODES.GENERATION_INCOMPLETE),
    null,
    undefined,
  ])('propagates unrelated observer failure %s without treating it as a controlled halt', async (failure) => {
    seed();
    const onComplete = vi.fn();
    const ended: AgentEvent[] = [];
    script([[todos()], 'Must not continue']);
    const running = generateViaAgent(input, {
      fs,
      onComplete,
      onEvent: (event) => {
        if (event.type === 'agent_end') ended.push(event);
        if (event.type === 'turn_end') throw failure;
      },
    });
    if (failure instanceof Error) await expect(running).rejects.toBe(failure);
    else await expect(running).rejects.toThrow(String(failure));
    expect(native.stream).toHaveBeenCalledOnce();
    expect(onComplete).not.toHaveBeenCalled();
    expect(ended).toHaveLength(0);
  });

  describe('repeated tool calls', () => {
    // Only the repeated call reads this file, so its view count is the number of executions.
    const PROBE = 'probe.txt';
    const seedProbe = () => writeFileSync(join(root, PROBE), 'Probe');
    const repeatedViews = (times: number) => Array.from({ length: times }, () => [view(PROBE)]);
    const probeViews = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.filter(([path]) => path === PROBE).length;

    it('blocks the third identical call and lets the model read the reason as the tool result', async () => {
      seed();
      seedProbe();
      const viewSpy = vi.spyOn(fs, 'view');
      const ends: ToolEnd[] = [];
      const requests = script([
        [todos()],
        ...repeatedViews(3),
        [create('notes.txt', 'Changed approach')],
        'Finished',
      ]);
      const result = await generateViaAgent(input, { fs, onEvent: collectToolEnds(ends) });
      expect(result.message).toBe('Finished');
      const views = ends.filter((end) => end.toolName === 'str_replace_based_edit_tool');
      expect(views.slice(0, 2).map((end) => end.isError)).toEqual([false, false]);
      expect(views[2]).toMatchObject({ isError: true });
      expect(views[2]?.text).toContain(
        '`str_replace_based_edit_tool` with the same arguments 3 times in a row',
      );
      expect(views[2]?.text).toContain('Change your approach');
      expect(probeViews(viewSpy)).toBe(2);
      const next = requests[4] ?? [];
      expect(next.at(-1)).toMatchObject({ role: 'toolResult', isError: true });
      expect(JSON.stringify(next.at(-1))).toContain('Change your approach');
      expect(next.filter((message) => message.role === 'user')).toHaveLength(1);
      expect(writes).toEqual(['notes.txt']);
    });

    it('ends the run at the fifth identical call without another model request, keeping files and queued messages', async () => {
      seed();
      seedProbe();
      const controller = new AbortController();
      const receipts: ActiveRunMessageV1[] = [];
      const active = new ActiveRunMessages(
        'design',
        'run',
        (row) => receipts.push(row),
        controller.signal,
      );
      const viewSpy = vi.spyOn(fs, 'view');
      const ends: ToolEnd[] = [];
      const turnEnds: AgentEvent[] = [];
      const agentEnds: AgentEvent[] = [];
      const onComplete = vi.fn();
      script([[todos()], [create('kept.txt', 'Kept')], ...repeatedViews(5), 'Must not complete']);
      const running = generateViaAgent(
        { ...input, signal: controller.signal },
        {
          fs,
          activeMessages: active,
          onComplete,
          onEvent: (event) => {
            if (event.type === 'turn_end') turnEnds.push(event);
            if (event.type === 'agent_end') agentEnds.push(event);
            collectToolEnds(ends, (end) => {
              if (!end.text.includes('STOP')) return;
              for (const mode of ['steer', 'follow-up'] as const) {
                active.submit({
                  schemaVersion: 1,
                  designId: 'design',
                  generationId: 'run',
                  messageId: mode,
                  mode,
                  text: 'Queued before the stop',
                });
              }
            })(event);
          },
        },
      );
      await expect(running).rejects.toMatchObject({
        code: 'GENERATION_INCOMPLETE',
        message: expect.stringContaining(
          '`str_replace_based_edit_tool` with the same arguments 5 times in a row',
        ),
      });
      expect(native.stream).toHaveBeenCalledTimes(7);
      expect(turnEnds).toHaveLength(7);
      expect(agentEnds).toHaveLength(1);
      expect(probeViews(viewSpy)).toBe(2);
      expect(ends.filter((end) => end.isError).map((end) => end.text.includes('STOP'))).toEqual([
        false,
        false,
        true,
      ]);
      expect(readFileSync(join(root, 'kept.txt'), 'utf8')).toBe('Kept');
      expect(readFileSync(join(root, 'App.jsx'), 'utf8')).toBe(SOURCE);
      expect(controller.signal.aborted).toBe(false);
      expect(onComplete).toHaveBeenCalledOnce();
      const [pi] = native.agents;
      await pi?.waitForIdle();
      expect(pi?.state.isStreaming).toBe(false);
      expect(pi?.hasQueuedMessages()).toBe(false);
      expect(pi?.state.messages.filter((message) => message.role === 'user')).toHaveLength(1);
      expect(
        pi?.state.messages.filter(
          (message) =>
            message.role === 'assistant' &&
            (message.stopReason === 'error' || message.stopReason === 'aborted'),
        ),
      ).toEqual([]);
      expect(receipts.map((row) => `${row.messageId}:${row.status}`)).toEqual([
        'steer:pending',
        'follow-up:pending',
        'steer:not-delivered',
        'follow-up:not-delivered',
      ]);
    });

    it('does not run the calls that follow the halting call in the same response', async () => {
      seed();
      seedProbe();
      script([
        [todos()],
        ...repeatedViews(4),
        [view(PROBE), create('later.txt', 'must not write')],
      ]);
      await expect(generateViaAgent(input, { fs })).rejects.toMatchObject({
        code: 'GENERATION_INCOMPLETE',
      });
      expect(native.stream).toHaveBeenCalledTimes(6);
      expect(writes).toEqual([]);
    });

    it('halts a cycle of calls that repeats unchanged, across the view and a failing edit', async () => {
      seed();
      script([
        [todos()],
        ...Array.from({ length: 5 }, () => [view(), missingEdit()]),
        'Must not complete',
      ]);
      await expect(generateViaAgent(input, { fs })).rejects.toMatchObject({
        code: 'GENERATION_INCOMPLETE',
        message: expect.stringContaining(
          'the same sequence of calls (`str_replace_based_edit_tool` → `str_replace_based_edit_tool`) 5 times in a row',
        ),
      });
      expect(native.stream).toHaveBeenCalledTimes(6);
    });

    it('keeps allowing the same read between different edits', async () => {
      seed();
      const ends: ToolEnd[] = [];
      script([
        [todos()],
        ...Array.from({ length: 6 }, (_, n) => [create(`part${n}.txt`, `Part ${n}`), view()]),
        'Finished',
      ]);
      const result = await generateViaAgent(input, { fs, onEvent: collectToolEnds(ends) });
      expect(result.message).toBe('Finished');
      expect(ends.some((end) => end.isError)).toBe(false);
      expect(writes).toHaveLength(6);
    });

    it('leaves repeated done calls to the done repair limit', async () => {
      seed();
      const verify = vi.fn(async () => ({
        errors: [{ message: 'Broken runtime', source: 'runtime' }],
        warnings: [],
      }));
      script([[todos()], ...Array.from({ length: 5 }, () => [done()]), 'Must not complete']);
      await expect(generateViaAgent(input, { fs, runtimeVerify: verify })).rejects.toMatchObject({
        code: 'GENERATION_INCOMPLETE',
        message: expect.stringContaining('3 done() error rounds'),
      });
      expect(verify).toHaveBeenCalledTimes(3);
      expect(native.stream).toHaveBeenCalledTimes(4);
    });

    it('starts counting again after a queued user message is delivered', async () => {
      seed();
      seedProbe();
      const controller = new AbortController();
      const receipts: ActiveRunMessageV1[] = [];
      const active = new ActiveRunMessages(
        'design',
        'run',
        (row) => receipts.push(row),
        controller.signal,
      );
      const ends: ToolEnd[] = [];
      script([[todos()], ...repeatedViews(4), 'Finished']);
      let views = 0;
      const result = await generateViaAgent(
        { ...input, signal: controller.signal },
        {
          fs,
          activeMessages: active,
          onEvent: collectToolEnds(ends, (end) => {
            if (end.toolName !== 'str_replace_based_edit_tool') return;
            views += 1;
            if (views === 2) {
              active.submit({
                schemaVersion: 1,
                designId: 'design',
                generationId: 'run',
                messageId: 'steer',
                mode: 'steer',
                text: 'Keep going',
              });
            }
          }),
        },
      );
      expect(result.message).toBe('Finished');
      expect(ends.filter((end) => end.toolName === 'str_replace_based_edit_tool')).toHaveLength(4);
      expect(ends.some((end) => end.isError)).toBe(false);
      expect(receipts.at(-1)?.status).toBe('delivered');
    });
  });
});
