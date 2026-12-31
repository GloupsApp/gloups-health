import { describe, expect, it } from 'bun:test';
import { BatchAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { Estimation } from '@gloups/domain/Ai/Estimation';
import { text, withDefault } from '@gloups/domain/Ai/limits';
import { MealIdeas, WeekAnswer } from '@gloups/domain/Ai/MealIdea';
import { TipAnswer } from '@gloups/domain/Ai/TipAnswer';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { modelSchema } from '../src/model-schema.ts';
import fixture from './model-schemas.fixture.json';

const encode = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
/** The schema as a prompt spells it out. */
const written = (schema: Schema.Top): string => schema.pipe(modelSchema, encode, Result.getOrThrow);

describe('modelSchema', () => {
  it('writes each answer byte for byte as the evaluations saw it', () => {
    expect(written(Estimation)).toBe(fixture.estimation);
    expect(written(MealIdeas)).toBe(fixture.ideas);
    expect(written(WeekAnswer)).toBe(fixture.week);
    expect(written(BatchAnswer)).toBe(fixture.batch);
    expect(written(TipAnswer)).toBe(fixture.tips);
  });

  it('tells the model the length a string must reach, not half of it', () => {
    expect(modelSchema(Schema.Struct({ title: text(3, 60) }))).toMatchObject({
      properties: { title: { minLength: 3, maxLength: 60 } },
    });
  });

  it('marks what the model may leave out', () => {
    expect(modelSchema(Schema.Struct({ hidden: withDefault(Schema.Boolean, false) }))).toEqual({
      type: 'object',
      properties: { hidden: { default: false, type: 'boolean' } },
    });
  });
});
