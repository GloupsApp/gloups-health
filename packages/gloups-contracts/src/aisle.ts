import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Str from 'effect/String';

/** Store aisles, in the order a French supermarket walks them. */
export const AISLES = [
  'produce',
  'bakery',
  'meat',
  'deli',
  'fish',
  'dairy',
  'grocery',
  'sweet',
  'frozen',
  'drinks',
  'household',
  'other',
] as const;

export type Aisle = (typeof AISLES)[number];

/** The languages a shopping line can be written in. */
export type AisleLanguage = 'en' | 'fr';

/**
 * First match wins, so the specific comes before the general: "lait de coco"
 * is grocery before "lait" is dairy, "épinards surgelés" frozen before
 * "épinards" is produce. Words match whole, accents off, give or take the
 * endings of a plural or a feminine: "sel" is not "selle", "bar" not "barre".
 *
 * Each French list is followed by its English one, so an English list walks
 * the same aisles: "coconut milk" is grocery before "milk" is dairy. English
 * plurals in "-ies" are spelt out, the rule only knows endings added to a
 * word. A French list reads the French words alone: folded, too many English
 * words are French ones, "pate" in "fromage à pâte molle", "beef" in
 * "corned-beef". An English list also reads the French words, for a line
 * written before the language changed.
 */
