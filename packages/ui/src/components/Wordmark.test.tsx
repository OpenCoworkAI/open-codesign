/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Wordmark } from './Wordmark';

describe('Wordmark', () => {
  it('uses CSS theme custom properties instead of hardcoded hex colors for dark-mode legibility', () => {
    render(<Wordmark badge="v0.4.0" size="titlebar" />);

    const openSpan = screen.getByText('Open');
    const coDesignSpan = screen.getByText('CoDesign');
    const badgeSpan = screen.getByText('v0.4.0');

    expect(openSpan.getAttribute('style')).toContain('var(--color-wordmark-primary');
    expect(coDesignSpan.getAttribute('style')).toContain('var(--color-wordmark-accent');
    expect(badgeSpan.getAttribute('style')).toContain('var(--color-text-secondary');
  });

  it.each([':root', '.dark'])('defines both wordmark colors in %s', (selector) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync(`${import.meta.dirname}/../tokens.css`, 'utf8'));
    const theme = Array.from(sheet.cssRules).find(
      (rule): rule is CSSStyleRule =>
        rule instanceof CSSStyleRule && rule.selectorText === selector,
    );

    expect(theme?.style.getPropertyValue('--color-wordmark-primary')).toBeTruthy();
    expect(theme?.style.getPropertyValue('--color-wordmark-accent')).toBeTruthy();
  });
});
