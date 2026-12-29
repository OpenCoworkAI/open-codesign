import { CURRENT_TOOL_ORDER, TOOL_MANIFEST_V1 } from '@open-codesign/shared';
import { describe, expect, it } from 'vitest';
import { availableToolNames } from './tool-manifest';

describe('tool-manifest', () => {
  it('keeps the default current tool order in one manifest', () => {
    expect(CURRENT_TOOL_ORDER).toEqual([
      'set_title',
      'set_todos',
      'skill',
      'scaffold',
      'inspect_workspace',
      'explore_context',
      'str_replace_based_edit_tool',
      'decompose_to_ui_kit',
      'verify_ui_kit_parity',
      'verify_ui_kit_visual_parity',
      'done',
      'preview',
      'generate_image_asset',
      'tweaks',
      'ask',
      'web_search',
      'web_fetch',
      'research_evidence',
      'research_slide',
      'research_export',
      'research_records',
      'claude_mem_recall',
    ]);
    const currentNames = TOOL_MANIFEST_V1.tools
      .filter((tool) => tool.status === 'current')
      .map((tool) => tool.name);
    expect(currentNames).toEqual([...CURRENT_TOOL_ORDER]);
  });

  it('hides fs-bound tools when fs is unavailable', () => {
    const tools = availableToolNames({
      fs: false,
      preview: true,
      image: true,
      workspaceInspector: true,
      workspaceReader: true,
      ask: true,
    });
    expect(tools).not.toContain('str_replace_based_edit_tool');
    expect(tools).not.toContain('done');
    expect(tools).toContain('preview');
    expect(tools).toContain('generate_image_asset');
  });

  it('gates preview, image, inspect, tweaks, and ask on host capabilities', () => {
    const tools = availableToolNames({
      fs: true,
      preview: false,
      image: false,
      workspaceInspector: false,
      workspaceReader: false,
      ask: false,
    });
    expect(tools).toEqual([
      'set_title',
      'set_todos',
      'skill',
      'scaffold',
      'str_replace_based_edit_tool',
      'decompose_to_ui_kit',
      'verify_ui_kit_parity',
      'verify_ui_kit_visual_parity',
      'done',
    ]);
  });

  it('exposes inspect_workspace and explore_context when their host capabilities are available', () => {
    const tools = availableToolNames({
      fs: true,
      preview: false,
      image: false,
      workspaceInspector: true,
      exploreContext: true,
      workspaceReader: false,
      ask: false,
    });

    expect(tools).toContain('inspect_workspace');
    expect(tools).toContain('explore_context');
    expect(tools).not.toContain('claude_mem_recall');
  });

  it('exposes claude_mem_recall only when claudeMem host capability is enabled', () => {
    const tools = availableToolNames({
      fs: true,
      preview: false,
      image: false,
      workspaceInspector: false,
      workspaceReader: false,
      ask: false,
      claudeMem: true,
    });
    expect(tools).toContain('claude_mem_recall');
  });
});
