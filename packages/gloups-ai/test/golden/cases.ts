/**
 * What was asked of the model when the golden requests were captured. Everyone
 * and everything here is invented.
 *
 * `scripts/capture-golden.ts` puts each case through the adapters of commit
 * `56d77f2`, in each of its languages, and keeps the request bodies in
 * `requests/<name>.<language>.json`. A feature that moves to this package reads
 * the same case and must send the same bytes.
 *
 * Times are whole milliseconds. Lists that came from the journal are in the
 * order the journal gave them: newest first, but for weigh-ins.
 */
import { Array as Arr, DateTime, Result, Schema, String as Str } from 'effect';

import type { GoldenCase, GoldenKitchen, GoldenRecord } from './golden.ts';

/** When everything is asked: a Wednesday, 19:40 in Paris. */
export const NOW = Date.UTC(2026, 10, 18, 18, 40);
/** Seeds `Random`, from which a novel plan draws its lead before anything else. */
export const SEED = 'gloups-golden';

const DAY_MS = 86_400_000;
const LUNCH = Date.UTC(2026, 10, 18, 11, 10);
const PARIS = 'Europe/Paris';
/** The start of a JPEG file: enough bytes for a photo nobody opens. */
const PHOTO = '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';

const encode = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const json = (value: unknown): string => Result.getOrThrow(encode(value));

const lookUp = (id: string) =>
  ({
    // One name for each table, and one that neither knows.
    tool: { id, name: 'ciqual', input: { names: ['riz blanc cuit', 'cooked salmon', 'zzyzx'] } },
  }) as const;

const nothing: GoldenRecord = { timeZone: PARIS, corrections: [], meals: [], fixes: [] };

const porridge = {
  title: 'Porridge aux myrtilles',
  items: [
    { name: "Flocons d'avoine", quantity: 50, unit: 'g', kcal: 184, proteinG: 6.6, carbG: 29.4, fatG: 3.5, fiberG: 5 },
    { name: 'Lait demi-écrémé', quantity: 200, unit: 'ml', kcal: 92, proteinG: 6.4, carbG: 9.6, fatG: 3.2, fiberG: 0 },
    { name: 'Myrtilles', quantity: 1, unit: 'poignée', kcal: 23, proteinG: 0.3, carbG: 4.3, fatG: 0.1, fiberG: 1 },
  ],
};
const salmon = {
  title: 'Saumon, riz basmati',
  items: [
    { name: 'Pavé de saumon', quantity: 130, unit: 'g', kcal: 263, proteinG: 26.7, carbG: 0, fatG: 17.4, fiberG: 0 },
    { name: 'Riz basmati cuit', quantity: 180, unit: 'g', kcal: 263, proteinG: 5.4, carbG: 57.2, fatG: 0.7, fiberG: 1.1 },
  ],
};
const known: GoldenRecord = {
  // Not the zone the adapters fall back on.
  timeZone: 'America/Montreal',
  corrections: ['moins de riz, une demi-portion', "pas d'huile sur les légumes"],
  meals: [porridge, salmon, porridge, { ...salmon, title: 'Riz basmati, saumon' }, porridge],
  fixes: [
    { name: 'Riz basmati cuit', unit: 'g', saidQuantity: 200, realQuantity: 140 },
    { name: "Huile d'olive", unit: 'c. à s.', saidQuantity: 1, realQuantity: 2 },
    { name: 'Riz basmati cuit', unit: 'g', saidQuantity: 220, realQuantity: 150 },
    { name: "Huile d'olive", unit: 'c. à s.', saidQuantity: 1, realQuantity: 1.5 },
    { name: 'Riz basmati cuit', unit: 'g', saidQuantity: 180, realQuantity: 140 },
    // One fix alone teaches nothing.
    { name: 'Pain', unit: 'tranche', saidQuantity: 2, realQuantity: 1 },
  ],
};

