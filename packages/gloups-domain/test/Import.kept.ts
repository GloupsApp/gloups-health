import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

/*
 * Two synthetic people as the server before the rebuild kept them, column by
 * column: Ada, who used everything, and Bob, who only signed up.
 * `Import.capture.ts` writes them in that server's database. Some of the rows
 * are older than the limits it had at the end.
 */

export const ada = 'ada';
export const bob = 'bob';
/** When the days are read: the afternoon of a Thursday, in Paris. */
export const now = '2026-12-10T15:00:00.000Z';
/** One with a meal of each kind, one gone by, one across midnight by UTC, one before the first reading, and one to come. */
export const dates = ['2026-12-10', '2026-12-09', '2026-11-01', '2026-10-02', '2026-10-03', '2026-12-11'];

const day = (date: string) => `${date}T00:00:00.000Z`;
const userId = ada;

const line = (row: { readonly id: string; readonly mealId: string; readonly position: number; readonly kcal: number }) => ({
  name: row.id,
  quantity: 150,
  unit: 'g',
  grams: 150,
  proteinG: 10.2,
  carbG: 20.1,
  fatG: 5.3,
  fiberG: 2.4,
  alcoholG: 0,
  confidence: 0.9,
  hidden: false,
  photoId: null,
  alternatives: null,
  ...row,
});

/** The figures `line` gives each food, as a meal of so many of them adds them up. */
const macros = (lines: number) => ({
  proteinG: Math.round(lines * 102) / 10,
  carbG: Math.round(lines * 201) / 10,
  fatG: Math.round(lines * 53) / 10,
  fiberG: Math.round(lines * 24) / 10,
  alcoholG: 0,
});

/** One the model read, and nobody touched since. */
const meal = (row: { readonly id: string; readonly eatenAt: string; readonly totalKcal: number }) => ({
  userId,
  createdAt: row.eatenAt,
  mealType: 'lunch',
  source: 'text',
  status: 'analyzed',
  title: row.id,
  kcalLow: row.totalKcal - Math.round(row.totalKcal * 0.15),
  kcalHigh: row.totalKcal + Math.round(row.totalKcal * 0.15),
  ...macros(1),
  model: 'a-model',
  ...row,
});

const plan = { userId, proteinG: 20, carbG: 40, fatG: 10, fiberG: 5, createdAt: '2026-12-08T18:00:00.000Z' };
const thursday = '2026-12-10T11:30:00.000Z';

const recipe = {
  title: 'Curry de pois chiches, riz',
  mealType: 'lunch',
  why: 'Doux et complet.',
  portions: 2,
  totalKcal: 520,
  proteinG: 22,
  carbG: 70,
  fatG: 14,
  fiberG: 12,
  appliances: ['hob'],
  freezes: true,
  reheat: '3 min au micro-ondes',
  finish: null,
};
const { mealType: _moment, why: _why, ...olderRecipe } = recipe;
const steps = [{ text: 'Couper.', minutes: 10, appliance: null, passive: false, recipe: 0 }];
const boxes = [
  { date: '2026-12-10', mealType: 'dinner', recipe: 0, storage: 'fridge' },
  { date: '2026-12-11', mealType: 'dinner', recipe: 0, storage: 'fridge' },
];
const wrongPortion = { userId, unit: 'g', source: 'photo', saidKcal: 300, createdAt: '2026-12-09T12:00:00.000Z' };

