import { describe, expect, it } from 'vitest';
import { normalizeReferenceUrl } from './locale';

describe('normalizeReferenceUrl', () => {
  it('leaves absolute URLs unchanged', () => {
    expect(normalizeReferenceUrl('https://example.com/path?q=1')).toBe(
      'https://example.com/path?q=1',
    );
    expect(normalizeReferenceUrl('http://example.com')).toBe('http://example.com');
  });

  it('adds https to scheme-less URLs', () => {
    expect(normalizeReferenceUrl('example.com')).toBe('https://example.com');
    expect(normalizeReferenceUrl('www.example.com/path?q=1')).toBe(
      'https://www.example.com/path?q=1',
    );
  });

  it('turns protocol-relative URLs into https', () => {
    expect(normalizeReferenceUrl('//example.com')).toBe('https://example.com');
  });

  it('trims whitespace and treats empty input as absent', () => {
    expect(normalizeReferenceUrl('  example.com  ')).toBe('https://example.com');
    expect(normalizeReferenceUrl('')).toBeUndefined();
    expect(normalizeReferenceUrl('   ')).toBeUndefined();
    expect(normalizeReferenceUrl(undefined)).toBeUndefined();
  });
});
