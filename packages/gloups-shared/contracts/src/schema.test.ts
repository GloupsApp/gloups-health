import * as Schema from 'effect/Schema';
import { batchAnswerSchema } from './batch';
import { estimationSchema } from './estimation';
import fixture from './model-schemas.fixture.json';
import { mealIdeasSchema, weekAnswerSchema } from './idea';
import { coercedDate, list, modelSchema, orElse, parse, safeParse, text, withDefault } from './schema';
import { tipAnswerSchema } from './tips';

describe('modelSchema', () => {
  it('writes each prompt byte for byte as the evals saw it', () => {
    expect(JSON.stringify(modelSchema(estimationSchema))).toBe(fixture.estimation);
    expect(JSON.stringify(modelSchema(mealIdeasSchema))).toBe(fixture.ideas);
    expect(JSON.stringify(modelSchema(weekAnswerSchema))).toBe(fixture.week);
    expect(JSON.stringify(modelSchema(batchAnswerSchema))).toBe(fixture.batch);
    expect(JSON.stringify(modelSchema(tipAnswerSchema))).toBe(fixture.tips);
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
    expect(parse(coercedDate, '2026-11-05T12:00:00.000Z')).toEqual(new Date('2026-11-05T12:00:00.000Z'));
    expect(parse(coercedDate, 0)).toEqual(new Date(0));
    expect(safeParse(coercedDate, 'not a date').success).toBe(false);
  });

  it('writes a date as an ISO string', () => {
    const at = new Date('2026-11-05T12:00:00.000Z');
    expect(Schema.encodeSync(coercedDate)(at)).toBe('2026-11-05T12:00:00.000Z');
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
