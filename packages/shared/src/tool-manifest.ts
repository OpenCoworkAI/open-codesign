export const TOOL_MANIFEST_SCHEMA_VERSION = 1 as const;

export type ToolManifestStatusV1 = 'current' | 'legacy';
export type ToolManifestIconKeyV1 =
  | 'check'
  | 'eye'
  | 'file-edit'
  | 'file-plus'
  | 'image'
  | 'list-checks'
  | 'message-circle-question'
  | 'sliders-horizontal'
  | 'sparkles'
  | 'type'
  | 'wrench';

export interface ToolManifestEntryV1 {
  name: string;
  label: string;
  iconKey: ToolManifestIconKeyV1;
  status: ToolManifestStatusV1;
  requires: Array<
    | 'fs'
    | 'preview'
    | 'image'
    | 'workspaceInspector'
    | 'workspaceReader'
    | 'ask'
    | 'research'
    | 'exploreContext'
    | 'claudeMem'
  >;
}

export interface ToolManifestV1 {
  schemaVersion: typeof TOOL_MANIFEST_SCHEMA_VERSION;
  tools: ToolManifestEntryV1[];
}

export const CURRENT_TOOL_ORDER = [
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
] as const;

export type CurrentToolNameV1 = (typeof CURRENT_TOOL_ORDER)[number];

export const TOOL_MANIFEST_V1: ToolManifestV1 = {
  schemaVersion: TOOL_MANIFEST_SCHEMA_VERSION,
  tools: [
    { name: 'set_title', label: 'set_title', iconKey: 'type', status: 'current', requires: [] },
    {
      name: 'set_todos',
      label: 'set_todos',
      iconKey: 'list-checks',
      status: 'current',
      requires: [],
    },
    { name: 'skill', label: 'skill', iconKey: 'sparkles', status: 'current', requires: [] },
    { name: 'scaffold', label: 'scaffold', iconKey: 'file-plus', status: 'current', requires: [] },
    {
      name: 'inspect_workspace',
      label: 'inspect_workspace',
      iconKey: 'wrench',
      status: 'current',
      requires: ['workspaceInspector'],
    },
    {
      name: 'explore_context',
      label: 'explore_context',
      iconKey: 'eye',
      status: 'current',
      requires: ['exploreContext'],
    },
    {
      name: 'str_replace_based_edit_tool',
      label: 'edit',
      iconKey: 'file-edit',
      status: 'current',
      requires: ['fs'],
    },
    {
      name: 'decompose_to_ui_kit',
      label: 'decompose_to_ui_kit',
      iconKey: 'file-plus',
      status: 'current',
      requires: ['fs'],
    },
    {
      name: 'verify_ui_kit_parity',
      label: 'verify_ui_kit_parity',
      iconKey: 'check',
      status: 'current',
      requires: ['fs'],
    },
    {
      name: 'verify_ui_kit_visual_parity',
      label: 'verify_ui_kit_visual_parity',
      iconKey: 'eye',
      status: 'current',
      requires: ['fs'],
    },
    { name: 'done', label: 'done', iconKey: 'check', status: 'current', requires: ['fs'] },
    { name: 'preview', label: 'preview', iconKey: 'eye', status: 'current', requires: ['preview'] },
    {
      name: 'generate_image_asset',
      label: 'generate_image_asset',
      iconKey: 'image',
      status: 'current',
      requires: ['image'],
    },
    {
      name: 'tweaks',
      label: 'tweaks',
      iconKey: 'sliders-horizontal',
      status: 'current',
      requires: ['workspaceReader'],
    },
    {
      name: 'ask',
      label: 'ask',
      iconKey: 'message-circle-question',
      status: 'current',
      requires: ['ask'],
    },
    {
      name: 'web_search',
      label: 'web_search',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'web_fetch',
      label: 'web_fetch',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'research_evidence',
      label: 'research_evidence',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'research_slide',
      label: 'research_slide',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'research_export',
      label: 'research_export',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'research_records',
      label: 'research_records',
      iconKey: 'wrench',
      status: 'current',
      requires: ['research'],
    },
    {
      name: 'claude_mem_recall',
      label: 'claude_mem_recall',
      iconKey: 'eye',
      status: 'current',
      requires: ['claudeMem'],
    },
    {
      name: 'text_editor',
      label: 'legacy tool',
      iconKey: 'wrench',
      status: 'legacy',
      requires: [],
    },
    { name: 'load_skill', label: 'legacy tool', iconKey: 'wrench', status: 'legacy', requires: [] },
    {
      name: 'verify_html',
      label: 'legacy tool',
      iconKey: 'wrench',
      status: 'legacy',
      requires: [],
    },
    { name: 'read_url', label: 'legacy tool', iconKey: 'wrench', status: 'legacy', requires: [] },
    {
      name: 'read_design_system',
      label: 'legacy tool',
      iconKey: 'wrench',
      status: 'legacy',
      requires: [],
    },
    { name: 'list_files', label: 'legacy tool', iconKey: 'wrench', status: 'legacy', requires: [] },
  ],
};

export function getToolManifestEntry(name: string): ToolManifestEntryV1 | undefined {
  return TOOL_MANIFEST_V1.tools.find((tool) => tool.name === name);
}

export function isCurrentToolName(name: string): name is CurrentToolNameV1 {
  return CURRENT_TOOL_ORDER.includes(name as CurrentToolNameV1);
}

export function currentToolManifestEntries(): ToolManifestEntryV1[] {
  return CURRENT_TOOL_ORDER.map((name) => {
    const entry = getToolManifestEntry(name);
    if (!entry) throw new Error(`Missing current tool manifest entry: ${name}`);
    return entry;
  });
}