const plainKitchen: GoldenKitchen = {
  equipment: ['oven', 'hob', 'microwave'],
  household: 1,
  diet: 'omnivore',
  allergies: [],
  dislikes: '',
  pantry: [],
  cookingLevel: 'easy',
  novelty: false,
};
const fullKitchen: GoldenKitchen = {
  equipment: ['hob', 'airfryer', 'cookingRobot'],
  household: 3,
  diet: 'pescatarian',
  allergies: ['nuts', 'lactose'],
  dislikes: 'coriandre, champignons',
  pantry: ['riz', "huile d'olive"],
  cookingLevel: 'express',
  novelty: true,
};
/** With `fullKitchen`, every appliance and every allergy there is. */
const veganKitchen: GoldenKitchen = {
  equipment: ['oven', 'microwave', 'multicooker', 'steamer', 'blender', 'slowCooker'],
  household: 2,
  diet: 'vegan',
  allergies: [
    'gluten',
    'crustaceans',
    'eggs',
    'fish',
    'peanuts',
    'soy',
    'milk',
    'celery',
    'mustard',
    'sesame',
    'sulphites',
    'lupin',
    'molluscs',
  ],
  dislikes: '',
  pantry: ['pois chiches'],
  cookingLevel: 'keen',
  novelty: false,
};
const recentTitles = ['Saumon, riz basmati', 'Chili sin carne', 'Porridge aux myrtilles'];

const food = {
  name: 'Riz basmati cuit',
  quantity: 180,
  unit: 'g',
  grams: 180,
  ciqualCode: null,
  hidden: false,
  kcal: 263,
  proteinG: 5.4,
  carbG: 57.2,
  fatG: 0.7,
  fiberG: 1.1,
  alcoholG: 0,
  alternatives: [],
  confidence: 0.9,
};
const estimated = json({
  title: 'Riz basmati',
  mealType: 'lunch',
  items: [food],
  uncertainty: 0.15,
  notFood: false,
  scale: '',
});

const lunchTarget = { remainingKcal: 1240, kcal: 560, proteinG: 38.4, carbG: 61.7, fatG: 18.2, fiberG: 9.5 };
const dinnerTarget = { remainingKcal: 1240, kcal: 540, proteinG: 36.6, carbG: 58.1, fatG: 17.5, fiberG: 9.1 };
const dish = {
  title: 'Poulet basquaise, riz',
  why: 'La sauce tomate et poivron nappe le riz.',
  minutes: 25,
  appliances: ['hob'],
  totalKcal: 520,
  proteinG: 41,
  carbG: 55,
  fatG: 14,
  fiberG: 7,
  ingredients: [{ name: 'filets de poulet', quantity: '150 g', alternative: 'filets de dinde' }],
  steps: ['Saisis le poulet 5 min à la poêle.', 'Ajoute la sauce et laisse mijoter 15 min.'],
};
const ideas = json({ ideas: [dish, { ...dish, title: 'Chili con carne' }, { ...dish, title: 'Quiche aux poireaux' }] });
const slots = [
  { date: '2026-11-19', mealType: 'lunch', target: lunchTarget },
  { date: '2026-11-19', mealType: 'dinner', target: dinnerTarget },
  { date: '2026-11-20', mealType: 'breakfast', target: { ...lunchTarget, kcal: 390 } },
  { date: '2026-11-20', mealType: 'snack', target: { ...dinnerTarget, kcal: 190 } },
] as const;
const week = json({ meals: Arr.map(slots, (_, slot) => ({ ...dish, title: `Plat ${slot}`, slot })) });

const lunchBoxes = {
  mealType: 'lunch',
  boxes: 4,
  fridgeBoxes: 3,
  dishes: 2,
  kcalPerBox: 560,
  proteinPerBox: 38,
  carbPerBox: 62,
  fatPerBox: 18,
  fiberPerBox: 9,
} as const;
const snackBoxes = {
  mealType: 'snack',
  boxes: 3,
  fridgeBoxes: 3,
  dishes: 1,
  kcalPerBox: 190,
  proteinPerBox: 9,
  carbPerBox: 24,
  fatPerBox: 6,
  fiberPerBox: 3,
} as const;
const chili = {
  title: 'Chili con carne, riz',
  why: 'Les haricots fondent dans la sauce.',
  mealType: 'lunch',
  portions: 2,
  totalKcal: 550,
  proteinG: 39,
  carbG: 60,
  fatG: 16,
  fiberG: 12,
  appliances: ['hob'],
  freezes: true,
  reheat: '3 min au micro-ondes, couvercle entrouvert',
  finish: null,
} as const;
const plan = {
  recipes: [chili, { ...chili, title: 'Curry de lentilles', mealType: 'dinner', portions: 3 }],
  steps: [{ text: 'Fais revenir les oignons 5 min.', minutes: 5, appliance: 'hob', passive: false, recipe: 0 }],
  shopping: [{ name: 'haricots rouges', quantity: '500 g', alternative: null, recipes: [0] }],
} as const;
/** A session composed before its dishes had a moment. */
const olderPlan = { ...plan, recipes: [{ ...chili, mealType: null }] };
const plainBatch = {
  cookDate: '2026-11-22',
  moments: [lunchBoxes],
  minutes: 90,
  people: 1,
  inBox: false,
  kitchen: plainKitchen,
  recentTitles: [],
} as const;
const fullBatch = {
  cookDate: '2026-11-22',
  moments: [lunchBoxes, snackBoxes],
  minutes: 120,
  people: 3,
  inBox: true,
  kitchen: fullKitchen,
  recentTitles,
} as const;

