import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { batchAnswerSchema } from './batch';
import { estimationSchema } from './estimation';
import fixture from './model-schemas.fixture.json';
import { mealIdeasSchema, weekAnswerSchema } from './idea';
import { coercedDate, list, modelSchema, orElse, parse, safeParse, text, withDefault } from './schema';
import { tipAnswerSchema } from './tips';

/** The schema as `JSON.stringify` writes it, through the codec that calls it. */
const json = (value: unknown): string => Effect.runSync(Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(value));

/** An instant from its ISO string or epoch milliseconds. */
const at = (input: string | number): Date => DateTime.toDateUtc(DateTime.makeUnsafe(input));

describe('modelSchema', () => {
  it('writes each prompt byte for byte as the evals saw it', () => {
    expect(estimationSchema.pipe(modelSchema, json)).toBe(fixture.estimation);
    expect(mealIdeasSchema.pipe(modelSchema, json)).toBe(fixture.ideas);
    expect(weekAnswerSchema.pipe(modelSchema, json)).toBe(fixture.week);
    expect(batchAnswerSchema.pipe(modelSchema, json)).toBe(fixture.batch);
    expect(tipAnswerSchema.pipe(modelSchema, json)).toBe(fixture.tips);
  });

  it('tells the model the length a string must reach, not half of it', () => {
    expect(modelSchema(Schema.Struct({ title: text(3, 60) }))).toMatchObject({
      properties: { title: { minLength: 3, maxLength: 60 } },
    });
  });

  it('marks what the model may leave out', () => {
    const schema = modelSchema(Schema.Struct({ hidden: withDefault(Schema.Boolean, false) }));
    expect(schema).toEqual({
      type: 'object',
      properties: { hidden: { default: false, type: 'boolean' } },
    });
  });
});

describe('reading', () => {
  it('fills in a default only when the key is left out', () => {
    const schema = Schema.Struct({ grams: withDefault(Schema.NullOr(Schema.Finite), null) });
    expect(parse(schema, {})).toEqual({ grams: null });
    expect(safeParse(schema, { grams: 'lots' }).success).toBe(false);
  });

  it('refuses null where a field may only be left out', () => {
    const schema = Schema.Struct({ note: Schema.optionalKey(Schema.String) });
    expect(safeParse(schema, {}).success).toBe(true);
    expect(safeParse(schema, { note: null }).success).toBe(false);
  });

  it('reads what new Date can, and refuses the rest', () => {
    expect(parse(coercedDate, '2026-11-05T12:00:00.000Z')).toEqual(at('2026-11-05T12:00:00.000Z'));
    expect(parse(coercedDate, 0)).toEqual(at(0));
    expect(safeParse(coercedDate, 'not a date').success).toBe(false);
  });

  it('writes a date as an ISO string', () => {
    const date = at('2026-11-05T12:00:00.000Z');
    expect(Effect.runSync(Schema.encodeEffect(coercedDate)(date))).toBe('2026-11-05T12:00:00.000Z');
  });

  it('falls back on data it cannot use', () => {
    expect(parse(orElse(list(Schema.String), []), 'not a list')).toEqual([]);
  });

  it('holds a list between its lengths', () => {
    const schema = list(Schema.String, { min: 1, max: 2 });
    expect(safeParse(schema, []).success).toBe(false);
    expect(safeParse(schema, ['a', 'b', 'c']).success).toBe(false);
    expect(parse(schema, ['a'])).toEqual(['a']);
  });
});
