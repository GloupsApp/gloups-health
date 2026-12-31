import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { Account } from '../src/Account/Account.aggregate.ts';
import { Me, MeLive } from '../src/Account/Me.view.ts';
import type { Estimated, Estimation, EstimationItem } from '../src/Ai/Estimation.ts';
import type { AiFailure } from '../src/Ai/Failure.ts';
import { type CorrectionRequest, MealReader, type PhotoRequest, type TextRequest } from '../src/Ai/MealReader.ts';
import type { Written } from '../src/Ai/Written.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { Habits, HabitsLive } from '../src/Journal/Habits.view.ts';
import { ReadingPlate } from '../src/Reading/ReadingPlate.policy.ts';
import { ReturningAllowance, ReturningAllowanceLive } from '../src/Reading/ReturningAllowance.policy.ts';

/** The days whose plates are read, and what the reader knows of a person. */
export class Plates extends Domain.Model('Plates', {
  aggregates: [Day, Account, Body],
  decisions: [AskingEstimate, MovingMeal],
  views: [Me, DaySheet, Habits],
  policies: [ReadingPlate, ReturningAllowance],
}) {}

/** All it needs but `ReadingPlate`, whose deadline a test chooses. */
export const besides = Layer.mergeAll(MeLive, DaySheetLive, HabitsLive, ReturningAllowanceLive);

/** A hundred grams of a food, as the model writes it. */
export const item = ({ kcal, name }: { readonly name: string; readonly kcal: number }): EstimationItem => ({
  name,
  quantity: 100,
  unit: 'g',
  grams: 100,
  ciqualCode: 9100,
  hidden: false,
  kcal,
  proteinG: 10,
  carbG: 20,
  fatG: 5,
  fiberG: 2,
  alcoholG: 0,
  alternatives: [],
  confidence: 0.8,
});
export const riceItem = item({ name: 'Rice', kcal: 180 });
export const chickenItem = item({ name: 'Chicken', kcal: 130 });

export const estimation = (said: Partial<Estimation> = {}): Estimation => ({
  title: 'Rice and chicken',
  mealType: 'lunch',
  items: [riceItem, chickenItem],
  uncertainty: 0.2,
  notFood: false,
  scale: '',
  ...said,
});
export const estimated = (said?: Partial<Estimation>): Estimated => ({ estimation: estimation(said), model: 'the-model' });

type OfPhoto = Written<EstimationItem, Estimation>;
export const part = (food: EstimationItem): OfPhoto => ({ _tag: 'Part', part: food });
export const restarted: OfPhoto = { _tag: 'Restarted' };
export const done = (said?: Partial<Estimation>): OfPhoto => ({
  _tag: 'Done',
  value: estimation({ scale: 'a 26 cm plate', ...said }),
  model: 'the-model',
});

/** A model that says what it is told to, and what it was asked. What a test does not script must not be asked. */
export function scripted(script: Partial<MealReader['Service']>) {
  const texts: TextRequest[] = [];
  const photos: PhotoRequest[] = [];
  const corrections: CorrectionRequest[] = [];
  const unexpected = (what: string) => Effect.die(new Error(`nobody scripted ${what}`));
  const { correction, foods, photo, remembered, text } = script;
  const layer = Layer.succeed(MealReader, {
    remembered: (request) => remembered?.(request) ?? Effect.succeedNone,
    text: (request) => {
      texts.push(request);
      return text?.(request) ?? unexpected('a sentence');
    },
    photo: (request): Stream.Stream<OfPhoto, AiFailure> => {
      photos.push(request);
      return photo?.(request) ?? Stream.fromEffect(unexpected('a photo'));
    },
    foods: (request) => {
      texts.push(request);
      return foods?.(request) ?? unexpected('foods');
    },
    correction: (request) => {
      corrections.push(request);
      return correction?.(request) ?? unexpected('a correction');
    },
  });
  return { layer, texts, photos, corrections };
}

export const says = (...written: readonly OfPhoto[]) => () => Stream.fromIterable(Arr.copy(written));