const yogurt = {
  name: 'Yaourt nature',
  kcal: 75,
  proteinG: 5,
  carbG: 6,
  fatG: 3.5,
  fiberG: 0,
  alcoholG: 0,
};
const tipLine = { id: 'line-1', name: 'Mayonnaise', quantity: 2, unit: 'c. à s.', kcal: 208, proteinG: 0.4, hidden: false };
const riceLine = { id: 'line-2', name: 'Riz basmati cuit', quantity: 180, unit: 'g', kcal: 263, proteinG: 5.4, hidden: false };

const isoDay = (at: number): string => DateTime.formatIsoDateUtc(DateTime.makeUnsafe(at));
const thirtyDays = Arr.makeBy(30, (index) => NOW - (29 - index) * DAY_MS);
const emptyMonth = Arr.map(thirtyDays, (at) => ({
  date: isoDay(at),
  consumedKcal: 0,
  budgetKcal: 2000,
  proteinG: 0,
  carbG: 0,
  fatG: 0,
  fiberG: 0,
  logged: false,
  complete: false,
  movedBonusKcal: 0,
}));
/** A gap every ninth day, a half-written one every eleventh, and heavier weekends. */
const livedMonth = Arr.map(thirtyDays, (at, index) => {
  const weekend = [0, 6].includes(DateTime.getPartUtc(DateTime.makeUnsafe(at), 'weekDay'));
  const logged = index % 9 !== 4;
  return {
    date: isoDay(at),
    consumedKcal: logged ? 1650 + ((index * 37) % 260) + (weekend ? 340 : 0) : 0,
    budgetKcal: 1800 + ((index * 13) % 90),
    proteinG: logged ? 74 + ((index * 7) % 38) : 0,
    carbG: logged ? 190 : 0,
    fatG: logged ? 62 : 0,
    fiberG: logged ? 16 + (index % 11) : 0,
    logged,
    complete: logged && index % 11 !== 7,
    movedBonusKcal: 0,
  };
});

const emptyDay = {
  budgetKcal: 2000,
  baseBudgetKcal: 2000,
  activeKcal: 0,
  planned: [],
  plannedKcal: 0,
  fasted: [],
  steps: 0,
  objectiveSource: 'estimated',
  consumedKcal: 0,
  remainingKcal: 2000,
  protein: { consumedG: 0, targetG: 90 },
  carb: { consumedG: 0, targetG: 240 },
  fat: { consumedG: 0, targetG: 70 },
  fiber: { consumedG: 0, targetG: 30 },
  alcoholG: 0,
  pendingCount: 0,
  meals: [],
} as const;
const eaten = {
  source: 'text',
  status: 'analyzed',
  proteinG: 32.1,
  carbG: 57.2,
  fatG: 18.1,
  items: [],
} as const;
const livedDay = {
  ...emptyDay,
  budgetKcal: 1850,
  baseBudgetKcal: 1850,
  consumedKcal: 1012,
  remainingKcal: 838,
  protein: { consumedG: 58.4, targetG: 112.5 },
  carb: { consumedG: 118.6, targetG: 205 },
  fat: { consumedG: 34.2, targetG: 61.7 },
  fiber: { consumedG: 11.5, targetG: 30 },
  meals: [
    { ...eaten, id: 'meal-1', eatenAt: LUNCH, mealType: 'lunch', title: 'Saumon, riz basmati', totalKcal: 526, kcalLow: 470, kcalHigh: 580 },
    { ...eaten, id: 'meal-2', eatenAt: LUNCH + 3 * 3_600_000, mealType: 'snack', title: 'Pain au chocolat, café', totalKcal: 486, kcalLow: 430, kcalHigh: 540 },
  ],
  planned: [
    {
      id: 'planned-1',
      date: '2026-11-18',
      mealType: 'dinner',
      title: 'Soupe de courge, tartine de chèvre',
      totalKcal: 480,
      proteinG: 21,
      carbG: 52,
      fatG: 19,
      fiberG: 8,
    },
  ],
  plannedKcal: 480,
  fasted: ['breakfast'],
} as const;

