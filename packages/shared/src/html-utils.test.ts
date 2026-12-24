import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities } from './html-utils';

describe('decodeHtmlEntities', () => {
  it('decodes valid named entities without letting a bare ampersand swallow later entities', () => {
    expect(decodeHtmlEntities('R&D &amp; Design')).toBe('R&D & Design');
    expect(decodeHtmlEntities('https://example.com/?a=1&b=2&amp;c=3')).toBe(
      'https://example.com/?a=1&b=2&c=3',
    );
    expect(decodeHtmlEntities('&unknown; &amp; &lt;tag&gt;')).toBe('&unknown; & <tag>');
  });

  it('decodes adjacent and semicolon-omitted numeric references without consuming trailing text', () => {
    expect(decodeHtmlEntities('javascript&#x09&#58;alert(1)')).toBe('javascript\t:alert(1)');
    expect(decodeHtmlEntities('&#106&#97&#118&#97&#115&#99&#114&#105&#112&#116&#58alert(1)')).toBe(
      'javascript:alert(1)',
    );
    expect(decodeHtmlEntities('java&Tab;script&colon;alert(1)')).toBe('java\tscript:alert(1)');
    expect(decodeHtmlEntities('java&NewLine;script:alert(1)')).toBe('java\nscript:alert(1)');
  });

  it('leaves malformed numeric references intact without swallowing subsequent entities', () => {
    expect(decodeHtmlEntities('&#x; &amp; &#; &lt;')).toBe('&#x; & &#; <');
    expect(decodeHtmlEntities('&#xZZ; &amp; ok')).toBe('&#xZZ; & ok');
  });

  it('replaces surrogate code points and drops out-of-range numeric references safely', () => {
    expect(decodeHtmlEntities('&#xD800;')).toBe('\uFFFD');
    expect(decodeHtmlEntities('&#x110000;ok')).toBe('ok');
  });
});
