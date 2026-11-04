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
 */
const WORDS: [Aisle, string[]][] = [
  ['frozen', ['surgele', 'congele', 'glace', 'sorbet', 'poelee']],
  ['fish', ['saint jacques']],
  ['grocery', ['lait de coco', 'creme de coco', 'boite', 'conserve', 'bocal', 'concentre de tomate', 'coulis', 'pulpe de tomate', 'tomates pelees', 'tomate concassee', 'lentille', 'pois chiche', 'haricots rouges', 'haricots blancs', 'flageolet', 'feve', 'pates', 'spaghetti', 'penne', 'tagliatelle', 'fusilli', 'lasagne', 'nouille', 'riz', 'semoule', 'quinoa', 'boulgour', 'couscous', 'polenta', 'farine', 'maizena', 'fecule', 'huile', 'vinaigre', 'moutarde', 'mayonnaise', 'ketchup', 'sauce', 'bouillon', 'epice', 'curry', 'cumin', 'paprika', 'curcuma', 'cannelle', 'muscade', 'herbes de provence', 'origan', 'thym seche', 'sel', 'poivre', 'olive', 'cornichon', 'capre', 'thon', 'sardine', 'maquereau', 'miso', 'tahin', 'levure', 'bicarbonate', 'chapelure', 'noix de coco rapee', 'lait vegetal', 'boisson vegetale', 'tofu', 'tempeh', 'seitan', 'amande', 'noix', 'noisette', 'cajou', 'pistache', 'graine', 'flocon', 'avoine', 'muesli', 'granola']],
  ['sweet', ['sucre', 'miel', 'confiture', 'chocolat', 'cacao', 'biscuit', 'gateau', 'compote', 'sirop', 'vanille', 'cafe', 'the', 'tisane', 'cereales', 'pate a tartiner', 'fruits secs', 'raisins secs', 'datte', 'pruneau', 'abricot sec']],
  ['bakery', ['pain', 'baguette', 'brioche', 'croissant', 'tortilla', 'wrap', 'pita', 'biscotte', 'naan', 'bagel']],
  ['deli', ['jambon', 'lardon', 'bacon', 'saucisson', 'chorizo', 'rillette', 'pate de campagne', 'terrine', 'knack', 'saucisse de strasbourg', 'blanc de poulet tranche', 'houmous', 'taboule', 'surimi', 'gnocchi', 'pate feuilletee', 'pate brisee', 'pate a pizza', 'ravioli', 'tortellini']],
  ['fish', ['poisson', 'saumon', 'cabillaud', 'colin', 'lieu', 'merlu', 'truite', 'dorade', 'bar', 'crevette', 'moule', 'calamar', 'crabe', 'filet de poisson', 'fruits de mer']],
  ['meat', ['poulet', 'dinde', 'canard', 'boeuf', 'veau', 'porc', 'agneau', 'steak', 'hache', 'escalope', 'cuisse', 'filet mignon', 'roti', 'cote', 'saucisse', 'merguez', 'chipolata', 'viande', 'volaille']],
  ['dairy', ['oeuf', 'lait', 'beurre', 'creme', 'yaourt', 'yogourt', 'skyr', 'fromage blanc', 'faisselle', 'petit suisse', 'fromage', 'emmental', 'comte', 'gruyere', 'parmesan', 'mozzarella', 'feta', 'chevre', 'ricotta', 'mascarpone', 'cheddar', 'raclette', 'reblochon', 'camembert', 'brie', 'roquefort', 'kefir', 'dessert lacte']],
  ['drinks', ['eau', 'jus', 'soda', 'limonade', 'biere', 'vin', 'cidre', 'boisson', 'sirop de', 'cola']],
  ['produce', ['pomme', 'poire', 'banane', 'orange', 'citron', 'clementine', 'mandarine', 'pamplemousse', 'kiwi', 'raisin', 'fraise', 'framboise', 'myrtille', 'mure', 'cerise', 'peche', 'nectarine', 'abricot', 'prune', 'melon', 'pasteque', 'ananas', 'mangue', 'avocat', 'grenade', 'figue', 'fruit', 'tomate', 'carotte', 'courgette', 'aubergine', 'poivron', 'concombre', 'salade', 'laitue', 'roquette', 'mache', 'epinard', 'chou', 'brocoli', 'haricot', 'petits pois', 'poireau', 'oignon', 'echalote', 'ail', 'gingembre', 'pomme de terre', 'patate', 'courge', 'potiron', 'butternut', 'potimarron', 'navet', 'radis', 'betterave', 'celeri', 'fenouil', 'artichaut', 'asperge', 'champignon', 'mais', 'endive', 'blette', 'panais', 'legume', 'persil', 'coriandre', 'basilic', 'menthe', 'ciboulette', 'aneth', 'thym', 'romarin', 'herbe', 'citronnelle', 'piment', 'germe', 'pousse']],
  ['household', ['papier', 'essuie', 'sac', 'film', 'aluminium', 'liquide vaisselle', 'lessive', 'eponge', 'savon', 'shampoing', 'dentifrice', 'mouchoir', 'boite hermetique', 'tupperware']],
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