const newProgress = {
  goal: 'maintain',
  startedOn: '2026-11-18',
  activityLevel: 'light',
  weights: [],
  latestKg: null,
  trend: null,
  target: null,
  projection: null,
  noProjection: 'maintain',
  weighInsMissing: 3,
  milestones: [],
  consistency: { logged: 0, of: 14 },
  balance: null,
  hunger: { answered: 0, hungry: 0, factor: null },
  corrections: null,
  week: { days: emptyMonth.slice(-3), averageKcal: 0, budgetKcal: 2000 },
  recap: null,
  month: emptyMonth,
} as const;
const livedProgress = {
  ...newProgress,
  goal: 'lose',
  startedOn: '2026-08-03',
  latestKg: 71.4,
  trend: { kg: 71.6, ratePerWeekKg: -0.34, rateErrorKg: 0.12 },
  target: { kg: 66, startKg: 75.2, startDate: '2026-08-03' },
  projection: { onDate: '2027-03-22', earliest: '2027-02-14', latest: null },
  noProjection: null,
  weighInsMissing: 0,
  consistency: { logged: 12, of: 14 },
  balance: { spentKcal: 2210, eatenKcal: 1840, expectedKgPerWeek: -0.3, observedKgPerWeek: -0.34, nextReview: null },
  hunger: { answered: 11, hungry: 4, factor: 'protein' },
  corrections: { count: 9, bias: 0.18, spread: 0.22 },
  week: { days: livedMonth.slice(-3), averageKcal: 1804, budgetKcal: 1850 },
  month: livedMonth,
} as const;
const weighIn = (daysAgo: number, kg: number) => ({ measuredAt: NOW - daysAgo * DAY_MS, kg });

const newcomer = {
  now: NOW,
  goal: 'maintain',
  day: emptyDay,
  progress: newProgress,
  weighIns: [],
  kitchen: plainKitchen,
  lever: null,
  skippedMoments: [],
  expecting: false,
  record: nothing,
  thread: [],
} as const;
const regular = {
  now: NOW,
  goal: 'lose',
  day: livedDay,
  progress: livedProgress,
  weighIns: [weighIn(107, 75.2), weighIn(72, 74.1), weighIn(65, 73.7), weighIn(38, 72.6), weighIn(9, 71.7), weighIn(1, 71.4)],
  kitchen: fullKitchen,
  lever: { weekOf: '2026-11-16', title: '90 g de protéines par jour', kind: 'protein', target: 90 },
  skippedMoments: ['breakfast'],
  expecting: true,
  record: known,
  thread: [
    {
      role: 'assistant',
      content: "C'est noté, il te reste de la place pour le dîner.",
      meals: [{ id: 'meal-2', title: 'Pain au chocolat, café', totalKcal: 486, action: 'logged' }],
    },
    { role: 'user', content: "J'ai pris un pain au chocolat et un café", meals: [] },
  ],
} as const;

