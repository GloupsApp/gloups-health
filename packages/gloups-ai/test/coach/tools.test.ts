import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, String as Str } from 'effect';

import { scoped } from '../engine/engine.ts';
import { calls, says } from '../provider-stub.ts';
import { answered, type JournalResult, toldAfterTools } from './coach.ts';

/** What the model is told of one call, and what the journal was asked. */
const told = Effect.fnUntraced(function* (name: string, input: object, result?: JournalResult) {
  const { asked, bodies, events } = yield* answered({
    replies: [calls({ id: 'toolu_1', name, input }), says('Fini.')],
    results: result === undefined ? [] : [result],
  });
  const [text = '', ...others] = yield* toldAfterTools(bodies);
  expect(others).toEqual([]);
  return { asked, end: events.at(-1), text };
}, Effect.orDie);

const apple = { id: 'meal-3', title: 'Pomme', totalKcal: 78 };
const day = { date: '2026-11-17', consumedKcal: 1906, budgetKcal: 1804, proteinG: 73.6, logged: true };
const plate = { title: 'Ton dîner', items: [{ name: 'cabillaud', quantity: '150 g' }], totalKcal: 420, proteinG: 38 };

describe('a tool', () => {
  it.each([
    ['log_meal', 'logMeal', { description: 'une pomme', daysAgo: 1, time: '08:15' }, { meal: apple }, 'Ajouté: Pomme, 78 kcal.'],
    ['fix_meal', 'fixMeal', { correction: 'une petite', mealId: 'meal-3' }, { meal: apple }, 'Corrigé: Pomme, 78 kcal maintenant.'],
    ['remove_meal', 'removeMeal', { mealId: 'meal-3' }, { meal: apple }, 'Retiré: Pomme.'],
    ['set_lever', 'setLever', { title: 'Tout noter', kind: 'logged', target: 0 }, undefined, 'Défi de la semaine fixé: Tout noter (noter sa journée en entier).'],
  ] as const)('%s makes its gesture under the name of the call, and says so', (name, action, input, result, text) =>
    Effect.gen(function* () {
      const made = yield* told(name, input, result);
      expect(made.text).toBe(text);
      expect(made.asked).toEqual([{ action, input, callId: 'toolu_1' }]);
    }).pipe(scoped));

  it.each([
    [
      'read_days',
      'readDays',
      { days: 2 },
      2,
      { days: [day, { ...day, date: '2026-11-18', logged: false }] },
      '2026-11-17: 1906 kcal sur 1804, 74 g de protéines\n2026-11-18: rien noté',
    ],
    [
      'read_weights',
      'readWeights',
      { weeks: 3 },
      3,
      {
        weighIns: [
          { measuredAt: Date.UTC(2026, 10, 9, 7), kg: 71.8 },
          { measuredAt: Date.UTC(2026, 10, 15, 22), kg: 71.5 },
          { measuredAt: Date.UTC(2026, 10, 16, 7), kg: 71.4 },
        ],
      },
      'semaine du 2026-11-09: 71.7 kg\nsemaine du 2026-11-16: 71.4 kg',
    ],
    ['read_weights', 'readWeights', { weeks: 1 }, 1, { weighIns: [] }, 'Aucune pesée sur cette période.'],
  ] as const)('%s reads the journal line by line', (name, action, input, asked, result, text) =>
    Effect.gen(function* () {
      const read = yield* told(name, input, result);
      expect(read.text).toBe(text);
      expect(read.asked).toEqual([{ action, input: asked }]);
    }).pipe(scoped));

  it('show_plate takes a plate with everything on it named', () =>
    Effect.gen(function* () {
      const shown = yield* told('show_plate', plate);
      expect(shown.text).toStartWith('Carte affichée.');
      expect(shown.end).toMatchObject({ plate });

      const nameless = [
        { ...plate, title: '' },
        { ...plate, items: [{ name: '', quantity: '150 g' }] },
        { ...plate, items: [{ name: 'cabillaud', quantity: '' }] },
      ];
      const refused = yield* Effect.forEach(nameless, (input) => told('show_plate', input), { concurrency: 1 });
      for (const { end, text } of refused) {
        expect(text).toBe('Carte refusée: vérifie les aliments et les quantités.');
        expect(end).toMatchObject({ plate: null });
      }
    }).pipe(scoped));

  const long = (length: number) => Str.repeat(length)('x');
  it.each([
    ['log_meal', { description: 'une pomme', daysAgo: 7 }],
    ['log_meal', { description: 'une pomme', time: '25:00' }],
    ['show_plate', { ...plate, title: long(41) }],
    ['show_plate', { ...plate, items: [] }],
    ['show_plate', { ...plate, items: Arr.makeBy(9, () => ({ name: 'riz', quantity: '1' })) }],
    ['show_plate', { ...plate, items: [{ name: long(61), quantity: '1' }] }],
    ['show_plate', { ...plate, items: [{ name: 'riz', quantity: long(31) }] }],
    ['set_lever', { title: 'Tout noter', kind: 'water', target: 0 }],
    ['set_lever', { title: 'Tout noter', kind: 'logged', target: 501 }],
    ['read_days', { days: 91 }],
    ['read_weights', { weeks: 53 }],
  ] as const)('%s does nothing with what it cannot take: %p', (name, input) =>
    Effect.gen(function* () {
      const { asked, end, text } = yield* told(name, input);
      expect(text).toStartWith('Erreur: ');
      expect(asked).toEqual([]);
      expect(end).toMatchObject({ meals: [], lever: null, plate: null });
    }).pipe(scoped));
});

describe('a gesture that is refused', () => {
  const noAnalysis =
    "Plus d'analyse gratuite aujourd'hui, rien n'a été noté: dis-le-lui, le compteur repart demain et elle peut noter le repas à la main dans le journal.";
  const gestures = [
    ['log_meal', { description: 'une pomme' }, "Ce repas n'existe pas."],
    ['fix_meal', { correction: 'sans sucre', mealId: 'meal-9' }, "Ce repas n'existe pas."],
    ['fix_meal', { correction: 'sans sucre' }, 'Aucun repas à corriger.'],
    ['remove_meal', { mealId: 'meal-9' }, "Ce repas n'existe pas."],
    ['remove_meal', {}, 'Aucun repas à retirer.'],
  ] as const;

  it.each(gestures)('%s says why for %p, and touches no meal', (name, input, missing) =>
    Effect.gen(function* () {
      const reasons = [
        ['quota_exhausted', noAnalysis],
        ['meal_not_found', missing],
        ['meal_changed', "La personne a modifié ce repas entre-temps, il est resté comme elle l'a laissé."],
        ['no_food', 'Erreur: not_food'],
        ['failed', 'Erreur: '],
      ] as const;
      const said = yield* Effect.forEach(reasons, ([refused]) => told(name, input, { refused }), { concurrency: 1 });
      expect(Arr.map(said, ({ text }) => text)).toEqual(Arr.map(reasons, ([, text]) => text));
      for (const { end } of said) expect(end).toMatchObject({ meals: [], text: 'Fini.' });
    }).pipe(scoped));
});
