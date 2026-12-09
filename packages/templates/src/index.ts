/**
 * Built-in demo prompts. Aligned with the eight Claude Design demos
 * we committed to replicate (see docs/VISION.md).
 *
 * Per-locale variants live under ./locales/. Use `getDemos(locale)` /
 * `getDemo(id, locale)` for new code; `BUILTIN_DEMOS` is kept as an
 * English alias for backward compatibility with pre-i18n callers.
 */

import { availableLocales, type Locale, normalizeLocale } from '@open-codesign/i18n';
import { enDemos } from './locales/en';
import { esDemos } from './locales/es';
import { ptBRDemos } from './locales/pt-BR';
import { zhCNDemos } from './locales/zh-CN';

export {
  EXAMPLE_FEATURES,
  EXAMPLES,
  type Example,
  type ExampleCategory,
  type ExampleContent,
  type ExampleFeature,
  getExample,
  getExamples,
  type LocalizedExample,
} from './examples/index';

export interface DemoTemplate {
  id: string;
  title: string;
  description: string;
  prompt: string;
}

const REGISTRY: Record<Locale, DemoTemplate[]> = {
  en: enDemos,
  es: esDemos,
  'pt-BR': ptBRDemos,
  'zh-CN': zhCNDemos,
  // Demo prompts are not translated yet; Arabic UI uses the English set.
  'ar-EG': enDemos,
};

export function getDemos(locale: string | undefined): DemoTemplate[] {
  const target = normalizeLocale(locale);
  const demos = REGISTRY[target];
  if (!demos) {
    console.warn(
      `[templates] no demos registered for locale "${target}"; falling back to "en". ` +
        `Supported: ${availableLocales.join(', ')}`,
    );
    return enDemos;
  }
  return demos;
}

export function getDemo(id: string, locale?: string): DemoTemplate | undefined {
  return getDemos(locale).find((d) => d.id === id);
}

/**
 * @deprecated Use `getDemos(locale)`. Kept as an English-only alias so existing
 * imports do not break while the renderer migrates to the locale-aware API.
 */
export const BUILTIN_DEMOS: DemoTemplate[] = enDemos;
