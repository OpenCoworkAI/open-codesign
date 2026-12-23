import { CodesignError } from '@open-codesign/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../electron-runtime', () => ({
  app: { getPath: vi.fn(() => '/tmp/open-codesign-test') },
  ipcMain: { handle: vi.fn() },
}));

import {
  dropCurrentPromptEchoFromChatRows,
  inspectTurnMemorySignals,
  normalizeGenerationFailure,
  shouldRunUserMemoryCandidateCapture,
  shouldUpdateWorkspaceMemory,
  WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL,
} from './generate';

describe('generation failure recovery context', () => {
  function normalize(err: unknown) {
    return normalizeGenerationFailure({
      err,
      signal: new AbortController().signal,
      provider: 'custom-relay',
      modelId: 'test-model',
      baseUrl: 'https://relay.example/v1',
      wire: 'openai-chat',
    });
  }

  it('tags an unsupported role without misclassifying the gateway', () => {
    const err = Object.assign(new Error('unsupported role: developer'), { status: 400 });
    expect(normalize(err).error).toMatchObject({
      upstream_recovery_category: 'model_not_supported_role',
      upstream_status: 400,
      upstream_provider: 'custom-relay',
      upstream_model_id: 'test-model',
    });
  });

  it('keeps nested network cause identity for renderer diagnostics', () => {
    const err = new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    expect(normalize(err).error).toMatchObject({
      upstream_recovery_category: 'network_unreachable',
      upstream_code: 'ECONNREFUSED',
    });
  });

  it('retains the category computed from the wrapped provider response', () => {
    const err = new CodesignError('Provider request failed', 'PROVIDER_ERROR', {
      cause: { status: 429, code: 'insufficient_quota', message: 'quota exhausted' },
    });
    expect(normalize(err)).toMatchObject({
      upstreamStatus: 429,
      error: {
        upstream_status: 429,
        upstream_code: 'insufficient_quota',
        upstream_recovery_category: 'billing',
      },
    });
  });

  it('uses structured SDK error messages and preserves upstream context', () => {
    const err = {
      response: { status: 400, data: { error: { message: 'unsupported role: system' } } },
      upstream_provider: 'original-provider',
    };
    expect(normalize(err).error).toMatchObject({
      upstream_recovery_category: 'model_not_supported_role',
      upstream_status: 400,
      upstream_provider: 'original-provider',
    });
  });
});

describe('generate IPC memory preference helpers', () => {
  it('captures user memory candidates only when the memory system and user auto-update are enabled', () => {
    expect(
      shouldRunUserMemoryCandidateCapture({
        memoryEnabled: true,
        userMemoryAutoUpdate: true,
      }),
    ).toBe(true);
    expect(
      shouldRunUserMemoryCandidateCapture({
        memoryEnabled: true,
        userMemoryAutoUpdate: false,
      }),
    ).toBe(false);
    expect(
      shouldRunUserMemoryCandidateCapture({
        memoryEnabled: false,
        userMemoryAutoUpdate: true,
      }),
    ).toBe(false);
  });

  it('inspects turn tool results for DESIGN.md mutations and answered ask clarifications', () => {
    expect(
      inspectTurnMemorySignals([
        {
          role: 'toolResult',
          toolName: 'str_replace_based_edit_tool',
          details: { command: 'view', path: 'DESIGN.md', result: { numLines: 20 } },
        },
        {
          role: 'toolResult',
          toolName: 'str_replace_based_edit_tool',
          details: {
            command: 'str_replace',
            path: 'DESIGN.md',
            result: { failed: true, message: 'old_str not found' },
          },
        },
        {
          role: 'toolResult',
          toolName: 'ask',
          details: { status: 'skipped', answers: [] },
        },
      ]),
    ).toEqual({ designMdChanged: false, hasAskClarificationInTurn: false });

    expect(
      inspectTurnMemorySignals([
        {
          role: 'toolResult',
          toolName: 'str_replace_based_edit_tool',
          details: { command: 'str_replace', path: 'DESIGN.md', result: { path: 'DESIGN.md' } },
        },
        {
          role: 'toolResult',
          toolName: 'ask',
          details: { status: 'answered', answers: [{ questionId: 'q1', value: 'Editorial' }] },
        },
      ]),
    ).toEqual({ designMdChanged: true, hasAskClarificationInTurn: true });
  });

  it('throttles routine workspace memory updates while triggering immediately on key signals', () => {
    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: false,
        aggressivePruneDetected: false,
        designMdChanged: false,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: 1,
      }),
    ).toEqual({ shouldUpdate: true, reason: 'initial_create' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: false,
        designMdChanged: false,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: 1,
      }),
    ).toEqual({ shouldUpdate: false, reason: 'throttled' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: false,
        designMdChanged: false,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL - 1,
      }),
    ).toEqual({ shouldUpdate: false, reason: 'throttled' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: false,
        designMdChanged: false,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL,
      }),
    ).toEqual({ shouldUpdate: true, reason: 'turn_interval' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: true,
        designMdChanged: false,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: 1,
      }),
    ).toEqual({ shouldUpdate: true, reason: 'aggressive_prune' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: false,
        designMdChanged: true,
        hasAskClarificationInTurn: false,
        turnsSinceLastUpdate: 1,
      }),
    ).toEqual({ shouldUpdate: true, reason: 'design_md_changed' });

    expect(
      shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: true,
        aggressivePruneDetected: false,
        designMdChanged: false,
        hasAskClarificationInTurn: true,
        turnsSinceLastUpdate: 1,
      }),
    ).toEqual({ shouldUpdate: true, reason: 'ask_clarification' });
  });
});

describe('generate IPC chat-row preflight helpers', () => {
  it('drops the optimistic current user row before main-process planning', () => {
    const rows = [
      {
        schemaVersion: 1,
        id: 0,
        designId: 'design-1',
        seq: 0,
        kind: 'user',
        payload: { text: 'make something cool' },
        snapshotId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ] as const;

    expect(dropCurrentPromptEchoFromChatRows([...rows], 'make something cool')).toEqual([]);
  });

  it('keeps real prior turns even when the prompt text differs', () => {
    const rows = [
      {
        schemaVersion: 1,
        id: 0,
        designId: 'design-1',
        seq: 0,
        kind: 'user',
        payload: { text: 'make something cool' },
        snapshotId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ] as const;

    expect(dropCurrentPromptEchoFromChatRows([...rows], 'make it brighter')).toHaveLength(1);
  });
});