const WORDS: [Aisle, AisleLanguage, string[]][] = [
  ['frozen', 'fr', ['surgele', 'congele', 'glace', 'sorbet', 'poelee']],
  ['frozen', 'en', ['frozen', 'ice cream', 'ice', 'ice lolly', 'popsicle']],
  ['fish', 'fr', ['saint jacques']],
  ['produce', 'en', ['lamb s lettuce', 'sugar snap', 'oyster mushroom']],
  ['grocery', 'fr', ['lait de coco', 'creme de coco', 'boite', 'conserve', 'bocal', 'concentre de tomate', 'coulis', 'pulpe de tomate', 'tomates pelees', 'tomate concassee', 'lentille', 'pois chiche', 'haricots rouges', 'haricots blancs', 'flageolet', 'feve', 'pates', 'spaghetti', 'penne', 'tagliatelle', 'fusilli', 'lasagne', 'nouille', 'riz', 'semoule', 'quinoa', 'boulgour', 'couscous', 'polenta', 'farine', 'maizena', 'fecule', 'huile', 'vinaigre', 'moutarde', 'mayonnaise', 'ketchup', 'sauce', 'bouillon', 'epice', 'curry', 'cumin', 'paprika', 'curcuma', 'cannelle', 'muscade', 'herbes de provence', 'origan', 'thym seche', 'sel', 'poivre', 'olive', 'cornichon', 'capre', 'thon', 'sardine', 'maquereau', 'miso', 'tahin', 'levure', 'bicarbonate', 'chapelure', 'noix de coco rapee', 'lait vegetal', 'boisson vegetale', 'tofu', 'tempeh', 'seitan', 'amande', 'noix', 'noisette', 'cajou', 'pistache', 'graine', 'flocon', 'avoine', 'muesli', 'granola']],
  ['grocery', 'en', ['coconut milk', 'coconut cream', 'canned', 'tinned', 'tomato paste', 'tomato puree', 'passata', 'chopped tomatoes', 'peeled tomatoes', 'lentil', 'chickpea', 'kidney beans', 'black beans', 'white beans', 'cannellini', 'baked beans', 'broad bean', 'pasta', 'macaroni', 'noodle', 'rice', 'semolina', 'bulgur', 'flour', 'cornstarch', 'cornflour', 'oil', 'vinegar', 'mustard', 'stock', 'broth', 'spice', 'turmeric', 'cinnamon', 'nutmeg', 'oregano', 'dried thyme', 'dried herbs', 'salt', 'black pepper', 'ground pepper', 'peppercorn', 'pickle', 'gherkin', 'caper', 'tuna', 'mackerel', 'tahini', 'yeast', 'baking soda', 'baking powder', 'breadcrumbs', 'bread crumbs', 'desiccated coconut', 'shredded coconut', 'plant milk', 'oat milk', 'almond milk', 'soy milk', 'soya milk', 'rice milk', 'almond', 'walnut', 'hazelnut', 'cashew', 'pistachio', 'peanut', 'nut', 'seed', 'flake', 'oat', 'porridge', 'butter beans', 'chili powder', 'chilli powder', 'garlic powder', 'onion powder']],
  ['sweet', 'fr', ['sucre', 'miel', 'confiture', 'chocolat', 'cacao', 'biscuit', 'gateau', 'compote', 'sirop', 'vanille', 'cafe', 'the', 'tisane', 'cereales', 'pate a tartiner', 'fruits secs', 'raisins secs', 'datte', 'pruneau', 'abricot sec']],
  ['sweet', 'en', ['sugar', 'honey', 'jam', 'marmalade', 'cocoa', 'cookie', 'cake', 'syrup', 'vanilla', 'coffee', 'tea', 'herbal tea', 'cereal', 'cereal bar', 'snack bar', 'protein bar', 'chocolate spread', 'dried fruit', 'date', 'dried apricot', 'candy', 'candies', 'sweets']],
  ['bakery', 'fr', ['pain', 'baguette', 'brioche', 'croissant', 'tortilla', 'wrap', 'pita', 'biscotte', 'naan', 'bagel']],
  ['bakery', 'en', ['bread', 'loaf', 'loaves', 'sourdough', 'wholemeal bread', 'crispbread', 'rusk', 'bun', 'muffin']],
  ['deli', 'fr', ['jambon', 'lardon', 'bacon', 'saucisson', 'chorizo', 'rillette', 'pate de campagne', 'terrine', 'knack', 'saucisse de strasbourg', 'blanc de poulet tranche', 'houmous', 'taboule', 'surimi', 'gnocchi', 'pate feuilletee', 'pate brisee', 'pate a pizza', 'ravioli', 'tortellini']],
  ['deli', 'en', ['ham', 'salami', 'prosciutto', 'pepperoni', 'cold cuts', 'frankfurter', 'hot dog', 'sliced chicken', 'sliced turkey', 'hummus', 'tabbouleh', 'crab sticks', 'puff pastry', 'shortcrust pastry', 'pizza dough', 'pie crust']],
  ['fish', 'fr', ['poisson', 'saumon', 'cabillaud', 'colin', 'lieu', 'merlu', 'truite', 'dorade', 'bar', 'crevette', 'moule', 'calamar', 'crabe', 'filet de poisson', 'fruits de mer']],
  ['fish', 'en', ['fish', 'salmon', 'cod', 'pollock', 'hake', 'haddock', 'trout', 'sea bream', 'sea bass', 'tilapia', 'shrimp', 'prawn', 'mussel', 'squid', 'calamari', 'crab', 'lobster', 'oyster', 'scallop', 'fish fillet', 'seafood']],
  ['meat', 'fr', ['poulet', 'dinde', 'canard', 'boeuf', 'veau', 'porc', 'agneau', 'steak', 'hache', 'escalope', 'cuisse', 'filet mignon', 'roti', 'cote', 'saucisse', 'merguez', 'chipolata', 'viande', 'volaille']],
  ['meat', 'en', ['chicken', 'turkey', 'duck', 'beef', 'veal', 'pork', 'lamb', 'minced', 'ground beef', 'ground meat', 'cutlet', 'thigh', 'drumstick', 'roast', 'chop', 'sausage', 'meat', 'poultry']],
  ['dairy', 'fr', ['oeuf', 'lait', 'beurre', 'creme', 'yaourt', 'yogourt', 'skyr', 'fromage blanc', 'faisselle', 'petit suisse', 'fromage', 'emmental', 'comte', 'gruyere', 'parmesan', 'mozzarella', 'feta', 'chevre', 'ricotta', 'mascarpone', 'cheddar', 'raclette', 'reblochon', 'camembert', 'brie', 'roquefort', 'kefir', 'dessert lacte']],
  ['dairy', 'en', ['egg', 'milk', 'butter', 'cream', 'yogurt', 'yoghurt', 'cottage cheese', 'cream cheese', 'quark', 'cheese', 'goat cheese', 'sour cream', 'custard']],
  ['drinks', 'fr', ['eau', 'jus', 'soda', 'limonade', 'biere', 'vin', 'cidre', 'boisson', 'sirop de', 'cola']],
  ['drinks', 'en', ['water', 'juice', 'lemonade', 'beer', 'wine', 'cider', 'drink', 'kombucha']],
  ['produce', 'fr', ['pomme', 'poire', 'banane', 'orange', 'citron', 'clementine', 'mandarine', 'pamplemousse', 'kiwi', 'raisin', 'fraise', 'framboise', 'myrtille', 'mure', 'cerise', 'peche', 'nectarine', 'abricot', 'prune', 'melon', 'pasteque', 'ananas', 'mangue', 'avocat', 'grenade', 'figue', 'fruit', 'tomate', 'carotte', 'courgette', 'aubergine', 'poivron', 'concombre', 'salade', 'laitue', 'roquette', 'mache', 'epinard', 'chou', 'brocoli', 'haricot', 'petits pois', 'poireau', 'oignon', 'echalote', 'ail', 'gingembre', 'pomme de terre', 'patate', 'courge', 'potiron', 'butternut', 'potimarron', 'navet', 'radis', 'betterave', 'celeri', 'fenouil', 'artichaut', 'asperge', 'champignon', 'mais', 'endive', 'blette', 'panais', 'legume', 'persil', 'coriandre', 'basilic', 'menthe', 'ciboulette', 'aneth', 'thym', 'romarin', 'herbe', 'citronnelle', 'piment', 'germe', 'pousse']],
  ['produce', 'en', ['apple', 'pear', 'banana', 'lemon', 'lime', 'mandarin', 'grapefruit', 'grape', 'strawberry', 'strawberries', 'raspberry', 'raspberries', 'blueberry', 'blueberries', 'blackberry', 'blackberries', 'cherry', 'cherries', 'berry', 'berries', 'peach', 'apricot', 'plum', 'watermelon', 'pineapple', 'mango', 'avocado', 'pomegranate', 'fig', 'tomato', 'carrot', 'zucchini', 'eggplant', 'bell pepper', 'pepper', 'cucumber', 'lettuce', 'rocket', 'arugula', 'salad', 'spinach', 'cabbage', 'broccoli', 'cauliflower', 'kale', 'bean', 'pea', 'leek', 'onion', 'shallot', 'garlic', 'ginger', 'potato', 'sweet potato', 'squash', 'pumpkin', 'turnip', 'radish', 'beetroot', 'beet', 'celery', 'celeriac', 'fennel', 'artichoke', 'asparagus', 'mushroom', 'corn', 'sweetcorn', 'chard', 'parsnip', 'vegetable', 'parsley', 'coriander', 'cilantro', 'basil', 'mint', 'chive', 'dill', 'thyme', 'rosemary', 'herb', 'lemongrass', 'chili', 'chilli', 'chilies', 'chillies', 'sprout', 'scallion']],
  ['household', 'fr', ['papier', 'essuie', 'sac', 'film', 'aluminium', 'liquide vaisselle', 'lessive', 'eponge', 'savon', 'shampoing', 'dentifrice', 'mouchoir', 'boite hermetique', 'tupperware']],
  ['household', 'en', ['paper', 'paper towel', 'kitchen roll', 'toilet paper', 'bag', 'bin bag', 'cling film', 'foil', 'aluminum', 'dish soap', 'washing up liquid', 'dishwasher tablet', 'detergent', 'laundry', 'sponge', 'soap', 'shampoo', 'toothpaste', 'tissue', 'food container']],
];