/** Someone whose target has no date yet, and whose challenge is last week's. */
const undated = {
  ...regular,
  progress: {
    ...livedProgress,
    projection: null,
    balance: { ...livedProgress.balance, observedKgPerWeek: null },
    hunger: { answered: 11, hungry: 5, factor: 'snack' },
    corrections: { count: 12, bias: -0.18, spread: 0.24 },
  },
  record: nothing,
  skippedMoments: [],
  expecting: false,
  thread: [],
} as const;
const lastWeek = '2026-11-09';
/** Each reason for giving no date, but the one `coach-gain` has. */
const dateless: readonly GoldenCase[] = Arr.map(
  [
    { noProjection: 'reached', diet: 'flexitarian', title: 'Tout noter', kind: 'logged', target: 0 },
    { noProjection: 'plateau', diet: 'vegetarian', title: "Tenir l'objectif", kind: 'budget', target: 0 },
    { noProjection: 'wrong_way', diet: 'halal', title: "À 150 kcal près de l'objectif", kind: 'budget', target: 150 },
    { noProjection: 'too_far', diet: 'omnivore', title: '25 g de fibres par jour', kind: 'fiber', target: 25 },
  ] as const,
  ({ diet, kind, noProjection, target, title }) => ({
    name: `coach-${Str.replace(noProjection, '_', '-')}`,
    purpose: 'coach',
    call: 'coach',
    input: {
      ...undated,
      kitchen: { ...plainKitchen, diet },
      lever: { weekOf: lastWeek, title, kind, target },
      progress: { ...undated.progress, noProjection },
      question: 'Où en est mon objectif ?',
    },
    answers: [{ text: "Tu tiens l'habitude, c'est le principal." }],
  }),
);

