import { AiFailure } from '@gloups/domain/Ai/Failure';
import { CoachActions } from '@gloups/domain/Ai/CoachActions';
import { type CoachEvent, type CoachRequest, CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import type { Estimated, Estimation, EstimationItem } from '@gloups/domain/Ai/Estimation';
import { MacroWriter } from '@gloups/domain/Ai/MacroWriter';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import type { Tip } from '@gloups/domain/Ai/TipAnswer';
import { type TipBrief, TipWriter } from '@gloups/domain/Ai/TipWriter';
import type { Written } from '@gloups/domain/Ai/Written';
import { foodOf } from '@gloups/domain/Reading/food-of';
import type { Language } from '@gloups/domain/rules/language';
import { type Serving, served } from '@gloups/domain/rules/meal';
import { mealTypeAt } from '@gloups/domain/rules/slot';
import * as Arr from 'effect/Array';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import type { AiLayer } from './live.ts';
import { mealsFor, sessionFor } from './scripted/menu.ts';
import { plateIn } from './scripted/plate.ts';
import { sceneFor } from './scripted/talk.ts';

/** How the script answers, for a screen to be seen in every state. */
const SCRIPTS = [
  'normal',
  /** Eight times as long, to have time to leave, cancel or lose the network. */
  'slow',
  /** Begins, then breaks as when the provider is down. */
  'failing',
  /** Finds no food in any sentence or photo. */
  'no-food',
] as const;
type Script = (typeof SCRIPTS)[number];

/** The model an answer says it comes from. */
const MODEL = 'scripted';
const SLOWER = 8;
/** Milliseconds before the first word, between two items, and between two groups of words. */
const THINKING = 1_500;
const ITEM = 700;
const WORDS = 200;
/** What `MacroWriter` promises, however slow the script. */
const MACROS_DEADLINE = '8 seconds';
const IDEAS = 3;

const TIPS: Record<Language, Record<'resize' | 'swap', string>> = {
  en: { resize: 'Half of this would do, and still taste of it.', swap: 'The lighter one would do just as well here.' },
  fr: { resize: "La moitié suffirait, sans perdre le goût.", swap: "L'autre, plus légère, irait tout aussi bien." },
};

/** Half of the first line, then the first swap there is to make. */
function tipsOn({ language, lines }: TipBrief): readonly Tip[] {
  const words = TIPS[language];
  return [
    ...Arr.map(Arr.take(lines, 1), ({ portion }) => ({
      text: words.resize,
      kind: 'resize' as const,
      line: 1,
      quantity: portion.quantity / 2,
      name: '',
    })),
    ...Arr.take(
      Arr.flatMap(lines, ({ alternatives: [other] }, index) =>
        other === undefined
          ? []
          : [{ text: words.swap, kind: 'swap' as const, line: index + 1, quantity: 0, name: other.name }],
      ),
      1,
    ),
  ];
}

/** Groups of three words, which put together are the text. */
const groupsOf = (text: string): readonly string[] => Str.match(/(?:\S+\s*){1,3}/gu)(text).pipe(Option.getOrElse(() => []));

/** A food to add to a meal: its confidence and what else it could be are left behind. */
const servingOf = (item: EstimationItem): Serving => {
  const { hidden, name, portion } = foodOf(item);
  return { hidden, name, portion };
};

/** Half of every food, whatever the correction said. */
const halved = (meal: Estimation): Estimation => ({
  ...meal,
  items: Arr.map(meal.items, (item) => ({ ...item, ...served(item, 0.5), grams: item.grams / 2 })),
});

const scripted = (script: Script) => {
  const pace = script === 'slow' ? SLOWER : 1;
  const wait = (millis: number) => Effect.sleep(millis * pace);
  const broken = AiFailure.make({ code: 'ai_overloaded' });
  const notFood = script === 'no-food';

  /** An answer given in one piece. */
  const whole = <A>(answer: A): Effect.Effect<A, AiFailure> =>
    wait(THINKING).pipe(Effect.andThen(script === 'failing' ? Effect.fail(broken) : Effect.succeed(answer)));

  /** An answer given bit by bit: a failing one stops after the first. */
  const told = <A>(bits: readonly A[], { end, every }: { readonly end: A; readonly every: number }) =>
    Stream.fromEffectDrain(wait(THINKING)).pipe(
      Stream.concat(
        Stream.fromIterable(script === 'failing' ? Arr.take(bits, 1) : bits).pipe(
          Stream.mapEffect((bit) => Effect.as(wait(every), bit)),
        ),
      ),
      Stream.concat(script === 'failing' ? Stream.fail(broken) : Stream.succeed(end)),
    );

  const written = <Part, Whole>(parts: readonly Part[], value: Whole): Stream.Stream<Written<Part, Whole>, AiFailure> =>
    told<Written<Part, Whole>>(
      Arr.map(parts, (part) => ({ _tag: 'Part', part })),
      { end: { _tag: 'Done', value, model: MODEL }, every: ITEM },
    );

  const estimated = (estimation: Estimation): Estimated => ({ estimation: { ...estimation, notFood }, model: MODEL });

  const answered = (request: CoachRequest): Stream.Stream<CoachEvent, AiFailure, CoachActions> => {
    const { play, tool } = sceneFor(request.question);
    const answer = CoachActions.pipe(
      Effect.flatMap((actions) => play(actions, request)),
      Effect.map((turn) =>
        told<CoachEvent>(
          Arr.map(groupsOf(turn.text), (text) => ({ _tag: 'Wrote', text })),
          { end: { _tag: 'Answered', ...turn }, every: WORDS },
        ),
      ),
    );
    return Stream.succeed<CoachEvent>({ _tag: 'Working', tool }).pipe(Stream.concat(Stream.unwrap(answer)));
  };

  return Layer.mergeAll(
    Layer.succeed(MealReader, {
      // Nothing it invents is kept, so nothing is remembered.
      remembered: () => Effect.succeedNone,
      text: ({ eatenAt, language, record }) =>
        whole(estimated(plateIn({ language, mealType: mealTypeAt(eatenAt, record.timeZone), photo: false }))),
      photo: ({ eatenAt, language, record }) => {
        const plate = plateIn({ language, mealType: mealTypeAt(eatenAt, record.timeZone), photo: true });
        return written(notFood ? [] : plate.items, estimated(plate).estimation);
      },
      foods: ({ eatenAt, language, record }) => {
        const { items } = plateIn({ language, mealType: mealTypeAt(eatenAt, record.timeZone), photo: false });
        return whole(notFood ? Option.none() : Option.some(Arr.map(Arr.take(items, 1), servingOf)));
      },
      correction: ({ previous }) => whole(estimated(halved(previous))),
    }),
    Layer.succeed(PlanWriter, {
      ideas: ({ target, ...brief }) => {
        const ideas = mealsFor({ ...brief, targets: Arr.makeBy(IDEAS, () => target) });
        return written(ideas, ideas);
      },
      week: ({ slots, ...brief }) => {
        const meals = Arr.map(mealsFor({ ...brief, targets: Arr.map(slots, ({ target }) => target) }), (meal, slot) => ({
          ...meal,
          slot,
        }));
        return written(meals, meals);
      },
      batch: (brief) => {
        const session = sessionFor(brief);
        return written(session.recipes, session);
      },
    }),
    Layer.succeed(CoachVoice, { answer: answered }),
    Layer.succeed(TipWriter, {
      write: (brief) => whole(tipsOn(brief)).pipe(Effect.orElseSucceed(() => [])),
    }),
    Layer.succeed(MacroWriter, {
      complete: (product, missing) => {
        const filled = (macro: (typeof missing)[number], known: number, made: number) =>
          Arr.contains(missing, macro) ? made : known;
        return whole({
          proteinG: filled('protéines', product.proteinPer100, 8),
          carbG: filled('glucides', product.carbPer100, 12),
          fatG: filled('lipides', product.fatPer100, 3),
          fiberG: filled('fibres', product.fiberPer100, 4),
        }).pipe(Effect.option, Effect.timeoutOption(MACROS_DEADLINE), Effect.map(Option.flatten));
      },
    }),
  );
};

/**
 * Every port answered with invented data, at the pace of a model and with no
 * key: for the app and the web in development, and for previews. It writes no
 * row in the ledger and nothing in the cache. `GLOUPS_AI_SCRIPT` says how it
 * answers, read as the Layer is built.
 */
export const AiScripted = Layer.unwrap(
  Config.Literals(SCRIPTS, 'GLOUPS_AI_SCRIPT').pipe(
    Config.withDefault('normal' as const),
    Effect.map(scripted),
  ),
) satisfies AiLayer;
