import { RECOVERY_CATEGORIES } from '@open-codesign/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  availableLocales,
  getCurrentLocale,
  initI18n,
  isSupportedLocale,
  normalizeLocale,
  setLocale,
} from './index';
import arEG from './locales/ar-EG.json';
import en from './locales/en.json';

describe('provider recovery translations', () => {
  it.each(
    availableLocales,
  )('has a recovery hint for every category in %s without fallback', async (locale) => {
    const { i18n } = await import('./index');
    await initI18n(locale);
    for (const category of RECOVERY_CATEGORIES) {
      const text = i18n.getResource(locale, 'translation', `diagnostics.recovery.${category}`);
      expect(typeof text).toBe('string');
      expect(text.trim().length).toBeGreaterThan(0);
    }
    await setLocale('en');
  });
});

describe('image response preference labels', () => {
  it.each([
    'en',
    'zh-CN',
    'es',
    'pt-BR',
  ])('defines the image test action, loading, outcome and credit disclosure in %s', async (locale) => {
    const { i18n } = await import('./index');
    await initI18n(locale);
    const english = i18n.getResource('en', 'translation', 'settings.imageGen') as Record<
      string,
      unknown
    >;
    const localized = i18n.getResource(locale, 'translation', 'settings.imageGen') as Record<
      string,
      unknown
    >;
    expect(Object.keys(localized).sort()).toEqual(Object.keys(english).sort());
    for (const key of ['testConnection', 'testing', 'testHint', 'testOk', 'testFailed']) {
      expect(typeof localized[key]).toBe('string');
      expect(String(localized[key]).trim().length).toBeGreaterThan(0);
      if (locale !== 'en') expect(localized[key]).not.toBe(english[key]);
    }
    await setLocale('en');
  });
  it.each([
    ['en', 'Request base64 response'],
    ['zh-CN', '请求 base64 响应'],
    ['es', 'Solicitar respuesta en base64'],
    ['pt-BR', 'Solicitar resposta em base64'],
  ])('localizes the preference in %s', async (locale, label) => {
    const { i18n } = await import('./index');
    await initI18n(locale);
    expect(i18n.t('settings.imageGen.requestBase64')).toBe(label);
    await setLocale('en');
  });

  it('localizes the whole image generation panel in Portuguese without English fallback', async () => {
    const { i18n } = await import('./index');
    await initI18n('pt-BR');
    const english = i18n.getResource('en', 'translation', 'settings.imageGen');
    const portuguese = i18n.getResource('pt-BR', 'translation', 'settings.imageGen');
    expect(Object.keys(portuguese).sort()).toEqual(Object.keys(english).sort());
    expect(Object.keys(portuguese.status).sort()).toEqual(Object.keys(english.status).sort());
    expect(Object.keys(portuguese.toast).sort()).toEqual(Object.keys(english.toast).sort());
    expect(i18n.t('settings.imageGen.title')).toBe('Assistente de geração de imagens');
    expect(i18n.t('settings.tabs.images')).toBe('API de imagens');
    await setLocale('en');
  });
});

describe('normalizeLocale', () => {
  it('returns the value unchanged when it is supported', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
  });

  it('coalesces common Chinese variants to zh-CN', () => {
    expect(normalizeLocale('zh')).toBe('zh-CN');
    expect(normalizeLocale('zh-Hans')).toBe('zh-CN');
    expect(normalizeLocale('zh-Hans-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh_CN')).toBe('zh-CN');
  });

  it('maps en-US / en-GB to en', () => {
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('en-GB')).toBe('en');
  });

  it('falls back to en for unsupported locales and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeLocale('fr-FR')).toBe('en');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('falls back to en for nullish input without warning', () => {
    expect(normalizeLocale(undefined)).toBe('en');
    expect(normalizeLocale(null)).toBe('en');
  });
});

describe('isSupportedLocale', () => {
  it('matches exactly the available locales', () => {
    for (const code of availableLocales) {
      expect(isSupportedLocale(code)).toBe(true);
    }
    expect(isSupportedLocale('fr')).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
    expect(isSupportedLocale('')).toBe(false);
  });
});

