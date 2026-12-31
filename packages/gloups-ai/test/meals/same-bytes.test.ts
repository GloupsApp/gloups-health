import { describe, expect, it } from 'bun:test';
import { Estimation } from '@gloups/domain/Ai/Estimation';
import type { MealReader } from '@gloups/domain/Ai/MealReader';
import type { Language } from '@gloups/domain/rules/language';
import { toEstimation } from '@gloups/domain/rules/meal';
import { Array as Arr, Effect, Schema, Stream } from 'effect';

import { sam, scoped } from '../engine/engine.ts';
import { cases } from '../golden/cases.ts';
import { type GoldenCase, goldenRequests, languagesOf } from '../golden/golden.ts';
import { replyTo } from '../provider-stub.ts';
import { reader } from './reader.ts';

type MealCase = Extract<GoldenCase, { readonly call: 'correction' | 'foods' | 'photo' | 'text' }>;

const isMealCase = (golden: GoldenCase): golden is MealCase =>
  Arr.contains(['correction', 'foods', 'photo', 'text'], golden.call);

const bytes = Schema.decodeEffect(Schema.Uint8ArrayFromBase64);

/** The meal this was said of, as the day holds it: its lines say no more of where they came from. */
const mealOf = ({ items, mealType, title }: Estimation) => ({
  title,
  mealType,
  items: Arr.map(items, ({ alternatives, ciqualCode: _code, confidence, hidden, name, ...portion }, at) => ({
    id: `m-1.${at}`,
    name,
    hidden,
    confidence,
    alternatives,
    portion,
    unscaled: null,
  })),
});

/** The case, put to the reader as the domain puts it. */
const put = Effect.fnUntraced(function* (
  meals: MealReader['Service'],
  { golden, language }: { readonly golden: MealCase; readonly language: Language },
) {
  const caller = { ...sam, language };
  switch (golden.call) {
    case 'text':
      return yield* meals.text({ ...caller, ...golden.input });
    case 'foods':
      return yield* meals.foods({ ...caller, ...golden.input });
    case 'photo': {
      const image = yield* bytes(golden.input.image);
      return yield* Stream.runDrain(meals.photo({ ...caller, ...golden.input, image }));
    }
    case 'correction': {
      const { image, previous, ...asked } = golden.input;
      const told = yield* Schema.decodeUnknownEffect(Estimation)(previous);
      const photo = image === undefined ? {} : { image: yield* bytes(image) };
      return yield* meals.correction({ ...caller, ...asked, ...photo, previous: toEstimation(mealOf(told)) });
    }
  }
});

describe('the requests of today about meals, byte for byte', () => {
  const golden = Arr.filter(cases, isMealCase);

  it('covers a sentence, an added food, a photo and a correction', () => {
    expect(golden).toHaveLength(10);
  });

  for (const one of golden) {
    for (const language of languagesOf(one)) {
      const id = `${one.name}.${language}` as const;
      it(id, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const { bodies, meals } = yield* reader(Arr.map(one.answers, replyTo));
          yield* put(meals, { golden: one, language });
          expect(bodies).toEqual([...expected]);
        }).pipe(scoped));
    }
  }
});
