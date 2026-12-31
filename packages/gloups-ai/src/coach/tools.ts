import type { ActionRefused, CoachActions, CoachMeal } from '@gloups/domain/Ai/CoachActions';
import type { CoachPlate } from '@gloups/domain/Ai/CoachVoice';
import { between, integerAtLeast, integerBetween, list, maxText, text } from '@gloups/domain/Ai/limits';
import type { Language } from '@gloups/domain/rules/language';
import { type Lever, LeverKind } from '@gloups/domain/rules/lever';
import type { DayPoint } from '@gloups/domain/rules/progress';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { defineTool, type ModelTool } from '../engine/tool-schema.ts';
import { leverRule } from './lever.ts';
import { plateQuantity } from './reply.ts';
import { weeklyWeights } from './weights.ts';

/** What one turn did, filled in as its tools run: the answer is sent with it. */
export interface Made {
  readonly meals: CoachMeal[];
  lever: Lever | null;
  plate: CoachPlate | null;
}
export const nothingMade = (): Made => ({ meals: [], lever: null, plate: null });

const LogMeal = Schema.Struct({
  description: Schema.String.annotate({ description: "Le repas tel qu'elle le décrit." }),
  daysAgo: Schema.optionalKey(
    integerBetween(0, 6).annotate({
      description: "0 pour aujourd'hui, 1 pour hier. À omettre si elle ne dit rien du jour.",
    }),
  ),
  time: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/u)).annotate({
      description:
        "L'heure chez elle, HH:mm, quand elle la donne ou qu'elle dit 'ce matin', 'à midi', 'hier soir'.",
    }),
  ),
});

const mealId = Schema.optionalKey(Schema.String).annotate({
  description: "L'identifiant du repas visé, pris dans la liste du jour. À omettre pour le dernier noté.",
});
const FixMeal = Schema.Struct({
  correction: Schema.String.annotate({ description: 'La correction, dans ses mots.' }),
  mealId,
});
const RemoveMeal = Schema.Struct({ mealId });

const ShowPlate = Schema.Struct({
  title: maxText(40).annotate({
    description: "Le repas, à la deuxième personne, dans la langue de la conversation: 'Ton dîner' ou 'Your dinner'.",
  }),
  items: list(
    Schema.Struct({
      name: maxText(60).annotate({
        description:
          "L'aliment, précis, dans la langue de la conversation: 'patate douce rôtie' ou 'roasted sweet potato'.",
      }),
      quantity: maxText(30).annotate({
        description:
          "La quantité lisible, dans la langue de la conversation: '250 g', '1 c. à c.', '2 œufs' en français; '250 g', '1 tsp', '2 eggs' en anglais.",
      }),
    }),
    { min: 1, max: 8 },
  ),
  totalKcal: integerAtLeast(0).annotate({ description: "Le total de l'assiette, en kcal." }),
  proteinG: integerAtLeast(0).annotate({ description: "Les protéines de l'assiette, en grammes." }),
});

const SetLever = Schema.Struct({
  title: text(3, 60).annotate({
    description:
      "L'habitude en quelques mots, à la deuxième personne implicite, dans la langue de la conversation: '90 g de protéines par jour' ou '90 g of protein a day'.",
  }),
  kind: LeverKind.annotate({
    description:
      "protein: grammes de protéines par jour; fiber: grammes de fibres par jour; budget: rester sous l'objectif du jour plus une marge en kcal; logged: noter la journée en entier.",
  }),
  target: between(0, 500).annotate({
    description:
      "Grammes pour protein et fiber, marge en kcal pour budget (0 pour l'objectif du jour tout court), 0 pour logged.",
  }),
});

const ReadDays = Schema.Struct({
  days: integerBetween(1, 90).annotate({ description: 'Nombre de jours à remonter.' }),
});
const ReadWeights = Schema.Struct({
  weeks: integerBetween(1, 52).annotate({ description: 'Nombre de semaines à remonter.' }),
});

/** Told when a gesture needs an analysis the free tier no longer has today. */
const NO_ANALYSIS_LEFT =
  "Plus d'analyse gratuite aujourd'hui, rien n'a été noté: dis-le-lui, le compteur repart demain et elle peut noter le repas à la main dans le journal.";
const NO_SUCH_MEAL = "Ce repas n'existe pas.";

/** What the model is told of a gesture that was not made. */
function refusalOf({ reason }: ActionRefused, noMeal: string): string {
  switch (reason) {
    case 'quota_exhausted':
      return NO_ANALYSIS_LEFT;
    case 'meal_not_found':
      return noMeal;
    case 'meal_changed':
      return "La personne a modifié ce repas entre-temps, il est resté comme elle l'a laissé.";
    case 'no_food':
      return 'Erreur: not_food';
    case 'failed':
      // Nothing is known of why.
      return 'Erreur: ';
  }
}

