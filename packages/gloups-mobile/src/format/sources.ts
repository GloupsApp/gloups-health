// Where each figure of the app comes from, for the page that says it. An
// address is written here once, and only after someone opened it and found the
// figure there: the checklist of a release says how to look again.
import { FRIDGE_DAYS } from "@gloups/domain/rules/batch";
import { MAX_STEP_KCAL } from "@gloups/domain/rules/budget-review";
import type { Language } from "@gloups/domain/rules/language";
import { marksOf } from "@gloups/domain/rules/nutrient-levels";
import {
  ACTIVITY_MULTIPLIER,
  ADULT_AGE,
  FAT_RATIO_OF_KCAL,
  KCAL_PER_KG,
  LOWEST_HEALTHY_BMI,
  MAX_GAIN_SHARE,
  MIN_BUDGET_KCAL,
  MIN_FIBER_G,
  PROTEIN_G_PER_KG,
  REFERENCE_BMI,
  USUAL_WINDOW_DAYS,
} from "@gloups/domain/rules/nutrition";
import {
  HIGH_RISK_CEILING,
  MAX_ADDITIVES,
  MAX_NUTRITION,
  MAX_ORGANIC,
  MAX_PROCESSING,
} from "@gloups/domain/rules/product-score";
import * as Str from "effect/String";

import { formatDecimal } from "../i18n/format.ts";
import { t } from "../i18n/index.ts";
import type { details } from "../i18n/locales/en/details.ts";
import { FASTEST_RATE, GOAL_RATES } from "../profile/draft.ts";
import { formatKcal } from "./format.ts";

interface Page {
  readonly name: string;
  readonly url: string;
}

/** A page to open, and the one its author wrote in French when there is one. */
interface Source extends Page {
  readonly fr?: Page;
}

/** A page with no English one: its name says so before it is opened. */
const onlyInFrench = ({
  english,
  ...fr
}: Page & { readonly english: string }): Source => ({
  fr,
  name: `${english} (in French)`,
  url: fr.url,
});

