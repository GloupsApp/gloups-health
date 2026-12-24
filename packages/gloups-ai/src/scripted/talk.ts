import type { CoachActions, CoachMeal } from '@gloups/domain/Ai/CoachActions';
import type { CoachPlate, CoachRequest, CoachTool } from '@gloups/domain/Ai/CoachVoice';
import type { Language } from '@gloups/domain/rules/language';
import type { Lever } from '@gloups/domain/rules/lever';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { replyOf } from '../coach/reply.ts';

/** What one answer of the coach comes to. */
export interface Turn {
  readonly text: string;
  readonly meals: readonly CoachMeal[];
  readonly lever: Lever | null;
  readonly plate: CoachPlate | null;
}

const PLATE: Record<Language, CoachPlate> = {
  en: {
    title: 'Your dinner',
    items: [
      { name: 'Roast chicken', quantity: '150 g' },
      { name: 'White rice', quantity: '180 g' },
      { name: 'Green beans', quantity: '200 g' },
    ],
    totalKcal: 560,
    proteinG: 50,
  },
  fr: {
    title: 'Ton dîner',
    items: [
      { name: 'Poulet rôti', quantity: '150 g' },
      { name: 'Riz blanc', quantity: '180 g' },
      { name: 'Haricots verts', quantity: '200 g' },
    ],
    totalKcal: 560,
    proteinG: 50,
  },
};
const LEVER: Record<Language, string> = { en: '25 g of fibre a day', fr: '25 g de fibres par jour' };
const LEVER_SET: Record<Language, string> = {
  en: "That's your habit for the week: 25 g of fibre a day. Start with pulses twice this week.",
  fr: "C'est ton défi de la semaine: 25 g de fibres par jour. Commence par des légumineuses deux fois cette semaine.",
};
const WEIGHTS: Record<Language, (count: number) => string> = {
  en: (count) => `I count ${count} weigh-ins over the last twelve weeks. Look at the trend, not at one morning.`,
  fr: (count) => `Je compte ${count} pesées sur douze semaines. Regarde la tendance, pas un matin tout seul.`,
};
const DAYS: Record<Language, (count: number) => string> = {
  en: (count) =>
    `You logged ${count} of the last seven days. Keep that up, and add some protein to breakfast: it carries you to lunch.`,
  fr: (count) =>
    `Tu as noté ${count} jours sur les sept derniers. Continue comme ça, et ajoute des protéines au petit-déjeuner: elles te portent jusqu'au déjeuner.`,
};

/** A turn makes one gesture, so one name does. */
const CALL = 'scripted';

interface Scene {
  readonly tool: CoachTool;
  /** The words of a question that call for it. */
  readonly asked: RegExp;
  readonly play: (actions: CoachActions['Service'], request: CoachRequest) => Effect.Effect<Turn>;
}

const said = (text: string): Turn => ({ text, meals: [], lever: null, plate: null });

/** The meal a gesture touched, told as the coach tells it when it has no words of its own. */
const touching =
  (gesture: (actions: CoachActions['Service'], question: string) => ReturnType<CoachActions['Service']['logMeal']>) =>
  (actions: CoachActions['Service'], { language, question }: CoachRequest): Effect.Effect<Turn> =>
    gesture(actions, question).pipe(
      Effect.map((meal) => [meal]),
      Effect.orElseSucceed((): readonly CoachMeal[] => []),
      Effect.map((meals) => ({ ...said(replyOf({ words: '', meals, showedPlate: false, language })), meals })),
    );

/** What the coach does when no other scene is called for. */
const lookingBack: Scene = {
  tool: 'read_days',
  asked: /./u,
  play: (actions, { language }) =>
    Effect.map(actions.readDays(7), (days) => said(DAYS[language](Arr.countBy(days, ({ logged }) => logged)))),
};

/** One for each thing the coach can do. The first whose words are in the question is played. */
const SCENES: readonly Scene[] = [
  {
    tool: 'remove_meal',
    asked: /remove|delete|supprime|retire/iu,
    play: touching((actions) => actions.removeMeal({}, CALL)),
  },
  {
    tool: 'fix_meal',
    asked: /actually|correct|en fait|corrige/iu,
    play: touching((actions, correction) => actions.fixMeal({ correction }, CALL)),
  },
  {
    tool: 'log_meal',
    asked: /\b(?:ate|had|log|mangé|note)/iu,
    play: touching((actions, description) => actions.logMeal({ description }, CALL)),
  },
  {
    tool: 'show_plate',
    asked: /plate|dinner|assiette|dîner/iu,
    play: (_actions, { language }) =>
      Effect.succeed({
        ...said(replyOf({ words: '', meals: [], showedPlate: true, language })),
        plate: PLATE[language],
      }),
  },
  {
    tool: 'set_lever',
    asked: /habit|challenge|défi/iu,
    play: (actions, { language }) =>
      Effect.map(actions.setLever({ title: LEVER[language], kind: 'fiber', target: 25 }, CALL), (lever) => ({
        ...said(LEVER_SET[language]),
        lever,
      })),
  },
  {
    tool: 'read_weights',
    asked: /weigh|poids|pesée/iu,
    play: (actions, { language }) =>
      Effect.map(actions.readWeights(12), (weighIns) => said(WEIGHTS[language](weighIns.length))),
  },
];

export const sceneFor = (question: string): Scene =>
  Arr.findFirst(SCENES, ({ asked }) => asked.test(question)).pipe(Option.getOrElse(() => lookingBack));