const dayLine = ({ budgetKcal, consumedKcal, date, logged, proteinG }: DayPoint): string =>
  `${date}: ${logged ? `${consumedKcal} kcal sur ${budgetKcal}, ${Math.round(proteinG)} g de protéines` : 'rien noté'}`;

/** What the coach can do and look up, for one turn. */
export function coachTools(input: {
  readonly actions: CoachActions['Service'];
  readonly language: Language;
  readonly made: Made;
}): readonly ModelTool[] {
  const { actions, language, made } = input;

  /** Makes a gesture, and says what came of it. `noMeal` is said when the meal it is about is not there. */
  const gesture = ({
    done,
    making,
    noMeal,
  }: {
    readonly making: Effect.Effect<CoachMeal, ActionRefused>;
    readonly done: (meal: CoachMeal) => string;
    readonly noMeal: string;
  }) =>
    making.pipe(
      Effect.map((meal) => {
        made.meals.push(meal);
        return done(meal);
      }),
      Effect.catch((refused) => Effect.succeed(refusalOf(refused, noMeal))),
    );

  return [
    defineTool({
      name: 'log_meal',
      description:
        "Ajoute un repas au journal de la personne. À utiliser dès qu'elle demande de noter quelque chose, un appel par repas.",
      input: LogMeal,
      run: (meal, callId) =>
        gesture({
          making: actions.logMeal(meal, callId),
          done: ({ title, totalKcal }) => `Ajouté: ${title}, ${totalKcal} kcal.`,
          noMeal: NO_SUCH_MEAL,
        }),
    }),
    defineTool({
      name: 'fix_meal',
      description:
        "Corrige un repas déjà noté d'après ce que la personne dit: une portion, un aliment en trop ou en moins.",
      input: FixMeal,
      run: (fix, callId) =>
        gesture({
          making: actions.fixMeal(fix, callId),
          done: ({ title, totalKcal }) => `Corrigé: ${title}, ${totalKcal} kcal maintenant.`,
          noMeal: fix.mealId === undefined ? 'Aucun repas à corriger.' : NO_SUCH_MEAL,
        }),
    }),
    defineTool({
      name: 'remove_meal',
      description: "Retire un repas du journal, quand elle dit qu'elle ne l'a pas mangé ou qu'il est en double.",
      input: RemoveMeal,
      run: (meal, callId) =>
        gesture({
          making: actions.removeMeal(meal, callId),
          done: ({ title }) => `Retiré: ${title}.`,
          noMeal: meal.mealId === undefined ? 'Aucun repas à retirer.' : NO_SUCH_MEAL,
        }),
    }),
    defineTool({
      name: 'show_plate',
      description:
        "Affiche une carte d'assiette sous ta réponse: les aliments, la quantité de chacun, le total. À utiliser dès que tu donnes des quantités pour un repas, une fois par réponse; elle pourra la noter d'un geste.",
      input: ShowPlate,
      run: (plate) =>
        Effect.sync(() => {
          const words = [plate.title, ...Arr.flatMap(plate.items, ({ name, quantity }) => [name, quantity])];
          // The schema does not tell the model so.
          if (Arr.contains(words, '')) return 'Carte refusée: vérifie les aliments et les quantités.';
          made.plate = {
            ...plate,
            items: Arr.map(plate.items, ({ name, quantity }) => ({
              name,
              quantity: plateQuantity({ quantity, language }),
            })),
          };
          return 'Carte affichée. Écris quand même une ou deux phrases sur ce repas, sans répéter les quantités ni dire où se trouve la carte.';
        }),
    }),
    defineTool({
      name: 'set_lever',
      description:
        "Fixe le défi de la semaine: une seule habitude, mesurable chaque jour, qu'elle a acceptée. Remplace celui de cette semaine s'il y en a un.",
      input: SetLever,
      run: (chosen, callId) =>
        actions.setLever(chosen, callId).pipe(
          Effect.map((lever) => {
            made.lever = lever;
            return `Défi de la semaine fixé: ${leverRule(lever)}.`;
          }),
        ),
    }),
    defineTool({
      name: 'read_days',
      description:
        "Lit les journées d'une période donnée quand la question porte au-delà des quatre semaines déjà résumées.",
      input: ReadDays,
      run: ({ days }) => actions.readDays(days).pipe(Effect.map((read) => Arr.join(Arr.map(read, dayLine), '\n'))),
    }),
    defineTool({
      name: 'read_weights',
      description:
        'Lit son poids semaine par semaine quand la question demande plus de détail que les moyennes par mois déjà fournies.',
      input: ReadWeights,
      run: ({ weeks }) =>
        actions.readWeights(weeks).pipe(
          Effect.map((read) =>
            read.length === 0 ? 'Aucune pesée sur cette période.' : Arr.join(weeklyWeights(read), '\n'),
          ),
        ),
    }),
  ];
}
