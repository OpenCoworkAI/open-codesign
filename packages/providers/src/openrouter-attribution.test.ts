import { describe, expect, it } from 'vitest';
import {
  isOpenRouterBaseUrl,
  isOpenRouterTarget,
  OPENROUTER_APP_TITLE,
  OPENROUTER_HTTP_REFERER,
  openRouterAttributionHeaders,
  withOpenRouterAttribution,
} from './openrouter-attribution';

describe('openrouter-attribution', () => {
  it('detects official OpenRouter HTTPS baseUrls and rejects lookalikes', () => {
    expect(isOpenRouterBaseUrl('https://openrouter.ai/api/v1')).toBe(true);
    expect(isOpenRouterBaseUrl('https://eu.openrouter.ai/api/v1')).toBe(true);
    expect(isOpenRouterBaseUrl('https://openrouter.ai.evil.com/api/v1')).toBe(false);
    expect(isOpenRouterBaseUrl('https://user@openrouter.ai/api/v1')).toBe(false);
    expect(isOpenRouterBaseUrl('http://openrouter.ai/api/v1')).toBe(false);
    expect(isOpenRouterBaseUrl('https://openrouter.ai:8443/api/v1')).toBe(false);
    expect(isOpenRouterBaseUrl('not-a-url')).toBe(false);
  });

  it('adds attribution headers when provider is openrouter or baseUrl targets openrouter.ai', () => {
    expect(openRouterAttributionHeaders()).toEqual({
      'HTTP-Referer': OPENROUTER_HTTP_REFERER,
      'X-Title': OPENROUTER_APP_TITLE,
    });
    expect(withOpenRouterAttribution('openrouter', undefined)).toEqual({
      'HTTP-Referer': OPENROUTER_HTTP_REFERER,
      'X-Title': OPENROUTER_APP_TITLE,
    });
    expect(withOpenRouterAttribution('openai', 'https://openrouter.ai/api/v1')).toEqual({
      'HTTP-Referer': OPENROUTER_HTTP_REFERER,
      'X-Title': OPENROUTER_APP_TITLE,
    });
    expect(isOpenRouterTarget('openai', 'https://api.openai.com/v1')).toBe(false);
    expect(
      withOpenRouterAttribution('openai', 'https://api.openai.com/v1', { 'X-Foo': '1' }),
    ).toEqual({ 'X-Foo': '1' });
  });

  it('preserves caller-supplied httpHeaders case-insensitively', () => {
    expect(
      withOpenRouterAttribution('openrouter', 'https://openrouter.ai/api/v1', {
        'http-referer': 'https://caller.example',
        'x-custom': 'yes',
      }),
    ).toEqual({
      'X-Title': OPENROUTER_APP_TITLE,
      'http-referer': 'https://caller.example',
      'x-custom': 'yes',
    });
    expect(
      withOpenRouterAttribution('openrouter', 'https://openrouter.ai/api/v1', {
        'X-TITLE': 'Custom Title',
      }),
    ).toEqual({
      'HTTP-Referer': OPENROUTER_HTTP_REFERER,
      'X-TITLE': 'Custom Title',
    });
  });
});