describe('initI18n + setLocale (live switching)', () => {
  it('boots and serves translated strings for both locales', async () => {
    const { i18n } = await import('./index');
    await initI18n('en');
    expect(i18n.t('chat.placeholder')).toBe('Describe what to design…');
    expect(i18n.t('common.send')).toBe('Send');

    await setLocale('zh-CN');
    expect(i18n.t('chat.placeholder')).toBe('想设计什么？');
    expect(i18n.t('common.preAlpha')).toBe('预览版');

    await setLocale('en');
    expect(i18n.t('common.send')).toBe('Send');
  });

  it('warns and surfaces a visible marker when a key is missing', async () => {
    const { i18n } = await import('./index');
    await initI18n('en');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const value = i18n.t('common.thisKeyDoesNotExist');
    // parseMissingKeyHandler in dev wraps with ⟦…⟧ brackets.
    expect(value).toContain('thisKeyDoesNotExist');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('setLocale updates getCurrentLocale and i18n.t() immediately (no restart needed)', async () => {
    const { i18n } = await import('./index');
    await initI18n('en');
    expect(getCurrentLocale()).toBe('en');
    expect(i18n.t('common.send')).toBe('Send');

    await setLocale('zh-CN');
    expect(getCurrentLocale()).toBe('zh-CN');
    expect(i18n.t('common.send')).toBe('发送');

    await setLocale('en');
    expect(getCurrentLocale()).toBe('en');
    expect(i18n.t('common.send')).toBe('Send');
  });
});

describe('onboarding i18n keys (Welcome / PasteKey / ChooseModel)', () => {
  it('returns correct English strings for all onboarding screens', async () => {
    const { i18n } = await import('./index');
    await initI18n('en');

    // Welcome
    expect(i18n.t('onboarding.welcome.title')).toBe('Design with any model.');
    expect(i18n.t('onboarding.welcome.tryFree')).toBe('Try free now');
    expect(i18n.t('onboarding.welcome.useKey')).toBe('Use my API key');
    expect(i18n.t('onboarding.welcome.whereToGetKey')).toBe('Where to get a key');

    // PasteKey
    expect(i18n.t('onboarding.paste.title')).toBe('Paste your API key');
    expect(i18n.t('onboarding.paste.back')).toBe('Back');
    expect(i18n.t('onboarding.paste.continue')).toBe('Continue');
    expect(i18n.t('onboarding.paste.connectionTest.button')).toBe('Test');
    expect(i18n.t('onboarding.paste.connectionTest.ok')).toBe('Connected');

    // ChooseModel
    expect(i18n.t('onboarding.choose.title')).toBe('Pick default models');
    expect(i18n.t('onboarding.choose.finish')).toBe('Finish');
    expect(i18n.t('onboarding.choose.back')).toBe('Back');
  });

  it('switches all onboarding strings to Chinese when locale is zh-CN', async () => {
    const { i18n } = await import('./index');
    await initI18n('en');
    await setLocale('zh-CN');

    // Welcome
    expect(i18n.t('onboarding.welcome.title')).toBe('选择你的设计模型。');
    expect(i18n.t('onboarding.welcome.tryFree')).toBe('免费试用');
    expect(i18n.t('onboarding.welcome.useKey')).toBe('使用我的 API Key');
    expect(i18n.t('onboarding.welcome.whereToGetKey')).toBe('在哪里获取 Key');

    // PasteKey
    expect(i18n.t('onboarding.paste.title')).toBe('粘贴你的 API Key');
    expect(i18n.t('onboarding.paste.back')).toBe('返回');
    expect(i18n.t('onboarding.paste.continue')).toBe('继续');
    expect(i18n.t('onboarding.paste.connectionTest.button')).toBe('测试连通');
    expect(i18n.t('onboarding.paste.connectionTest.ok')).toBe('连接成功');

    // ChooseModel
    expect(i18n.t('onboarding.choose.title')).toBe('选择默认模型');
    expect(i18n.t('onboarding.choose.finish')).toBe('完成设置');
    expect(i18n.t('onboarding.choose.back')).toBe('返回');

    // Reset to en for other tests
    await setLocale('en');
  });
});

describe('LiteLLM connection diagnostics', () => {
  const keys = [
    'settings.providers.litellm.diagnostics.auth',
    'settings.providers.litellm.diagnostics.notFound',
    'settings.providers.litellm.diagnostics.notFoundLocal',
    'settings.providers.litellm.diagnostics.unreachable',
  ] as const;

  it.each([
    ['en', 'master or virtual key', 'keyless', '/v1', 'port 4000', 'Start the LiteLLM proxy'],
    ['zh-CN', 'master key', '无 Key', '/v1', '4000', '启动 LiteLLM'],
    ['es', 'master key', 'sin clave', '/v1', '4000', 'proxy de LiteLLM'],
    ['pt-BR', 'master key', 'sem chave', '/v1', '4000', 'proxy LiteLLM'],
  ] as const)('localizes LiteLLM failure hints in %s', async (locale, auth, keyless, suffix, port, start) => {
    const { i18n } = await import('./index');
    await initI18n(locale);
    const authText = i18n.t(keys[0]);
    const notFound = i18n.t(keys[1]);
    const notFoundLocal = i18n.t(keys[2]);
    const unreachable = i18n.t(keys[3]);
    expect(authText).toContain(auth);
    expect(authText).toContain(keyless);
    expect(notFound).toContain(suffix);
    expect(notFound).not.toContain('4000');
    expect(notFoundLocal).toContain(suffix);
    expect(notFoundLocal).toContain(port);
    expect(unreachable).toContain(start);
    for (const key of keys) {
      expect(i18n.t(key)).not.toBe(key);
    }
    await setLocale('en');
  });
});

describe('ar-EG locale keys', () => {
  const flatten = (node: unknown, prefix = ''): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
          flatten(value, prefix ? `${prefix}.${key}` : key),
        )
      : [prefix];

  it('matches the English keys, with the six Arabic plural forms for each plural message', () => {
    const enKeys = flatten(en);
    const pluralBases = new Set(
      enKeys.filter((k) => /_(one|other)$/.test(k)).map((k) => k.replace(/_(one|other)$/, '')),
    );
    const expected = new Set<string>();
    for (const key of enKeys) {
      const base = key.replace(/_(one|other)$/, '');
      if (base !== key && pluralBases.has(base)) {
        for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) {
          expected.add(`${base}_${form}`);
        }
      } else {
        expected.add(key);
      }
    }
    expect(flatten(arEG).sort()).toEqual([...expected].sort());
  });
});

