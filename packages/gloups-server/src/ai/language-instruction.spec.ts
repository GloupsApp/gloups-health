import { describe, expect, it } from 'bun:test';
import { PICKABLE_UNITS } from '@gloups/contracts';
import { Array as Arr, String as Str } from 'effect';
import { languageInstruction, UNIT_CODES } from './language-instruction';
import { ESTIMATION_SYSTEM_PROMPT } from '../logging/infrastructure/analysis/prompt';

describe('languageInstruction', () => {
  it('adds nothing in French, the language of the prompts', () => {
    expect(languageInstruction('fr')).toBe('');
  });

  const english = languageInstruction('en');

  it('starts on a block of its own, so it can follow any prompt', () => {
    expect(Str.startsWith(english, '\n\n# Output language\n')).toBe(true);
  });

  it('asks for American English and says the French above is not for the person', () => {
    expect(english).toContain('natural American English');
    expect(english).toContain('Do not answer in French');
  });

  it("uses the app's words", () => {
    expect(english).toContain('daily goal (never "budget")');
    expect(english).toContain('weekly challenge (never "lever")');
    expect(english).toContain('target weight');
    expect(english).toContain('average weight');
    expect(english).toContain('your burn');
    expect(english).toContain('Snack');
    expect(english).toContain('breakfast, lunch, dinner');
    expect(english).toContain('"cal"');
  });

  it('keeps what the app parses as it is', () => {
    expect(english).toContain('JSON keys, enum values, ids and tool names exactly as specified');
  });

  it('looks foods up in English, as the table now reads them', () => {
    expect(english).toContain('food names for the food table lookup included');
    expect(english).not.toContain('French names');
  });

  it('lists every unit the prompts allow and the app counts', () => {
    const codes: readonly string[] = UNIT_CODES;
    for (const unit of PICKABLE_UNITS) expect(codes).toContain(unit);
    for (const unit of ['poignée', 'boule', 'cuillère']) expect(codes).toContain(unit);
    const allowed = /Les unités sont françaises et concrètes: ([^\n]+)$/m.exec(ESTIMATION_SYSTEM_PROMPT)?.[1];
    for (const unit of allowed === undefined ? ['missing'] : Str.split(allowed, ', ')) expect(codes).toContain(unit);
    expect(english).toContain(Arr.join(UNIT_CODES, ', '));
  });
});
