import type { MealIdea } from '@gloups/domain/Ai/MealIdea';
import type { BatchBrief } from '@gloups/domain/Ai/PlanWriter';
import type { BatchPlan, BatchRecipe } from '@gloups/domain/rules/batch';
import type { Kitchen } from '@gloups/domain/rules/kitchen';
import type { Language } from '@gloups/domain/rules/language';
import type { SlotTarget } from '@gloups/domain/rules/slot-target';
import * as Arr from 'effect/Array';

interface Dish {
  readonly title: string;
  readonly why: string;
  readonly ingredients: readonly (readonly [name: string, quantity: string])[];
  readonly steps: readonly [prepare: string, cook: string];
}

/** One more than a session holds at most, so a dish swapped always finds another. */
const DISHES: Record<Language, readonly Dish[]> = {
  en: [
    {
      title: 'Chili with rice',
      why: 'Thick, smoky and a little hot.',
      ingredients: [['5% minced beef', '400 g'], ['Kidney beans', '1 tin'], ['Rice', '200 g']],
      steps: ['Brown the beef with the spices, 8 min.', 'Add the beans and simmer on low, 25 min.'],
    },
    {
      title: 'Lentil curry',
      why: 'A creamy sauce that soaks into the rice.',
      ingredients: [['Red lentils', '250 g'], ['Light coconut milk', '200 ml'], ['Spinach', '300 g']],
      steps: ['Soften the onion with the curry powder, 5 min.', 'Pour in the lentils and the milk, simmer 20 min.'],
    },
    {
      title: 'Turkey meatballs, tomato sauce',
      why: 'Tender, with basil and a bit of parmesan.',
      ingredients: [['Minced turkey', '400 g'], ['Tomato passata', '500 g'], ['Wholewheat pasta', '250 g']],
      steps: ['Roll twenty meatballs with the herbs.', 'Cook them in the sauce, lid on, 20 min.'],
    },
    {
      title: 'Roast vegetables and feta',
      why: 'Golden edges and salty feta on top.',
      ingredients: [['Courgettes', '3'], ['Chickpeas', '1 tin'], ['Feta', '150 g']],
      steps: ['Cut the vegetables into large cubes.', 'Roast at 200°C, 30 min.'],
    },
    {
      title: 'Leek and salmon gratin',
      why: 'Melting leeks under a crisp top.',
      ingredients: [['Salmon fillets', '300 g'], ['Leeks', '4'], ['Quark', '200 g']],
      steps: ['Soften the leeks with the lid on, 15 min.', 'Cover with the salmon and the quark, bake 20 min.'],
    },
    {
      title: 'Apple and oat crumble',
      why: 'Warm apples and crunchy oats.',
      ingredients: [['Apples', '6'], ['Oats', '150 g'], ['Greek yogurt', '300 g']],
      steps: ['Cube the apples and scatter the oats.', 'Bake at 180°C, 25 min.'],
    },
  ],
  fr: [
    {
      title: 'Chili con carne, riz',
      why: "Épais, fumé, juste ce qu'il faut de piment.",
      ingredients: [['Steak haché 5 %', '400 g'], ['Haricots rouges', '1 boîte'], ['Riz', '200 g']],
      steps: ['Fais dorer le bœuf avec les épices, 8 min.', 'Ajoute les haricots et laisse mijoter, 25 min.'],
    },
    {
      title: 'Curry de lentilles',
      why: 'Une sauce onctueuse que le riz boit.',
      ingredients: [['Lentilles corail', '250 g'], ['Lait de coco léger', '200 ml'], ['Épinards', '300 g']],
      steps: ["Fais fondre l'oignon avec le curry, 5 min.", 'Verse les lentilles et le lait, laisse mijoter 20 min.'],
    },
    {
      title: 'Boulettes de dinde, sauce tomate',
      why: 'Moelleuses, au basilic et au parmesan.',
      ingredients: [['Haché de dinde', '400 g'], ['Coulis de tomate', '500 g'], ['Pâtes complètes', '250 g']],
      steps: ['Roule vingt boulettes avec les herbes.', 'Cuis-les dans la sauce à couvert, 20 min.'],
    },
    {
      title: 'Légumes rôtis et feta',
      why: 'Des bords dorés et la feta salée dessus.',
      ingredients: [['Courgettes', '3'], ['Pois chiches', '1 boîte'], ['Feta', '150 g']],
      steps: ['Coupe les légumes en gros cubes.', 'Enfourne à 200°C, 30 min.'],
    },
    {
      title: 'Gratin de poireaux au saumon',
      why: 'Des poireaux fondants sous un dessus croustillant.',
      ingredients: [['Pavés de saumon', '300 g'], ['Poireaux', '4'], ['Fromage blanc', '200 g']],
      steps: ['Fais fondre les poireaux à couvert, 15 min.', 'Couvre de saumon et de fromage blanc, enfourne 20 min.'],
    },
    {
      title: "Crumble aux pommes et flocons d'avoine",
      why: "Des pommes tièdes et de l'avoine qui croque.",
      ingredients: [['Pommes', '6'], ["Flocons d'avoine", '150 g'], ['Yaourt grec', '300 g']],
      steps: ["Coupe les pommes et parsème d'avoine.", 'Enfourne à 180°C, 25 min.'],
    },
  ],
};
const BOXING: Record<Language, string> = {
  en: 'Let it all cool for under two hours, fill the boxes and refrigerate.',
  fr: 'Laisse tiédir moins de deux heures, répartis dans les boîtes et mets au frigo.',
};
const REHEAT: Record<Language, string> = { en: '3 min in the microwave', fr: '3 min au micro-ondes' };
const FINISH: Record<Language, string> = { en: 'a few fresh herbs', fr: 'quelques herbes fraîches' };