export const SOURCES = {
  additionalEnergy: {
    fr: {
      name: "EFSA, besoins moyens en énergie",
      url: "https://www.efsa.europa.eu/fr/press/news/130110",
    },
    name: "EFSA, average energy requirements",
    url: "https://www.efsa.europa.eu/en/press/news/130110",
  },
  additives: {
    fr: {
      name: "EFSA, additifs alimentaires",
      url: "https://www.efsa.europa.eu/fr/topics/topic/food-additives",
    },
    name: "EFSA, food additives",
    url: "https://www.efsa.europa.eu/en/topics/topic/food-additives",
  },
  ansesFat: onlyInFrench({
    english: "Anses, fats",
    name: "Anses, les lipides",
    url: "https://www.anses.fr/fr/content/les-lipides",
  }),
  ansesProtein: onlyInFrench({
    english: "Anses, protein",
    name: "Anses, les protéines",
    url: "https://www.anses.fr/fr/content/les-prot%C3%A9ines",
  }),
  ansesThawing: onlyInFrench({
    english: "Anses, keeping food well",
    name: "Anses, bien conserver ses aliments",
    url: "https://www.anses.fr/fr/article/comment-bien-conserver-ses-aliments-ne-pas-interrompre-chaine-du-froid",
  }),
  bodyMassIndex: {
    name: "CDC, Adult BMI Categories",
    url: "https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html",
  },
  chilling: {
    fr: {
      name: "Anses, conseils d'hygiène dans la cuisine",
      url: "https://www.anses.fr/fr/article/conseils-dhygiene-cuisine-dix-gestes-simples-prevenir-risques-microbiologiques",
    },
    name: "GOV.UK, How to chill, freeze and defrost food safely",
    url: "https://www.gov.uk/government/publications/how-to-chill-freeze-and-defrost-food-safely/how-to-chill-freeze-and-defrost-food-safely",
  },
  ciqual: {
    name: "Anses, Ciqual",
    url: "https://ciqual.anses.fr/",
  },
  energyBalance: {
    name: "Hall et al. 2011, Lancet",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3880593/",
  },
  factorsOfActivity: {
    name: "Ramirez-Marrero et al. 2014",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4383286/",
  },
  gainingMuscle: {
    name: "Iraki et al. 2019, Sports",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6680710/",
  },
  intakeFromWeight: {
    name: "Sanghvi et al. 2015, Am J Clin Nutr",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4515869/",
  },
  kiloOfWeight: {
    name: "Hall 2008, Int J Obesity",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2376744/",
  },
  labelRegulation: {
    fr: {
      name: "Règlement (UE) n° 1169/2011, annexe XIV",
      url: "https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32011R1169",
    },
    name: "Regulation (EU) No 1169/2011, Annex XIV",
    url: "https://www.legislation.gov.uk/eur/2011/1169/annex/XIV",
  },
  mifflin: {
    name: "Mifflin et al. 1990, Am J Clin Nutr",
    url: "https://pubmed.ncbi.nlm.nih.gov/2305711/",
  },
  nhsFat: {
    name: "NHS, Fat: the facts",
    url: "https://www.nhs.uk/live-well/eat-well/food-types/different-fats-nutrition/",
  },
  nhsFiber: {
    name: "NHS, How to get more fibre into your diet",
    url: "https://www.nhs.uk/live-well/eat-well/digestive-health/how-to-get-more-fibre-into-your-diet/",
  },
  nhsLabels: {
    name: "NHS, How to read food labels",
    url: "https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/how-to-read-food-labels/",
  },
  nhsPregnancy: {
    name: "NHS, Overweight and pregnant",
    url: "https://www.nhs.uk/pregnancy/keeping-well/overweight/",
  },
  nhsWeight: {
    name: "NHS, Overweight and obesity",
    url: "https://www.nhs.uk/conditions/overweight-and-obesity/",
  },
  nova: {
    name: "Monteiro et al. 2019, Public Health Nutr",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10260459/",
  },
  nutriScore: {
    fr: {
      name: "Santé publique France, Nutri-Score",
      url: "https://www.santepubliquefrance.fr/nutrition-et-activite-physique/nutri-score",
    },
    name: "Santé publique France, Nutri-Score",
    url: "https://inpes.santepubliquefrance.fr/index.php/en/nutrition-and-physical-activity/nutri-score",
  },
  nutritionClaims: {
    name: "European Commission, Nutrition claims",
    url: "https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en",
  },
  obesityGuideline: {
    name: "AHA/ACC/TOS Guideline 2013",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5819889/",
  },
  proteinStudies: {
    name: "Leidy et al. 2015, Am J Clin Nutr",
    url: "https://pubmed.ncbi.nlm.nih.gov/25926512/",
  },
  shareOfCarbs: {
    fr: {
      name: "EFSA, valeurs de référence pour les nutriments",
      url: "https://www.efsa.europa.eu/fr/press/news/nda100326",
    },
    name: "EFSA, dietary reference values",
    url: "https://www.efsa.europa.eu/en/press/news/nda100326",
  },
  trafficLights: {
    name: "UK guidance on front-of-pack labels",
    url: "https://assets.publishing.service.gov.uk/media/5a80cd03ed915d74e33fc7c5/FoP_Nutrition_labelling_UK_guidance.pdf",
  },
  walking: {
    name: "Compendium of Physical Activities, Walking",
    url: "https://pacompendium.com/walking/",
  },
  watches: {
    name: "Shcherbina et al. 2017, J Pers Med",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5491979/",
  },
  waterAndWeight: {
    name: "Bhutani et al. 2017, Physiol Rep",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5506524/",
  },
  whoDiet: {
    fr: {
      name: "OMS, Alimentation saine",
      url: "https://www.who.int/fr/news-room/fact-sheets/detail/healthy-diet",
    },
    name: "WHO, Healthy diet",
    url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
  },
  whoSodium: {
    fr: {
      name: "OMS, Réduction de l'apport en sodium",
      url: "https://www.who.int/fr/news-room/fact-sheets/detail/sodium-reduction",
    },
    name: "WHO, Sodium reduction",
    url: "https://www.who.int/news-room/fact-sheets/detail/sodium-reduction",
  },
} as const satisfies Record<string, Source>;
type SourceId = keyof typeof SOURCES;

