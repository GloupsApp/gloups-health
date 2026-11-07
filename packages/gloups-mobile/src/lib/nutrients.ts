import type { NutrientFinding, NutrientKey } from '@gloups/contracts';
import type { Product } from '@/store/product';

export interface Row {
  key: string;
  icon: string;
  title: string;
  detail: string;
  level: string;
  tone: 'good' | 'watch' | 'bad';
  /** Nutrient rows open their own page; the derived ones have nothing more to say. */
  nutrient: NutrientKey | null;
}

export const NUTRIENT_ICON: Record<NutrientKey, string> = {
  energy: 'M13 3 5 14h6l-1 7 8-11h-6z',
  sugars: 'M7 8h10l-1.5 11h-7zM9 8V6h6v2',
  saturatedFat: 'M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z',
  fat: 'M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z',
  salt: 'M9 9h6l1 11H8zM10 9V6h4v3',
  fiber: 'M12 21c0-6 3-9 8-10-1 6-4 9-8 10zM12 21c0-6-3-9-8-10 1 6 4 9 8 10z',
  protein: 'M6 9a3 3 0 0 1 3-3h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6a3 3 0 0 0 3-3',
};

export const NUTRIENT_LABEL: Record<NutrientKey, string> = {
  energy: 'Calories',
  sugars: 'Sucres',
  saturatedFat: 'Gras saturés',
  fat: 'Matières grasses',
  salt: 'Sel',
  fiber: 'Fibres',
  protein: 'Protéines',
};

export const NUTRIENT_WHAT: Record<NutrientKey, string> = {
  energy:
    "L'énergie que le produit apporte. Ce n'est ni bon ni mauvais en soi\u00a0: c'est ce que ton objectif du jour compte.",
  sugars:
    "Les sucres, ajoutés comme naturels. Ils passent vite dans le sang, calent peu, et l'OMS recommande de rester sous 50\u00a0g par jour, idéalement 25\u00a0g.",
  saturatedFat:
    "La part de gras qui pèse le plus sur le cholestérol. On conseille de ne pas dépasser un tiers des matières grasses de la journée.",
  fat: "Les matières grasses au total. Nécessaires aux hormones et à l'absorption de plusieurs vitamines, mais deux fois plus caloriques que le sucre à poids égal.",
  salt: "Le sel fait monter la tension. L'OMS recommande moins de 5\u00a0g par jour, et la plupart des gens en mangent le double sans le savoir.",
  fiber:
    'Les fibres nourrissent le microbiote, ralentissent la digestion et coupent la faim. Le repère est de 30\u00a0g par jour.',
  protein:
    'Les protéines réparent le muscle et calent. Un produit en est riche quand elles pèsent un cinquième de son énergie.',
};

/** Where the two official marks sit, so a level can be checked rather than believed. */
export const NUTRIENT_SCALE: Record<NutrientKey, { low: number; high: number; unit: string }> = {
  energy: { low: 100, high: 400, unit: 'kcal' },
  sugars: { low: 5, high: 22.5, unit: 'g' },
  saturatedFat: { low: 1.5, high: 5, unit: 'g' },
  fat: { low: 3, high: 17.5, unit: 'g' },
  salt: { low: 0.3, high: 1.5, unit: 'g' },
  fiber: { low: 3, high: 6, unit: 'g' },
  protein: { low: 12, high: 20, unit: "% de l'énergie" },
};

const LEVEL_WORD: Record<string, string> = {
  high: 'ÉLEVÉ',
  moderate: 'MOYEN',
  low: 'FAIBLE',
};

/** NOVA groups 1 to 4, in plain words. */
const NOVA_LABEL = ['Brut ou peu transformé', 'Ingrédient de cuisine', 'Transformé', 'Ultra-transformé'];

function formatValue(finding: NutrientFinding): string {
  const unit = finding.key === 'energy' ? 'kcal' : 'g';
  const rounded = Math.round(finding.value * 10) / 10;
  return `${String(rounded).replace('.', ',')} ${unit} pour 100\u00a0g`;
}

/**
 * What the EFSA says of the additives. An additive whose verdict could not be
 * read is never counted as clear: until every one is read, the row only says
 * what is known and that the rest is unchecked.
 */
function additiveRow(facts: Product['additiveFacts']): Row {
  const flagged = facts.filter((one) => one.risk === 'high' || one.risk === 'moderate');
  const unread = facts.filter((one) => one.risk === 'unread');
  const plural = (count: number) => (count > 1 ? 's' : '');
  const named = `${flagged.map((one) => one.code.toUpperCase()).join(', ')} signalé${plural(flagged.length)} par l'EFSA`;

  const unchecked = `${unread.length} non vérifié${plural(unread.length)}`;

  let detail = "Aucun signalé par l'EFSA";
  if (flagged.length > 0) detail = unread.length > 0 ? `${named}, ${unchecked}` : named;
  else if (unread.length === facts.length) detail = `Non vérifié${plural(facts.length)} auprès de l'EFSA`;
  else if (unread.length > 0) detail = `Aucun signalé par l'EFSA, ${unchecked}`;

  return {
    key: 'additives',
    icon: 'M7 7h10v10H7zM10 4v3M14 4v3M10 17v3M14 17v3',
    title: facts.length === 1 ? 'Un additif' : `${facts.length} additifs`,
    detail,
    level: flagged.length > 0 ? 'À SURVEILLER' : unread.length > 0 ? 'NON VÉRIFIÉ' : 'SANS ALERTE',
    tone: flagged.length > 0 ? 'bad' : unread.length > 0 ? 'watch' : 'good',
    nutrient: null,
  };
}

/**
 * Every reason to like or avoid this product, in one list: the nutrients the
 * label declares, how far it is from the kitchen, its additives and its label.
 */
export function productRows(product: Product): Row[] {
  const rows: Row[] = product.nutrients.map((finding) => ({
    key: finding.key,
    icon: NUTRIENT_ICON[finding.key],
    title: NUTRIENT_LABEL[finding.key],
    detail: formatValue(finding),
    level: finding.key === 'fiber' || finding.key === 'protein'
      ? finding.level === 'high' ? 'RICHE' : 'SOURCE'
      : LEVEL_WORD[finding.level],
    tone: finding.tone,
    nutrient: finding.key,
  }));

  if (product.novaGroup !== null) {
    rows.push({
      key: 'nova',
      icon: 'M4 7h16M4 12h16M4 17h16',
      title: 'Transformation',
      detail: `${NOVA_LABEL[product.novaGroup - 1] ?? 'Transformé'} (NOVA ${product.novaGroup} sur 4)`,
      level: `NOVA ${product.novaGroup}`,
      tone: product.novaGroup >= 4 ? 'watch' : product.novaGroup === 3 ? 'watch' : 'good',
      nutrient: null,
    });
  }

  if (product.additiveFacts.length > 0) rows.push(additiveRow(product.additiveFacts));

  if (product.organic) {
    rows.push({
      key: 'organic',
      icon: 'M12 20c-4-6 0-13 8-15 0 9-3 14-8 15zM12 20c0-3-1-5-4-6',
      title: 'Bio',
      detail: 'Certifié par un label officiel',
      level: 'BIO',
      tone: 'good',
      nutrient: null,
    });
  }

  return rows;
}