/** That many dishes, those served lately last. Past the end of the list, it starts over. */
function dishes(asked: { readonly count: number; readonly language: Language; readonly lately: readonly string[] }) {
  const wasServed = ({ title }: Dish) => Arr.contains(asked.lately, title);
  const all = DISHES[asked.language];
  const inOrder = [...Arr.filter(all, (dish) => !wasServed(dish)), ...Arr.filter(all, wasServed)];
  return Arr.take(Arr.flatten(Arr.makeBy(Math.ceil(asked.count / all.length), () => inOrder)), asked.count);
}

interface Share {
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/** What a dish brings: exactly what was asked, and nothing once the day is over its budget. */
const figuresOf = ({ carbG, fatG, fiberG, kcal, proteinG }: Share) => ({
  totalKcal: Math.max(0, Math.round(kcal)),
  proteinG: Math.max(0, proteinG),
  carbG: Math.max(0, carbG),
  fatG: Math.max(0, fatG),
  fiberG: Math.max(0, fiberG),
});

const appliancesOf = ({ equipment }: Kitchen) => Arr.take(equipment, 1);

const shoppingOf = ({ ingredients }: Dish) =>
  Arr.map(ingredients, ([name, quantity]) => ({ name, quantity, alternative: null }));

/** A meal for each of these, no two alike while the list lasts. */
export function mealsFor(asked: {
  readonly language: Language;
  readonly kitchen: Kitchen;
  readonly recentTitles: readonly string[];
  readonly targets: readonly SlotTarget[];
}): readonly MealIdea[] {
  const { kitchen, language, recentTitles, targets } = asked;
  const menu = dishes({ count: targets.length, language, lately: recentTitles });
  return Arr.zipWith(menu, targets, (dish, target) => ({
    title: dish.title,
    why: dish.why,
    minutes: 30,
    appliances: appliancesOf(kitchen),
    ...figuresOf(target),
    ingredients: shoppingOf(dish),
    steps: dish.steps,
  }));
}

type Box = Pick<BatchRecipe, 'mealType' | 'portions'> & Share;

/** The boxes to fill, dish by dish. A dish swapped leaves its own to the next one. */
function boxesOf({ moments, swap }: BatchBrief): readonly Box[] {
  const old = swap?.plan.recipes[swap.index];
  if (old !== undefined) return [{ ...old, kcal: old.totalKcal }];
  return Arr.flatMap(moments, (moment) =>
    Arr.makeBy(moment.dishes, (place) => ({
      mealType: moment.mealType,
      portions: Math.ceil((moment.boxes - place) / moment.dishes),
      kcal: moment.kcalPerBox,
      proteinG: moment.proteinPerBox,
      carbG: moment.carbPerBox,
      fatG: moment.fatPerBox,
      fiberG: moment.fiberPerBox,
    })),
  );
}

/** A session that fills every box, or the one dish that takes the place of another. */
export function sessionFor(brief: BatchBrief): BatchPlan {
  const { kitchen, language, recentTitles, swap } = brief;
  const boxes = boxesOf(brief);
  const kept = Arr.map(swap?.plan.recipes ?? [], ({ title }) => title);
  const menu = dishes({ count: boxes.length, language, lately: [...recentTitles, ...kept] });
  const [appliance = null] = kitchen.equipment;

  const steps = Arr.flatMap(menu, ({ steps: [prepare, cook] }, recipe) => [
    { text: prepare, minutes: 10, appliance: null, passive: false, recipe },
    { text: cook, minutes: 25, appliance, passive: true, recipe },
  ]);
  const boxing = { text: BOXING[language], minutes: 10, appliance: null, passive: false, recipe: null };
  return {
    recipes: Arr.zipWith(menu, boxes, ({ title, why }, { mealType, portions, ...share }) => ({
      title,
      why,
      mealType,
      portions,
      ...figuresOf(share),
      appliances: appliancesOf(kitchen),
      freezes: true,
      reheat: REHEAT[language],
      finish: FINISH[language],
    })),
    steps: swap === undefined ? [...steps, boxing] : steps,
    shopping: Arr.flatMap(menu, (dish, recipe) => Arr.map(shoppingOf(dish), (line) => ({ ...line, recipes: [recipe] }))),
  };
}
