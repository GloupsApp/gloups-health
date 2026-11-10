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

/**
 * First match wins, so the specific comes before the general: "lait de coco"
 * is grocery before "lait" is dairy, "épinards surgelés" frozen before
 * "épinards" is produce. Words match whole, accents off, give or take the
 * endings of a plural or a feminine: "sel" is not "selle", "bar" not "barre".
 *
 * Each French list is followed by its English one, so a list written in
 * either language walks the same aisles: "coconut milk" is grocery before
 * "milk" is dairy. English plurals in "-ies" are spelt out, the rule only
 * knows endings added to a word.
 */
const WORDS: [Aisle, string[]][] = [
  ['frozen', ['surgele', 'congele', 'glace', 'sorbet', 'poelee']],
  ['frozen', ['frozen', 'ice cream', 'ice', 'ice lolly', 'popsicle']],
  ['fish', ['saint jacques']],
  ['produce', ['lamb s lettuce', 'sugar snap', 'oyster mushroom']],
  ['grocery', ['lait de coco', 'creme de coco', 'boite', 'conserve', 'bocal', 'concentre de tomate', 'coulis', 'pulpe de tomate', 'tomates pelees', 'tomate concassee', 'lentille', 'pois chiche', 'haricots rouges', 'haricots blancs', 'flageolet', 'feve', 'pates', 'spaghetti', 'penne', 'tagliatelle', 'fusilli', 'lasagne', 'nouille', 'riz', 'semoule', 'quinoa', 'boulgour', 'couscous', 'polenta', 'farine', 'maizena', 'fecule', 'huile', 'vinaigre', 'moutarde', 'mayonnaise', 'ketchup', 'sauce', 'bouillon', 'epice', 'curry', 'cumin', 'paprika', 'curcuma', 'cannelle', 'muscade', 'herbes de provence', 'origan', 'thym seche', 'sel', 'poivre', 'olive', 'cornichon', 'capre', 'thon', 'sardine', 'maquereau', 'miso', 'tahin', 'levure', 'bicarbonate', 'chapelure', 'noix de coco rapee', 'lait vegetal', 'boisson vegetale', 'tofu', 'tempeh', 'seitan', 'amande', 'noix', 'noisette', 'cajou', 'pistache', 'graine', 'flocon', 'avoine', 'muesli', 'granola']],
  ['grocery', ['coconut milk', 'coconut cream', 'canned', 'tinned', 'tomato paste', 'tomato puree', 'passata', 'chopped tomatoes', 'peeled tomatoes', 'lentil', 'chickpea', 'kidney beans', 'black beans', 'white beans', 'cannellini', 'baked beans', 'broad bean', 'pasta', 'macaroni', 'noodle', 'rice', 'semolina', 'bulgur', 'flour', 'cornstarch', 'cornflour', 'oil', 'vinegar', 'mustard', 'stock', 'broth', 'spice', 'turmeric', 'cinnamon', 'nutmeg', 'oregano', 'dried thyme', 'dried herbs', 'salt', 'black pepper', 'ground pepper', 'peppercorn', 'pickle', 'gherkin', 'caper', 'tuna', 'mackerel', 'tahini', 'yeast', 'baking soda', 'baking powder', 'breadcrumbs', 'bread crumbs', 'desiccated coconut', 'shredded coconut', 'plant milk', 'oat milk', 'almond milk', 'soy milk', 'soya milk', 'rice milk', 'almond', 'walnut', 'hazelnut', 'cashew', 'pistachio', 'peanut', 'nut', 'seed', 'flake', 'oat', 'porridge', 'butter beans', 'chili powder', 'chilli powder', 'garlic powder', 'onion powder']],
  ['sweet', ['sucre', 'miel', 'confiture', 'chocolat', 'cacao', 'biscuit', 'gateau', 'compote', 'sirop', 'vanille', 'cafe', 'the', 'tisane', 'cereales', 'pate a tartiner', 'fruits secs', 'raisins secs', 'datte', 'pruneau', 'abricot sec']],
  ['sweet', ['sugar', 'honey', 'jam', 'marmalade', 'cocoa', 'cookie', 'cake', 'syrup', 'vanilla', 'coffee', 'tea', 'herbal tea', 'cereal', 'cereal bar', 'snack bar', 'protein bar', 'chocolate spread', 'dried fruit', 'date', 'prune', 'dried apricot', 'candy', 'candies', 'sweets']],
  ['bakery', ['pain', 'baguette', 'brioche', 'croissant', 'tortilla', 'wrap', 'pita', 'biscotte', 'naan', 'bagel']],
  ['bakery', ['bread', 'loaf', 'loaves', 'sourdough', 'wholemeal bread', 'crispbread', 'rusk', 'bun', 'muffin']],
  ['deli', ['jambon', 'lardon', 'bacon', 'saucisson', 'chorizo', 'rillette', 'pate de campagne', 'terrine', 'knack', 'saucisse de strasbourg', 'blanc de poulet tranche', 'houmous', 'taboule', 'surimi', 'gnocchi', 'pate feuilletee', 'pate brisee', 'pate a pizza', 'ravioli', 'tortellini']],
  ['deli', ['ham', 'salami', 'prosciutto', 'pepperoni', 'pate', 'cold cuts', 'frankfurter', 'hot dog', 'sliced chicken', 'sliced turkey', 'hummus', 'tabbouleh', 'crab sticks', 'puff pastry', 'shortcrust pastry', 'pizza dough', 'pie crust']],
  ['fish', ['poisson', 'saumon', 'cabillaud', 'colin', 'lieu', 'merlu', 'truite', 'dorade', 'bar', 'crevette', 'moule', 'calamar', 'crabe', 'filet de poisson', 'fruits de mer']],
  ['fish', ['fish', 'salmon', 'cod', 'pollock', 'hake', 'haddock', 'trout', 'sea bream', 'sea bass', 'tilapia', 'shrimp', 'prawn', 'mussel', 'squid', 'calamari', 'crab', 'lobster', 'oyster', 'scallop', 'fish fillet', 'seafood']],
  ['meat', ['poulet', 'dinde', 'canard', 'boeuf', 'veau', 'porc', 'agneau', 'steak', 'hache', 'escalope', 'cuisse', 'filet mignon', 'roti', 'cote', 'saucisse', 'merguez', 'chipolata', 'viande', 'volaille']],
  ['meat', ['chicken', 'turkey', 'duck', 'beef', 'veal', 'pork', 'lamb', 'minced', 'ground beef', 'ground meat', 'cutlet', 'thigh', 'drumstick', 'roast', 'chop', 'sausage', 'meat', 'poultry']],
  ['dairy', ['oeuf', 'lait', 'beurre', 'creme', 'yaourt', 'yogourt', 'skyr', 'fromage blanc', 'faisselle', 'petit suisse', 'fromage', 'emmental', 'comte', 'gruyere', 'parmesan', 'mozzarella', 'feta', 'chevre', 'ricotta', 'mascarpone', 'cheddar', 'raclette', 'reblochon', 'camembert', 'brie', 'roquefort', 'kefir', 'dessert lacte']],
  ['dairy', ['egg', 'milk', 'butter', 'cream', 'yogurt', 'yoghurt', 'cottage cheese', 'cream cheese', 'quark', 'cheese', 'goat cheese', 'sour cream', 'custard']],
  ['drinks', ['eau', 'jus', 'soda', 'limonade', 'biere', 'vin', 'cidre', 'boisson', 'sirop de', 'cola']],
  ['drinks', ['water', 'juice', 'lemonade', 'beer', 'wine', 'cider', 'drink', 'kombucha']],
  ['produce', ['pomme', 'poire', 'banane', 'orange', 'citron', 'clementine', 'mandarine', 'pamplemousse', 'kiwi', 'raisin', 'fraise', 'framboise', 'myrtille', 'mure', 'cerise', 'peche', 'nectarine', 'abricot', 'prune', 'melon', 'pasteque', 'ananas', 'mangue', 'avocat', 'grenade', 'figue', 'fruit', 'tomate', 'carotte', 'courgette', 'aubergine', 'poivron', 'concombre', 'salade', 'laitue', 'roquette', 'mache', 'epinard', 'chou', 'brocoli', 'haricot', 'petits pois', 'poireau', 'oignon', 'echalote', 'ail', 'gingembre', 'pomme de terre', 'patate', 'courge', 'potiron', 'butternut', 'potimarron', 'navet', 'radis', 'betterave', 'celeri', 'fenouil', 'artichaut', 'asperge', 'champignon', 'mais', 'endive', 'blette', 'panais', 'legume', 'persil', 'coriandre', 'basilic', 'menthe', 'ciboulette', 'aneth', 'thym', 'romarin', 'herbe', 'citronnelle', 'piment', 'germe', 'pousse']],
  ['produce', ['apple', 'pear', 'banana', 'lemon', 'lime', 'mandarin', 'grapefruit', 'grape', 'strawberry', 'strawberries', 'raspberry', 'raspberries', 'blueberry', 'blueberries', 'blackberry', 'blackberries', 'cherry', 'cherries', 'berry', 'berries', 'peach', 'apricot', 'plum', 'watermelon', 'pineapple', 'mango', 'avocado', 'pomegranate', 'fig', 'tomato', 'carrot', 'zucchini', 'eggplant', 'bell pepper', 'pepper', 'cucumber', 'lettuce', 'rocket', 'arugula', 'salad', 'spinach', 'cabbage', 'broccoli', 'cauliflower', 'kale', 'bean', 'pea', 'leek', 'onion', 'shallot', 'garlic', 'ginger', 'potato', 'sweet potato', 'squash', 'pumpkin', 'turnip', 'radish', 'beetroot', 'beet', 'celery', 'celeriac', 'fennel', 'artichoke', 'asparagus', 'mushroom', 'corn', 'sweetcorn', 'chard', 'parsnip', 'vegetable', 'parsley', 'coriander', 'cilantro', 'basil', 'mint', 'chive', 'dill', 'thyme', 'rosemary', 'herb', 'lemongrass', 'chili', 'chilli', 'chilies', 'chillies', 'sprout', 'scallion']],
  ['household', ['papier', 'essuie', 'sac', 'film', 'aluminium', 'liquide vaisselle', 'lessive', 'eponge', 'savon', 'shampoing', 'dentifrice', 'mouchoir', 'boite hermetique', 'tupperware']],
  ['household', ['paper', 'paper towel', 'kitchen roll', 'toilet paper', 'bag', 'bin bag', 'cling film', 'foil', 'aluminum', 'dish soap', 'washing up liquid', 'dishwasher tablet', 'detergent', 'laundry', 'sponge', 'soap', 'shampoo', 'toothpaste', 'tissue', 'food container']],
];

export function normalise(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

const RULES = WORDS.map(
  ([aisle, words]) => [aisle, new RegExp(` (?:${words.join('|')})(?:e|s|es|x)? `)] as const,
);

export function aisleFor(name: string): Aisle {
  const text = normalise(name);
  for (const [aisle, pattern] of RULES) {
    if (pattern.test(text)) return aisle;
  }
  return 'other';
}

/**
 * Whether a line is something kept at home: "riz" covers "riz basmati", the
 * pantry word has to start one of the line's words, accents and case aside.
 */
export function inPantry(name: string, pantry: string[]): boolean {
  const text = normalise(name);
  return pantry.some((entry) => {
    const word = normalise(entry).trim();
    return word.length > 0 && text.includes(` ${word}`);
  });
}