export function normalise(text: string): string {
  return ` ${pipe(
    Str.toLowerCase(text),
    Str.normalize('NFD'),
    Str.replace(/[̀-ͯ]/g, ''),
    Str.replace(/œ/g, 'oe'),
    Str.replace(/[^a-z0-9 ]/g, ' '),
    Str.replace(/\s+/g, ' '),
    Str.trim,
  )} `;
}

function rules(rows: typeof WORDS) {
  return Arr.map(
    rows,
    ([aisle, , words]) => [aisle, new RegExp(` (?:${Arr.join(words, '|')})(?:e|s|es|x)? `)] as const,
  );
}

const RULES: Record<AisleLanguage, ReturnType<typeof rules>> = {
  fr: rules(Arr.filter(WORDS, ([, language]) => language === 'fr')),
  en: rules(WORDS),
};

/**
 * The aisle of a shopping line, read in the language it was written in. The
 * language is optional and a string like the name, so no pipeable form could
 * tell the two apart: the rest parameter keeps the call as it is.
 */
export function aisleFor(name: string, ...[language = 'fr']: [language?: AisleLanguage]): Aisle {
  const text = normalise(name);
  for (const [aisle, pattern] of RULES[language]) {
    if (pattern.test(text)) return aisle;
  }
  return 'other';
}

/**
 * Whether a line is something kept at home: "riz" covers "riz basmati", the
 * pantry word has to start one of the line's words, accents and case aside.
 */
export const inPantry: {
  (pantry: string[]): (name: string) => boolean;
  (name: string, pantry: string[]): boolean;
} = dual(2, (name: string, pantry: string[]): boolean => {
  const text = normalise(name);
  return Arr.some(pantry, (entry) => {
    const word = Str.trim(normalise(entry));
    return word.length > 0 && Str.includes(text, ` ${word}`);
  });
});
