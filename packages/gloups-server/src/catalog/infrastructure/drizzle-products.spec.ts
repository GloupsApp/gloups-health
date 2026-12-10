import { describe, expect, it } from 'bun:test';
import { containsPattern } from './drizzle-products';

describe('containsPattern', () => {
  it('looks for the words anywhere, whatever their case', () => {
    expect(containsPattern('Riz Basmati')).toBe('%riz basmati%');
  });

  it('reads wildcards and backslashes as the characters typed', () => {
    expect(containsPattern('100%')).toBe('%100\\%%');
    expect(containsPattern('a_b')).toBe('%a\\_b%');
    expect(containsPattern('c\\d')).toBe('%c\\\\d%');
  });
});