/** Where an address leads, short enough to be read aloud. */
export const siteOf = (url: string): string =>
  Str.replace(url, /^https?:\/\/(?:www\.)?([^/]+).*$/u, "$1");

/** The page of a source for whoever reads this language. */
export const pageOf = ({
  id,
  language,
}: {
  readonly id: SourceId;
  readonly language: Language;
}): Page => {
  const source: Source = SOURCES[id];

  if (language !== "fr") {
    return source;
  }

  return source.fr ?? { ...source, name: `${source.name} (en anglais)` };
};

export interface Figure {
  readonly key: string;
  readonly title: (language: Language) => string;
  readonly words: (language: Language) => string;
  readonly sources: readonly SourceId[];
  /** All or part of it is a choice of Gloups, which no source settles. */
  readonly ours: boolean;
  /** It stands on a watch, which only an iPhone gives the app. */
  readonly needsWatch: boolean;
}

type FigureKey = keyof typeof details.sources.figures;

const figure = (
  key: FigureKey,
  {
    needsWatch = false,
    ours = false,
    sources = [],
    values = () => ({}),
  }: {
    readonly sources?: readonly SourceId[];
    readonly ours?: boolean;
    readonly needsWatch?: boolean;
    readonly values?: (language: Language) => Readonly<Record<string, string>>;
  }
): Figure => ({
  key,
  needsWatch,
  ours,
  sources,
  title: (language) => t(language, `details.sources.figures.${key}.title`),
  words: (language) =>
    t(language, `details.sources.figures.${key}.words`, values(language)),
});

/** A figure the page of a nutrient already says, in the same words. */
const nutrient = (
  key: "salt" | "saturatedFat",
  sources: readonly SourceId[]
): Figure => ({
  key,
  needsWatch: false,
  ours: false,
  sources,
  title: (language) => t(language, `details.nutrients.label.${key}`),
  words: (language) => t(language, `details.nutrients.what.${key}`),
});

const KCAL_MARKS = marksOf({ beverage: false, key: "energy" });
const DRINK_KCAL_MARKS = marksOf({ beverage: true, key: "energy" });

