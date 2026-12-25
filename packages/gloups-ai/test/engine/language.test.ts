import { describe, expect, it } from 'bun:test';
import { PICKABLE_UNITS } from '@gloups/domain/rules/units';
import { Array as Arr, String as Str } from 'effect';

import { languageInstruction, UNIT_CODES } from '../../src/engine/language.ts';

describe('languageInstruction', () => {
  it('adds nothing in French, the language of the prompts', () => {
    expect(languageInstruction('fr')).toBe('');
  });

  const english = languageInstruction('en');

  it('starts on a block of its own, so it can follow any prompt', () => {
    expect(Str.startsWith(english, '\n\n# Output language\n')).toBe(true);
  });

  it('says the French above is not for the person', () => {
    expect(english).toContain('natural American English');
    expect(english).toContain('Do not answer in French');
  });

  it("uses the app's words", () => {
    for (const words of [
      'daily goal (never "budget")',
      'weekly challenge (never "lever")',
      'target weight',
      'average weight',
      'your burn',
      'Snack',
      'breakfast, lunch, dinner',
      '"cal"',
    ]) {
      expect(english).toContain(words);
    }
  });

  it('keeps what the app parses as it is', () => {
    expect(english).toContain('JSON keys, enum values, ids and tool names exactly as specified');
  });

  it('lists every unit a person can pick', () => {
    const codes: readonly string[] = UNIT_CODES;
    expect(Arr.filter(PICKABLE_UNITS, (unit) => !codes.includes(unit))).toEqual([]);
    expect(english).toContain(Arr.join(UNIT_CODES, ', '));
  });
});
