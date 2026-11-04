/**
 * The key is deliberately the same word everywhere: the theme colour, the day
 * summary field and, suffixed with G, the gram field on a meal and an item.
 */
export type MacroKey = 'protein' | 'carb' | 'fat' | 'fiber';

export interface Macro {
  key: MacroKey;
  /** Fits four to a row on the smallest phone. */
  short: string;
  label: string;
  what: string;
  where: string;
  /** Null for fibre: only part of it is absorbed, so no honest figure exists. */
  kcalPerG: number | null;
}

export const MACROS: readonly Macro[] = [
  {
    key: 'protein',
    short: 'Prot',
    label: 'Protéines',
    what: "Elles réparent le muscle et calent la faim. C'est le macro à ne pas rater quand tu perds du poids\u00a0: c'est lui qui décide si tu perds du gras ou du muscle.",
    where: 'Viande, poisson, œufs, laitages, légumineuses, tofu.',
    kcalPerG: 4,
  },
  {
    key: 'carb',
    short: 'Gluc',
    label: 'Glucides',
    what: "Le carburant du cerveau et de l'effort. Ce n'est pas un plafond à craindre\u00a0: c'est ce qui reste une fois les protéines et les lipides posés.",
    where: 'Pain, pâtes, riz, pommes de terre, fruits, sucre.',
    kcalPerG: 4,
  },
  {
    key: 'fat',
    short: 'Lip',
    label: 'Lipides',
    what: "Nécessaires aux hormones et à l'absorption des vitamines A, D, E et K. Descendre trop bas se paie, même en perte de poids.",
    where: 'Huile, beurre, fromage, oléagineux, avocat, poisson gras.',
    kcalPerG: 9,
  },
  {
    key: 'fiber',
    short: 'Fibres',
    label: 'Fibres',
    what: 'Elles nourrissent le microbiote, ralentissent la digestion et coupent la faim. La plupart des gens en mangent deux fois moins que le repère conseillé.',
    where: 'Légumes, fruits avec la peau, légumineuses, céréales complètes, oléagineux.',
    kcalPerG: null,
  },
];
