import { nonNegative } from '@gloups/domain/Ai/limits';
import { MacroWriter, type ProductLabel } from '@gloups/domain/Ai/MacroWriter';
import type { Macro } from '@gloups/domain/rules/macros';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { answerTo } from '../engine/ask.ts';
import { capturedEngine } from '../engine/capture.ts';

const SYSTEM_PROMPT = `Tu complètes la composition d'un produit alimentaire français dont l'étiquette est incomplète.

On te donne son nom, sa marque, sa liste d'ingrédients quand elle existe, et les valeurs connues pour 100 g. Tu rends les quatre macronutriments pour 100 g: protéines, glucides, lipides, fibres.

Reprends telles quelles les valeurs déjà connues. N'estime que celles qui manquent, d'après ce que ce produit est vraiment: un yaourt nature n'a pas de fibres, un pain complet en a six à huit grammes, une conserve de pois chiches sept.

Reste cohérent avec les calories données: quatre par gramme de protéines et de glucides, neuf par gramme de lipides, et l'alcool à part. Si tes chiffres dépassent les calories connues, baisse-les.

Quand tu n'as vraiment aucune idée, mets 0 plutôt qu'un chiffre inventé.`;

const MacroAnswer = Schema.Struct({
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
});

/** A scan waits on this, and a meal being logged too: past it, the product goes without. */
const DEADLINE = '8 seconds';
/** Enough of a list of ingredients to know what the product is. */
const INGREDIENTS_LENGTH = 400;

const knownOf = ({ carbPer100, fatPer100, fiberPer100, proteinPer100 }: ProductLabel): string => {
  const known = [
    ...(proteinPer100 > 0 ? [`${proteinPer100} g de protéines`] : []),
    ...(carbPer100 > 0 ? [`${carbPer100} g de glucides`] : []),
    ...(fatPer100 > 0 ? [`${fatPer100} g de lipides`] : []),
    ...(fiberPer100 > 0 ? [`${fiberPer100} g de fibres`] : []),
  ];
  return known.length === 0 ? 'rien' : Arr.join(known, ', ');
};

const messageOf = (product: ProductLabel, missing: readonly Macro[]): string =>
  Arr.join(
    [
      `Produit: ${product.name}${product.brand === null ? '' : ` (${product.brand})`}.`,
      `Calories pour 100 g: ${Math.round(product.kcalPer100)}.`,
      `Connu pour 100 g: ${knownOf(product)}.`,
      `Manque: ${Arr.join(missing, ', ')}.`,
      ...(product.ingredients === null
        ? []
        : [`Ingrédients: ${Str.slice(product.ingredients, 0, INGREDIENTS_LENGTH)}.`]),
    ],
    '\n',
  );

/**
 * Open Food Facts carries what someone typed off a packet, and fibre is the
 * line people skip: a wholemeal bread comes back with none. Rather than count
 * it as zero, the model reads the product for what it is.
 */
export const MacroWriterLive = Layer.effect(
  MacroWriter,
  Effect.gen(function* () {
    const engine = yield* capturedEngine;
    return {
      complete: (product, missing) =>
        answerTo({
          answer: MacroAnswer,
          // Figures for the catalogue everyone shares: no person pays for them,
          // and no person's language belongs in them.
          caller: { language: 'fr', person: null },
          effort: 'medium',
          purpose: 'macros',
          system: SYSTEM_PROMPT,
          text: messageOf(product, missing),
        }).pipe(
          Effect.timeoutOption(DEADLINE),
          Effect.map(Option.map(({ value }) => value)),
          Effect.orElseSucceed(() => Option.none()),
          Effect.provideContext(engine),
        ),
    };
  }),
);
