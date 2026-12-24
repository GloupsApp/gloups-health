import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import { pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as Str from "effect/String";

/** The drawings a dish can be shown with when it has no photo. */
export type DishVisual =
  | "pasta"
  | "lasagna"
  | "gratin"
  | "burger"
  | "pizza"
  | "curry"
  | "soup"
  | "salad"
  | "fish"
  | "shrimp"
  | "chicken"
  | "steak"
  | "eggs"
  | "quiche"
  | "croque"
  | "wrap"
  | "bowl"
  | "chili"
  | "stew"
  | "mash"
  | "noodles"
  | "crepe"
  | "porridge"
  | "toast"
  | "cake"
  | "cream"
  | "fruit"
  | "drink"
  | "cheese"
  | "veggies"
  | "plate";

const WORDS: [DishVisual, string[]][] = [
  [
    "drink",
    [
      "chocolat chaud",
      "cafe",
      "the",
      "jus",
      "smoothie",
      "latte",
      "cappuccino",
      "boisson",
      "soda",
      "coca",
      "monster",
      "biere",
      "vin",
      "infusion",
      "milkshake",
    ],
  ],
  ["lasagna", ["lasagne", "lasagnes"]],
  ["gratin", ["gratin", "gratine", "tartiflette", "moussaka"]],
  ["mash", ["hachis", "parmentier", "puree"]],
  ["burger", ["burger", "burgers", "cheeseburger"]],
  ["pizza", ["pizza", "pizzas", "flammekueche", "tarte flambee"]],
  ["curry", ["curry", "dahl", "tikka", "massala", "korma"]],
  [
    "soup",
    ["soupe", "veloute", "potage", "bouillon", "gaspacho", "minestrone"],
  ],
  ["salad", ["salade", "taboule", "coleslaw"]],
  [
    "fruit",
    [
      "salade de fruits",
      "pomme",
      "pommes",
      "banane",
      "fruit",
      "fruits",
      "compote",
      "fraise",
      "fraises",
      "orange",
      "kiwi",
      "poire",
      "raisin",
      "mangue",
      "ananas",
      "clementine",
      "abricot",
      "peche",
    ],
  ],
  [
    "cake",
    [
      "crumble",
      "gateau",
      "cake",
      "brownie",
      "muffin",
      "muffins",
      "cookie",
      "cookies",
      "biscuit",
      "biscuits",
      "madeleine",
      "clafoutis",
      "tarte aux",
      "tarte tatin",
      "financier",
      "banana bread",
      "fondant",
    ],
  ],
  [
    "cream",
    [
      "mousse",
      "tiramisu",
      "creme",
      "flan",
      "panna cotta",
      "riz au lait",
      "semoule",
      "dessert",
      "chocolat",
      "liegeois",
    ],
  ],
  [
    "crepe",
    [
      "crepe",
      "crepes",
      "galette",
      "pancake",
      "pancakes",
      "pain perdu",
      "gaufre",
      "gaufres",
    ],
  ],
  [
    "porridge",
    [
      "porridge",
      "yaourt",
      "skyr",
      "fromage blanc",
      "granola",
      "muesli",
      "cereales",
      "overnight",
      "bowl cake",
      "chia",
    ],
  ],
  [
    "toast",
    [
      "toast",
      "toasts",
      "tartine",
      "tartines",
      "pain",
      "brioche",
      "croissant",
      "viennoiserie",
      "bruschetta",
    ],
  ],
  ["quiche", ["quiche", "tarte", "tourte", "feuillete"]],
  ["croque", ["croque", "sandwich", "panini", "club", "bagel", "hot dog"]],
  [
    "wrap",
    [
      "wrap",
      "wraps",
      "tacos",
      "fajitas",
      "burrito",
      "quesadilla",
      "kebab",
      "pita",
      "enchiladas",
    ],
  ],
  ["noodles", ["nouilles", "wok", "pad thai", "ramen", "udon", "yakisoba"]],
  [
    "pasta",
    [
      "pates",
      "spaghetti",
      "penne",
      "coquillettes",
      "tagliatelles",
      "tagliatelle",
      "carbonara",
      "bolognaise",
      "gnocchi",
      "ravioli",
      "macaroni",
      "fusilli",
      "linguine",
      "orzo",
    ],
  ],
  [
    "bowl",
    ["bowl", "poke", "buddha", "risotto", "riz", "paella", "sushi", "maki"],
  ],
  [
    "chili",
    [
      "chili",
      "lentilles",
      "pois chiches",
      "haricots rouges",
      "cassoulet",
      "falafel",
      "houmous",
    ],
  ],
  [
    "stew",
    [
      "mijote",
      "tajine",
      "blanquette",
      "bourguignon",
      "ragout",
      "daube",
      "pot-au-feu",
      "basquaise",
      "navarin",
      "couscous",
      "goulash",
      "boulettes",
      "chou farci",
    ],
  ],
  [
    "eggs",
    ["omelette", "oeuf", "oeufs", "shakshuka", "frittata", "brouillade"],
  ],
  [
    "fish",
    [
      "saumon",
      "cabillaud",
      "poisson",
      "thon",
      "truite",
      "colin",
      "merlu",
      "sardine",
      "sardines",
      "maquereau",
      "lieu",
      "dorade",
      "lotte",
      "bar",
      "sole",
      "papillote",
    ],
  ],
  [
    "shrimp",
    [
      "crevette",
      "crevettes",
      "moules",
      "gambas",
      "saint-jacques",
      "calamars",
      "fruits de mer",
    ],
  ],
  [
    "chicken",
    [
      "poulet",
      "dinde",
      "volaille",
      "canard",
      "nuggets",
      "escalope",
      "aiguillettes",
    ],
  ],
  [
    "steak",
    [
      "steak",
      "boeuf",
      "veau",
      "agneau",
      "porc",
      "cote",
      "filet mignon",
      "saucisse",
      "saucisses",
      "jambon",
      "roti",
      "entrecote",
      "merguez",
      "chipolatas",
    ],
  ],
  [
    "cheese",
    [
      "fromage",
      "camembert",
      "comte",
      "raclette",
      "brie",
      "chevre",
      "mozzarella",
      "feta",
      "burrata",
    ],
  ],
  [
    "veggies",
    [
      "ratatouille",
      "legumes",
      "poelee",
      "courgettes",
      "courgette",
      "brocoli",
      "haricots verts",
      "epinards",
      "champignons",
      "aubergine",
      "poivrons",
      "patate douce",
      "frites",
      "potatoes",
    ],
  ],
];

/** Which drawing each word names; on a word named twice, the first list wins. */
const VISUALS = new Map<string, DishVisual>();
for (const [visual, words] of WORDS) {
  for (const word of words) if (!VISUALS.has(word)) VISUALS.set(word, visual);
}

const longestFirst = Order.mapInput(Order.flip(Order.Number), Str.length);

/**
 * Every word in one pattern, longest first: a regex returns the leftmost
 * match, and at one place the first alternative that fits, so the longer word.
 */
const PATTERN = new RegExp(
  `(^|[^a-z])(${Arr.join(
    Arr.sort(VISUALS.keys(), longestFirst),
    "|"
  )})(?=$|[^a-z])`
);

/**
 * The drawing for a dish, read from its title as it is written: the first
 * word that names a dish wins, the longer one on a tie, so "gratin de
 * coquillettes" is a gratin and "chocolat chaud" a drink. Without one, the
 * moment decides. The moment is optional and a string like the title, so no
 * pipeable form could tell the two apart: the rest parameter keeps the call
 * as it is.
 */
export function dishVisual(
  title: string,
  ...[mealType]: [mealType?: MealType]
): DishVisual {
  const text = pipe(
    Str.toLowerCase(title),
    Str.normalize("NFD"),
    Str.replace(/[̀-ͯ]/g, ""),
    Str.replace(/œ/g, "oe")
  );

  const named = VISUALS.get(PATTERN.exec(text)?.[2] ?? "");

  if (named !== undefined) {
    return named;
  }

  return mealType === "breakfast"
    ? "toast"
    : mealType === "snack"
      ? "fruit"
      : "plate";
}