export const cases: readonly GoldenCase[] = [
  {
    name: 'text-bare',
    purpose: 'text',
    call: 'text',
    input: { text: 'du riz et un œuf', eatenAt: LUNCH, record: nothing },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'text-personal',
    purpose: 'text',
    call: 'text',
    input: { text: 'saumon et riz basmati', eatenAt: LUNCH, record: known },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'text-last-round',
    purpose: 'text',
    call: 'text',
    input: { text: 'du riz et un œuf', eatenAt: LUNCH, record: nothing },
    answers: [lookUp('toolu_1'), lookUp('toolu_2'), { text: estimated }],
  },
  {
    name: 'foods-bare',
    purpose: 'text',
    call: 'foods',
    input: { text: 'un naan et un lassi', eatenAt: LUNCH, record: nothing },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'foods-personal',
    purpose: 'text',
    call: 'foods',
    input: { text: "des flocons d'avoine et du lait", eatenAt: LUNCH, record: known },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'photo-bare',
    purpose: 'photo',
    call: 'photo',
    input: { image: PHOTO, mediaType: 'image/jpeg', eatenAt: LUNCH, record: nothing },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'photo-personal',
    purpose: 'photo',
    call: 'photo',
    input: { image: PHOTO, mediaType: 'image/webp', eatenAt: LUNCH, note: 'cuit au beurre', record: known },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'photo-depth',
    purpose: 'photo',
    call: 'photo',
    input: {
      image: PHOTO,
      mediaType: 'image/jpeg',
      eatenAt: LUNCH,
      note: 'cuit au beurre',
      depth: { distanceCm: 41.6, frameWidthCm: 33.3 },
      record: known,
    },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'correction-text',
    purpose: 'correction',
    call: 'correction',
    input: {
      previous: {
        title: 'Riz basmati, yaourt',
        mealType: 'lunch',
        items: [food, { ...food, ...yogurt, quantity: 1, unit: 'pièce', grams: 125, alternatives: [{ ...yogurt, name: 'Skyr', proteinG: 12.5 }] }],
        uncertainty: 0.15,
        notFood: false,
        scale: '',
      },
      correction: 'une demi-portion de riz',
      eatenAt: LUNCH,
      timeZone: PARIS,
    },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'correction-photo',
    purpose: 'correction',
    call: 'correction',
    input: {
      previous: { title: 'Riz basmati', mealType: 'lunch', items: [food], uncertainty: 0.15, notFood: false, scale: '' },
      correction: 'il y avait aussi du beurre',
      eatenAt: LUNCH,
      timeZone: 'America/Montreal',
      image: PHOTO,
    },
    answers: [lookUp('toolu_1'), { text: estimated }],
  },
  {
    name: 'coach-bare',
    purpose: 'coach',
    call: 'coach',
    input: { ...newcomer, question: 'Que manger ce soir ?' },
    answers: [{ text: 'Une omelette et une salade.' }],
  },
  {
    name: 'coach-gestures',
    purpose: 'coach',
    call: 'coach',
    input: { ...regular, question: 'Note une pomme, puis propose-moi un dîner et un défi.' },
    answers: [
      {
        before: 'Je la note.',
        tool: { id: 'toolu_1', name: 'log_meal', input: { description: 'une pomme', daysAgo: 0, time: '16:30' } },
        result: { meal: { id: 'meal-3', title: 'Pomme', totalKcal: 78 } },
      },
      {
        tool: { id: 'toolu_2', name: 'fix_meal', input: { correction: 'une petite' } },
        result: { meal: { id: 'meal-3', title: 'Petite pomme', totalKcal: 52 } },
      },
      {
        tool: { id: 'toolu_3', name: 'remove_meal', input: { mealId: 'meal-2' } },
        result: { meal: { id: 'meal-2', title: 'Pain au chocolat, café', totalKcal: 486 } },
      },
      {
        tool: {
          id: 'toolu_4',
          name: 'show_plate',
          input: { title: 'Ton dîner', items: [{ name: 'cabillaud', quantity: '150 g' }], totalKcal: 420, proteinG: 38 },
        },
      },
      {
        tool: { id: 'toolu_5', name: 'set_lever', input: { title: '25 g de fibres par jour', kind: 'fiber', target: 25 } },
      },
      { text: "Voilà pour ce soir, et un défi qui tient jusqu'à dimanche." },
    ],
  },
  {
    name: 'coach-readings',
    purpose: 'coach',
    call: 'coach',
    input: { ...regular, question: 'Comment vont mes deux derniers mois ?' },
    answers: [
      { tool: { id: 'toolu_1', name: 'read_days', input: { days: 6 } }, result: { days: livedMonth.slice(3, 9) } },
      {
        tool: { id: 'toolu_2', name: 'read_weights', input: { weeks: 11 } },
        result: { weighIns: [weighIn(72, 74.1), weighIn(65, 73.7), weighIn(64, 73.4), weighIn(38, 72.6)] },
      },
      { tool: { id: 'toolu_3', name: 'read_weights', input: { weeks: 1 } }, result: { weighIns: [] } },
      { text: 'Tu perds un peu plus de 300 g par semaine.' },
    ],
  },
  {
    name: 'coach-refused',
    purpose: 'coach',
    call: 'coach',
    input: { ...regular, question: 'Note une pomme et retire le café.' },
    answers: [
      { tool: { id: 'toolu_1', name: 'log_meal', input: { description: 'une pomme' } }, result: { refused: 'quota_exhausted' } },
      { tool: { id: 'toolu_2', name: 'log_meal', input: { description: 'bonjour' } }, result: { refused: 'no_food' } },
      {
        tool: { id: 'toolu_3', name: 'fix_meal', input: { correction: 'sans sucre', mealId: 'meal-9' } },
        result: { refused: 'meal_not_found' },
      },
      { tool: { id: 'toolu_4', name: 'remove_meal', input: { mealId: 'meal-9' } }, result: { refused: 'meal_not_found' } },
      { tool: { id: 'toolu_5', name: 'log_meal', input: { description: 'une poire' } }, result: { refused: 'failed' } },
      { text: "Je n'ai rien pu noter aujourd'hui." },
    ],
  },
  {
    name: 'coach-gain',
    purpose: 'coach',
    call: 'coach',
    input: {
      ...undated,
      goal: 'gain',
      kitchen: veganKitchen,
      lever: { weekOf: lastWeek, title: '110 g de protéines par jour', kind: 'protein', target: 110 },
      progress: {
        ...undated.progress,
        goal: 'gain',
        trend: null,
        target: { kg: 75, startKg: 71.2, startDate: '2026-08-03' },
        noProjection: 'few_weights',
        weighInsMissing: 2,
      },
      question: 'Corrige puis retire mon dernier repas, et propose-moi un dîner.',
    },
    answers: [
      // Without an id the last meal is meant, and there is none.
      {
        tool: { id: 'toolu_1', name: 'fix_meal', input: { correction: 'sans sucre' } },
        result: { refused: 'meal_not_found' },
      },
      { tool: { id: 'toolu_2', name: 'remove_meal', input: {} }, result: { refused: 'meal_not_found' } },
      {
        // A food without a name.
        tool: {
          id: 'toolu_3',
          name: 'show_plate',
          input: { title: 'Ton dîner', items: [{ name: '', quantity: '150 g' }], totalKcal: 420, proteinG: 38 },
        },
      },
      { text: "Il n'y a rien à corriger pour le moment." },
    ],
  },
  ...dateless,
  {
    name: 'tips-bare',
    purpose: 'tips',
    call: 'tips',
    input: {
      meal: { title: 'Riz basmati', totalKcal: 263, eatenAt: LUNCH, goal: 'maintain' },
      lines: [{ ...riceLine, alternatives: [] }],
      day: emptyDay,
    },
    answers: [{ text: json({ tips: [] }) }],
  },
  {
    name: 'tips-personal',
    purpose: 'tips',
    call: 'tips',
    input: {
      meal: { title: 'Saumon mayonnaise, riz', totalKcal: 734, eatenAt: LUNCH, goal: 'lose' },
      lines: [{ ...tipLine, alternatives: [yogurt, { ...yogurt, name: 'Fromage blanc', proteinG: 7.6 }] }, { ...riceLine, alternatives: [] }],
      day: livedDay,
    },
    answers: [{ text: json({ tips: [{ text: 'Une seule cuillère suffit.', kind: 'resize', line: 1, quantity: 1, name: '' }] }) }],
  },
  {
    name: 'ideas-bare',
    purpose: 'ideas',
    call: 'ideas',
    input: { date: '2026-11-19', mealType: 'lunch', target: lunchTarget, kitchen: plainKitchen, recentTitles: [] },
    answers: [{ text: ideas }],
  },
  {
    name: 'ideas-personal',
    purpose: 'ideas',
    call: 'ideas',
    input: { date: '2026-11-19', mealType: 'dinner', target: dinnerTarget, kitchen: fullKitchen, recentTitles },
    answers: [{ text: ideas }],
  },
  {
    name: 'ideas-vegan',
    purpose: 'ideas',
    call: 'ideas',
    input: { date: '2026-11-19', mealType: 'dinner', target: dinnerTarget, kitchen: veganKitchen, recentTitles },
    answers: [{ text: ideas }],
  },
  {
    name: 'week-bare',
    purpose: 'week',
    call: 'week',
    input: { slots, kitchen: plainKitchen, recentTitles: [] },
    answers: [{ text: week }],
  },
  {
    name: 'week-personal',
    purpose: 'week',
    call: 'week',
    input: { slots, kitchen: fullKitchen, recentTitles },
    answers: [{ text: week }],
  },
  { name: 'batch-bare', purpose: 'batch', call: 'batch', input: plainBatch, answers: [{ text: json(plan) }] },
  { name: 'batch-personal', purpose: 'batch', call: 'batch', input: fullBatch, answers: [{ text: json(plan) }] },
  {
    name: 'batch-swap-bare',
    purpose: 'batch-swap',
    call: 'batch',
    input: { ...plainBatch, swap: { index: 0, plan: olderPlan } },
    answers: [{ text: json(olderPlan) }],
  },
  {
    name: 'batch-swap-personal',
    purpose: 'batch-swap',
    call: 'batch',
    input: { ...fullBatch, swap: { index: 1, plan } },
    answers: [{ text: json(plan) }],
  },
  {
    name: 'macros-bare',
    purpose: 'macros',
    call: 'macros',
    input: {
      product: { barcode: '0000000000017', name: 'Biscuits', brand: null, kcalPer100: 470.4, proteinPer100: 0, carbPer100: 0, fatPer100: 0, fiberPer100: 0, ingredients: null },
      missing: ['protéines', 'glucides', 'lipides', 'fibres'],
    },
    answers: [{ text: json({ proteinG: 6, carbG: 68, fatG: 19, fiberG: 3 }) }],
  },
  {
    name: 'macros-label',
    purpose: 'macros',
    call: 'macros',
    input: {
      product: {
        barcode: '0000000000024',
        name: 'Pain complet',
        brand: 'Boulange',
        kcalPer100: 247,
        proteinPer100: 9.4,
        carbPer100: 43,
        fatPer100: 2.1,
        fiberPer100: 0,
        // Longer than the part the model is shown.
        ingredients: `farine complète de blé, eau, levure, sel${Str.repeat(', graines de tournesol', 20)}`,
      },
      missing: ['fibres'],
    },
    answers: [{ text: json({ proteinG: 9.4, carbG: 43, fatG: 2.1, fiberG: 7 }) }],
  },
];
