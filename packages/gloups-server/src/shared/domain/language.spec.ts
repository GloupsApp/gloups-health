import { describe, expect, it } from 'bun:test';
import { parseAcceptLanguage } from './language';

describe('parseAcceptLanguage', () => {
  it('speaks English to a request that says nothing', () => {
    expect(parseAcceptLanguage(undefined)).toBe('en');
    expect(parseAcceptLanguage('')).toBe('en');
  });

  it('reads the language the app sends', () => {
    expect(parseAcceptLanguage('fr')).toBe('fr');
    expect(parseAcceptLanguage('en')).toBe('en');
  });

  it('ignores the region and the case', () => {
    expect(parseAcceptLanguage('fr-CA')).toBe('fr');
    expect(parseAcceptLanguage('EN-gb')).toBe('en');
  });

  it('takes the first language the app speaks, in the order given', () => {
    expect(parseAcceptLanguage('de-DE, fr;q=0.9, en;q=0.9')).toBe('fr');
    expect(parseAcceptLanguage('es, en, fr')).toBe('en');
  });

  it('follows the weights over the order', () => {
    expect(parseAcceptLanguage('en;q=0.5, fr;q=0.8')).toBe('fr');
    expect(parseAcceptLanguage('fr;q=0.3,en')).toBe('en');
  });

  it('never picks a language refused with a weight of zero', () => {
    expect(parseAcceptLanguage('fr;q=0, en;q=0.1')).toBe('en');
    expect(parseAcceptLanguage('fr;q=0')).toBe('en');
  });

  it('falls back to English for anything it cannot use', () => {
    expect(parseAcceptLanguage('de, es;q=0.5')).toBe('en');
    expect(parseAcceptLanguage('*')).toBe('en');
    expect(parseAcceptLanguage('fr;q=abc')).toBe('en');
    expect(parseAcceptLanguage(' , ;')).toBe('en');
  });
});