export const rows = {
  user: [
    {
      id: ada,
      email: 'ada@example.test',
      emailVerified: true,
      createdAt: '2026-10-02T06:12:13.456Z',
      updatedAt: '2026-12-09T06:12:13.456Z',
      tier: 'free',
      quotaDate: day('2026-12-10'),
      quotaUsed: 2,
      coachWeek: day('2026-12-07'),
      coachUsed: 4,
      budgetAdjustKcal: -100,
      reviewAfter: '2026-12-20T09:00:00.000Z',
      healthConsentVersion: 2,
      healthConsentAt: '2026-10-02T06:15:00.000Z',
      equipment: ['oven', 'cookingRobot'],
      household: 3,
      diet: 'vegetarian',
      allergies: ['nuts', 'lactose'],
      dislikes: 'coriandre',
      pantry: ['riz', "huile d'olive"],
      cookingLevel: 'keen',
      novelty: true,
    },
    { id: bob, email: null, createdAt: '2026-12-01T08:00:00.000Z', equipment: null, allergies: null, pantry: null },
  ],
  account: [
    { id: 'a-1', userId, providerId: 'credential', accountId: ada, createdAt: '2026-10-02T06:12:13.456Z' },
    { id: 'a-2', userId, providerId: 'apple', accountId: ada, createdAt: '2026-10-03T06:12:13.456Z' },
  ],
  // The store said it ended: what it said before that must change nothing.
  subscription: [
    {
      userId,
      provider: 'revenuecat',
      status: 'expired',
      expiresAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:01:00.000Z',
      lastEventAt: '2026-11-30T00:00:30.000Z',
    },
  ],
  profile: [
    {
      userId,
      sex: 'female',
      birthYear: 1990,
      heightCm: 165,
      weightKg: 63.4,
      activityLevel: 'light',
      goal: 'lose',
      rateKgPerWeek: 0.3,
      targetWeightKg: 60,
      timeZone: 'Europe/Paris',
      expecting: false,
      skippedMoments: ['breakfast'],
      updatedAt: '2026-11-02T07:00:00.000Z',
    },
  ],
  weightEntry: [
    // From long before the account: the phone sent two years of them.
    { id: 'w-0', userId, measuredAt: '2025-06-01T07:00:00.000Z', kg: 68.1, source: 'health' },
    { id: 'w-1', userId, measuredAt: '2026-10-02T07:00:00.000Z', kg: 64.2, source: 'manual' },
    { id: 'w-3', userId, measuredAt: '2026-11-20T07:00:00.000Z', kg: 63.4, source: 'health' },
    // Deleted, then typed again at the same instant.
    { id: 'w-2', userId, measuredAt: '2026-11-02T07:00:00.000Z', kg: 63.9, source: 'manual' },
  ],
  weightTombstone: [
    { userId, measuredAt: '2026-11-02T07:00:00.000Z' },
    { userId, measuredAt: '2026-11-25T07:00:00.000Z' },
  ],
  activityDay: [
    { userId, date: day('2026-12-09'), activeKcal: 610, steps: 12_000 },
    { userId, date: day('2026-12-08'), activeKcal: 410, steps: 9000 },
    { userId, date: day('2026-12-10'), activeKcal: 0, steps: 120 },
  ],
  budgetAdjustment: [
    {
      id: 'r-1',
      userId,
      createdAt: '2026-11-06T09:00:00.000Z',
      deltaKcal: -150,
      budgetKcal: 1500,
      observedKgPerWeek: -0.1,
      askedKgPerWeek: -0.3,
      daysLogged: 25,
      weighIns: 12,
      hungryDays: 1,
      verdict: 'adjusted',
      acknowledgedAt: '2026-11-06T10:00:00.000Z',
      undoneAt: '2026-11-08T10:00:00.000Z',
    },
    {
      id: 'r-2',
      userId,
      createdAt: '2026-11-21T09:00:00.000Z',
      deltaKcal: -200,
      budgetKcal: 1450,
      observedKgPerWeek: -0.05,
      askedKgPerWeek: -0.3,
      daysLogged: 26,
      weighIns: 14,
      hungryDays: 2,
      verdict: 'adjusted',
      acknowledgedAt: '2026-11-21T20:00:00.000Z',
      undoneAt: null,
    },
    {
      id: 'r-3',
      userId,
      createdAt: '2026-12-06T09:00:00.000Z',
      deltaKcal: 100,
      budgetKcal: 1550,
      observedKgPerWeek: -0.5,
      askedKgPerWeek: -0.3,
      daysLogged: 27,
      weighIns: 15,
      hungryDays: 3,
      verdict: 'adjusted',
      acknowledgedAt: null,
      undoneAt: null,
    },
  ],
  meal: [
    // Lived in November, in Paris, though it was still October by UTC. A barcode is declared: it has no range.
    {
      ...meal({ id: 'late', eatenAt: '2026-10-31T23:20:00.000Z', totalKcal: 61 }),
      mealType: 'snack',
      source: 'barcode',
      model: null,
      kcalLow: 61,
      kcalHigh: 61,
    },
    // Read from two photos, told of another plate, half of it left, then edited: the halves of its range no longer match.
    {
      ...meal({ id: 'photo', eatenAt: thursday, totalKcal: 730 }),
      ...macros(3),
      source: 'photo',
      kcalLow: 641,
      kcalHigh: 821,
      scale: 'une assiette de 26 cm',
      scaleFactor: 1.42,
      eatenShare: 0.5,
      requestId: 'send-1',
      createdAt: '2026-12-10T12:00:00.000Z',
    },
    // Scanned: the old server wrote the ethanol of a drink on its line, and none on its meal.
    {
      ...meal({ id: 'beer', eatenAt: '2026-12-09T18:00:00.000Z', totalKcal: 142 }),
      mealType: 'snack',
      source: 'barcode',
      model: null,
      kcalLow: 142,
      kcalHigh: 142,
    },
    { ...meal({ id: 'evening', eatenAt: '2026-12-09T19:10:00.000Z', totalKcal: 410 }), mealType: 'dinner', source: 'voice' },
    // From before there were limits: long names, no calories, and a range as wide as the meal.
    {
      ...meal({ id: 'old', eatenAt: '2026-10-02T10:30:00.123Z', totalKcal: 40 }),
      title: Str.repeat(20)('Un très long titre. '),
      source: 'manual',
      kcalLow: 0,
      kcalHigh: 100,
    },
    { ...meal({ id: 'water', eatenAt: '2026-10-02T12:30:00.000Z', totalKcal: 0 }), mealType: 'snack', ...macros(0) },
    { ...meal({ id: 'plate', eatenAt: '2026-12-09T20:00:00.000Z', totalKcal: 480 }), createdAt: '2026-12-09T20:10:00.000Z' },
  ],
  mealPhoto: [
    // The second one was written first.
    { id: 'p-2', mealId: 'photo', key: 'ada/1765368100000-0a1b2c.jpg', takenAt: thursday, position: 1 },
    { id: 'p-1', mealId: 'photo', key: 'ada/1765368000000-0a1b2c.jpg', takenAt: thursday, position: 0 },
  ],
  mealItem: [
    { ...line({ id: 'late-1', mealId: 'late', position: 0, kcal: 61 }), quantity: 1, unit: 'pot', grams: null },
    line({ id: 'photo-3', mealId: 'photo', position: 2, kcal: 100 }),
    { ...line({ id: 'photo-1', mealId: 'photo', position: 0, kcal: 430 }), photoId: 'p-1' },
    {
      ...line({ id: 'photo-2', mealId: 'photo', position: 1, kcal: 200 }),
      confidence: 0.3,
      hidden: true,
      // Written before ethanol was counted apart.
      alternatives: [{ name: 'Beurre', kcal: 220, proteinG: 0.2, carbG: 0, fatG: 24, fiberG: 0 }],
    },
    { ...line({ id: 'beer-1', mealId: 'beer', position: 0, kcal: 142 }), quantity: 330, grams: 330, alcoholG: 12.5 },
    // Read as none for as long as anyone remembers.
    { ...line({ id: 'evening-1', mealId: 'evening', position: 0, kcal: 410 }), alternatives: ['Beurre'] },
    {
      ...line({ id: 'old-1', mealId: 'old', position: 0, kcal: 40 }),
      name: Str.repeat(20)('Un très long nom. '),
      unit: Str.repeat(5)('cuillère '),
      quantity: 0,
    },
    { ...line({ id: 'water-1', mealId: 'water', position: 0, kcal: 0 }), proteinG: 0, carbG: 0, fatG: 0, fiberG: 0 },
    line({ id: 'plate-1', mealId: 'plate', position: 0, kcal: 480 }),
  ],
  correction: [
    { id: 'c-1', userId, mealId: 'evening', text: 'Le pain était complet.', createdAt: '2026-12-09T19:30:00.000Z' },
    { id: 'c-2', userId, mealId: 'gone', text: 'Sans sucre.', createdAt: '2026-12-01T19:30:00.000Z' },
    { id: 'c-3', userId, mealId: null, text: 'Toujours du lait entier.', createdAt: '2026-11-30T19:30:00.000Z' },
  ],
  portionFix: [
    { ...wrongPortion, id: 'f-1', name: 'Riz', saidQuantity: 200, realQuantity: 120, realKcal: 180 },
    { ...wrongPortion, id: 'f-2', name: 'Crème', saidQuantity: 30, realQuantity: 0, realKcal: 0, createdAt: '2026-11-15T12:00:00.000Z' },
  ],
  hungerDay: [
    { id: 'h-1', userId, date: day('2026-12-09'), level: 2, createdAt: '2026-12-09T21:30:00.000Z' },
    { id: 'h-2', userId, date: day('2026-10-03'), level: 0, createdAt: '2026-10-03T21:30:00.000Z' },
  ],
  fastedMoment: [
    { id: 'm-1', userId, date: day('2026-12-09'), mealType: 'lunch', createdAt: '2026-12-09T15:00:00.000Z' },
  ],
  batchCook: [
    // From before the moments asked for were kept, and before a dish said why.
    {
      id: 'b-1',
      userId,
      cookDate: day('2026-10-11'),
      minutes: 90,
      plan: { recipes: [olderRecipe], steps, shopping: [{ name: 'Riz' }] },
      boxes: [{ date: '2026-10-12', mealType: 'lunch', recipe: 0, storage: 'fridge' }],
      confirmed: true,
      createdAt: '2026-10-11T08:00:00.000Z',
    },
    {
      id: 'b-2',
      userId,
      cookDate: day('2026-12-09'),
      minutes: 60,
      plan: {
        recipes: [recipe],
        steps,
        shopping: [{ name: 'Pois chiches', quantity: '400 g', alternative: 'Lentilles', recipes: [0] }],
      },
      boxes,
      confirmed: true,
      people: 2,
      inBox: true,
      slots: Arr.map([...boxes, { date: '2026-12-12', mealType: 'dinner' }], ({ date, mealType }) => ({ date, mealType })),
      createdAt: '2026-12-08T08:00:00.000Z',
    },
    {
      id: 'b-3',
      userId,
      cookDate: day('2026-12-13'),
      minutes: 60,
      plan: { recipes: [recipe], steps, shopping: [] },
      boxes,
      slots: [],
      createdAt: '2026-12-10T14:00:00.000Z',
    },
  ],
  plannedMeal: [
    {
      ...plan,
      id: 'pl-1',
      date: day('2026-12-10'),
      mealType: 'lunch',
      title: 'Riz et légumes',
      totalKcal: 700,
      minutes: 25,
      ingredients: [{ name: 'Riz' }, { name: 'Poireaux', quantity: '3', alternative: null }],
      description: 'Doux et chaud.',
      steps: ['Couper.', 'Cuire.'],
      doneMealId: 'photo',
    },
    {
      ...plan,
      id: 'pl-2',
      date: day('2026-12-10'),
      mealType: 'dinner',
      title: recipe.title,
      totalKcal: 520,
      batchId: 'b-2',
      note: 'Au frigo. 3 min au micro-ondes.',
    },
    // Its meal was removed later, and the old server never took its name off the plan.
    { ...plan, id: 'pl-0', date: day('2026-12-08'), mealType: 'lunch', title: 'Soupe', totalKcal: 320, doneMealId: 'removed' },
    { ...plan, id: 'pl-3', date: day('2026-12-11'), mealType: 'snack', title: 'Pomme', totalKcal: 80 },
  ],
  shoppingItem: [
    { id: 's-2', userId, name: 'Pois chiches', quantity: '400 g', alternative: 'Lentilles', batchId: 'b-2', usedFor: 'Curry de pois chiches', createdAt: '2026-12-08T18:02:00.000Z' },
    { id: 's-1', userId, name: 'Poireaux', quantity: '3', plannedMealId: 'pl-1', checked: true, createdAt: '2026-12-08T18:01:00.000Z' },
    { id: 's-3', userId, name: 'Savon', createdAt: '2026-12-08T18:03:00.000Z' },
  ],
  favorite: [
    {
      id: 'fav-1',
      userId,
      kind: 'food',
      title: 'Pomme',
      // From before fibre, ethanol and grams were kept.
      items: [{ name: 'Pomme', quantity: 1, unit: 'pièce', kcal: 80, proteinG: 0.3, carbG: 20, fatG: 0.2 }],
      totalKcal: 80,
      sourceMealId: 'photo',
      sourceItemId: 'photo-2',
      uses: 3,
      createdAt: '2026-10-05T08:00:00.000Z',
    },
    {
      id: 'fav-2',
      userId,
      kind: 'meal',
      title: 'Salade',
      items: [
        { name: 'Salade', quantity: 100, unit: 'g', grams: 100, hidden: false, kcal: 20, proteinG: 1, carbG: 2, fatG: 0.1, fiberG: 2, alcoholG: 0 },
        { name: 'Huile', quantity: 10, unit: 'g', grams: 10, hidden: true, kcal: 90, proteinG: 0, carbG: 0, fatG: 10, fiberG: 0, alcoholG: 0 },
      ],
      totalKcal: 110,
      sourceMealId: 'gone',
      sourceItemId: null,
      createdAt: '2026-10-04T08:00:00.000Z',
    },
  ],
  coachMessage: [
    { id: 'q-1', userId, role: 'user', content: 'Que manger ce soir ?', createdAt: '2026-12-09T17:00:00.000Z' },
    {
      id: 'q-2',
      userId,
      role: 'assistant',
      content: 'Un curry, et un café noté.',
      createdAt: '2026-12-09T17:00:09.500Z',
      meals: [
        { id: 'taken-back', title: 'Café', totalKcal: 5, action: 'logged' },
        { id: 'evening', title: 'evening', totalKcal: 410, action: 'fixed' },
        { id: 'plate', title: 'Curry', totalKcal: 480, action: 'logged' },
      ],
      plate: { title: 'Ton dîner', items: [{ name: 'Curry', quantity: '1 bol' }], totalKcal: 480, proteinG: 22, mealId: 'plate' },
    },
    // No answer was kept for it.
    { id: 'q-3', userId, role: 'user', content: 'Allô ?', createdAt: '2026-12-09T18:00:00.000Z' },
    { id: 'q-4', userId, role: 'user', content: 'Et demain ?', createdAt: '2026-12-10T14:30:00.000Z' },
    { id: 'q-5', userId, role: 'assistant', content: 'Des lentilles.', createdAt: '2026-12-10T14:30:05.000Z' },
  ],
  coachLever: [
    { id: 'l-1', userId, weekOf: '2026-11-30', title: 'Des fibres', kind: 'fiber', target: 25, createdAt: '2026-12-01T17:00:00.000Z' },
    { id: 'l-2', userId, weekOf: '2026-12-07', title: '25 g de protéines', kind: 'protein', target: 90, createdAt: '2026-12-09T17:00:08.000Z' },
  ],
} satisfies Readonly<Record<string, readonly object[]>>;
