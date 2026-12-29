import type { AnalyzeCodebaseResult } from '@open-codesign/shared';
import { useCodesignStore } from '../../store';

const MAX_ANALYZE_PROMPT_CHARS = 30_000;

export function groupDesignSystems<T extends { builtin: boolean }>(
  systems: T[],
): { builtin: T[]; personal: T[] } {
  return { builtin: systems.filter((s) => s.builtin), personal: systems.filter((s) => !s.builtin) };
}

export function collectBuiltinCategories<T extends { builtin: boolean; category?: string }>(
  systems: T[],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const system of systems) {
    if (!system.builtin || !system.category || seen.has(system.category)) continue;
    seen.add(system.category);
    result.push(system.category);
  }
  return result;
}

export function formatAnalyzeCodebasePrompt(
  result: Pick<AnalyzeCodebaseResult, 'prompt' | 'referenceText'>,
): string {
  const prompt = result.prompt.trim();
  const ref = result.referenceText.trim();
  if (!ref) return prompt.slice(0, MAX_ANALYZE_PROMPT_CHARS);
  const combined = `${prompt}\n\n${ref}`;
  if (combined.length <= MAX_ANALYZE_PROMPT_CHARS) return combined;
  return `${combined.slice(0, MAX_ANALYZE_PROMPT_CHARS - 16)}\n...[truncated]`;
}

export async function editLibrarySystem(id: string, prompt?: string): Promise<void> {
  const api = window.codesign?.designSystems;
  if (!api) throw new Error('Design system library unavailable');
  const design = await api.edit(id);
  const store = useCodesignStore.getState();
  await store.loadDesigns();
  await useCodesignStore.getState().switchDesign(design.id);
  useCodesignStore.getState().setView('workspace');
  if (prompt?.trim()) await useCodesignStore.getState().sendPrompt({ prompt });
}