/** Every figure the page explains, under the subject it belongs to. */
export const SECTIONS = [
  {
    figures: [
      figure("rest", { sources: ["mifflin"] }),
      figure("ordinaryDay", {
        sources: ["factorsOfActivity"],
        values: (language) => ({
          factor: formatDecimal(ACTIVITY_MULTIPLIER.light, language),
          highest: formatDecimal(ACTIVITY_MULTIPLIER.athlete, language),
          lowest: formatDecimal(ACTIVITY_MULTIPLIER.sedentary, language),
        }),
      }),
      figure("watch", {
        needsWatch: true,
        ours: true,
        sources: ["watches"],
        values: () => ({ days: String(USUAL_WINDOW_DAYS) }),
      }),
      figure("walking", { needsWatch: true, sources: ["walking"] }),
      figure("kilo", {
        sources: ["kiloOfWeight"],
        values: (language) => ({ kcal: formatKcal(KCAL_PER_KG, language) }),
      }),
      figure("losing", {
        ours: true,
        sources: ["nhsWeight"],
        values: (language) => ({
          rate: formatDecimal(FASTEST_RATE, language),
        }),
      }),
      figure("gaining", {
        sources: ["gainingMuscle"],
        values: (language) => ({
          percent: formatDecimal(MAX_GAIN_SHARE * 100, language),
          rate: formatDecimal(GOAL_RATES.gain, language),
        }),
      }),
      figure("floor", {
        sources: ["obesityGuideline"],
        values: (language) => ({
          man: formatKcal(MIN_BUDGET_KCAL.male, language),
          woman: formatKcal(MIN_BUDGET_KCAL.female, language),
        }),
      }),
      figure("review", {
        ours: true,
        sources: ["intakeFromWeight"],
        values: () => ({ kcal: String(MAX_STEP_KCAL) }),
      }),
    ],
    key: "goal",
  },
  {
    figures: [
      figure("protein", {
        ours: true,
        sources: ["proteinStudies", "ansesProtein"],
        values: (language) => ({
          grams: formatDecimal(PROTEIN_G_PER_KG, language),
          index: String(REFERENCE_BMI),
        }),
      }),
      figure("fat", {
        ours: true,
        sources: ["whoDiet", "ansesFat", "nhsFat"],
        values: () => ({ percent: String(FAT_RATIO_OF_KCAL * 100) }),
      }),
      figure("carbs", { ours: true, sources: ["shareOfCarbs"] }),
      figure("fiber", {
        ours: true,
        sources: ["nhsFiber"],
        values: () => ({ grams: String(MIN_FIBER_G) }),
      }),
      figure("kcalPerGram", { sources: ["labelRegulation"] }),
    ],
    key: "macros",
  },
  {
    figures: [
      figure("average", { ours: true, sources: ["waterAndWeight"] }),
      figure("date", { sources: ["energyBalance"] }),
      figure("healthyWeight", {
        sources: ["bodyMassIndex"],
        values: (language) => ({
          index: formatDecimal(LOWEST_HEALTHY_BMI, language),
        }),
      }),
    ],
    key: "weight",
  },
  {
    figures: [
      figure("levels", { sources: ["nhsLabels", "trafficLights"] }),
      figure("energyMarks", {
        ours: true,
        values: () => ({
          high: String(KCAL_MARKS.high),
          highDrink: String(DRINK_KCAL_MARKS.high),
          low: String(KCAL_MARKS.low),
          lowDrink: String(DRINK_KCAL_MARKS.low),
        }),
      }),
      figure("claims", { sources: ["nutritionClaims"] }),
      figure("score", {
        ours: true,
        sources: ["nutriScore"],
        values: () => ({
          additives: String(MAX_ADDITIVES),
          nutrition: String(MAX_NUTRITION),
          organic: String(MAX_ORGANIC),
          processing: String(MAX_PROCESSING),
        }),
      }),
      figure("additives", {
        ours: true,
        sources: ["additives"],
        values: () => ({ ceiling: String(HIGH_RISK_CEILING) }),
      }),
      figure("processing", { sources: ["nova"] }),
      nutrient("salt", ["whoSodium"]),
      nutrient("saturatedFat", ["whoDiet", "nhsFat"]),
    ],
    key: "products",
  },
  {
    figures: [
      figure("cooling", {
        sources: ["chilling", "ansesThawing"],
        values: () => ({ days: String(FRIDGE_DAYS) }),
      }),
    ],
    key: "keeping",
  },
  {
    figures: [
      figure("estimates", { sources: ["ciqual"] }),
      figure("meals", { ours: true }),
      figure("coach", { ours: true }),
      figure("weekAdvice", { ours: true }),
    ],
    key: "meals",
  },
  {
    figures: [
      figure("adults", {
        ours: true,
        sources: ["mifflin"],
        values: () => ({ age: String(ADULT_AGE) }),
      }),
      figure("pregnancy", {
        sources: ["additionalEnergy", "nhsPregnancy"],
        values: (language) => ({
          goal: t(language, "details.activity.expecting"),
        }),
      }),
    ],
    key: "people",
  },
] as const satisfies readonly {
  readonly key: string;
  readonly figures: readonly Figure[];
}[];