describe('design system library brand translations', () => {
  it.each(
    availableLocales,
  )('defines all 25 built-in brand descriptions and categories in %s', async (locale) => {
    const { i18n } = await import('./index');
    await initI18n(locale);
    const englishBrands = i18n.getResource('en', 'translation', 'library.brand') as Record<
      string,
      string
    >;
    const localizedBrands = i18n.getResource(locale, 'translation', 'library.brand') as Record<
      string,
      string
    >;
    expect(Object.keys(englishBrands)).toHaveLength(25);
    expect(Object.keys(localizedBrands).sort()).toEqual(Object.keys(englishBrands).sort());
    for (const [slug, text] of Object.entries(localizedBrands)) {
      expect(typeof text, `${locale}:brand:${slug}`).toBe('string');
      expect(text.trim().length, `${locale}:brand:${slug}`).toBeGreaterThan(0);
    }

    const englishCategories = i18n.getResource('en', 'translation', 'library.categories') as Record<
      string,
      string
    >;
    const localizedCategories = i18n.getResource(
      locale,
      'translation',
      'library.categories',
    ) as Record<string, string>;
    expect(Object.keys(localizedCategories).sort()).toEqual(Object.keys(englishCategories).sort());
    for (const [category, text] of Object.entries(localizedCategories)) {
      expect(typeof text, `${locale}:category:${category}`).toBe('string');
      expect(text.trim().length, `${locale}:category:${category}`).toBeGreaterThan(0);
    }
    await setLocale('en');
  });
});
