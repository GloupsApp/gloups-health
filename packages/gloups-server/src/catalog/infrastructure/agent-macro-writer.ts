import { safeParse, nonNegative, modelSchema } from '@gloups/contracts';
import { Array as Arr, Effect, Layer, Schema, String as Str } from 'effect';
import { Agent } from '../../ai/agent';
import { MacroWriter } from '../application/macro-writer';
import { knownMacros } from '../domain/macros';
import type { CatalogProduct } from '../domain/product';

const SYSTEM_PROMPT = `Tu complètes la composition d'un produit alimentaire français dont l'étiquette est incomplète.

On te donne son nom, sa marque, sa liste d'ingrédients quand elle existe, et les valeurs connues pour 100 g. Tu rends les quatre macronutriments pour 100 g: protéines, glucides, lipides, fibres.

Reprends telles quelles les valeurs déjà connues. N'estime que celles qui manquent, d'après ce que ce produit est vraiment: un yaourt nature n'a pas de fibres, un pain complet en a six à huit grammes, une conserve de pois chiches sept.

Reste cohérent avec les calories données: quatre par gramme de protéines et de glucides, neuf par gramme de lipides, et l'alcool à part. Si tes chiffres dépassent les calories connues, baisse-les.

Quand tu n'as vraiment aucune idée, mets 0 plutôt qu'un chiffre inventé.`;

const answerSchema = Schema.Struct({
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
});

/** Includes the wait for a free model slot: a busy server skips the line instead. */
const FILL_DEADLINE = '8 seconds';

let cachedSchema: Record<string, unknown> | null = null;

function jsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    cachedSchema = modelSchema(answerSchema);
  }
  return cachedSchema;
}

/**
 * Open Food Facts carries what someone typed off a packet, and fibre is the
 * line people skip: a wholemeal bread comes back with none. Rather than count
 * it as zero, the model reads the product for what it is. A product without
 * the line is still a product, so any failure here answers null.
 */
export const macroWriterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const agent = yield* Agent;
    const complete = (product: CatalogProduct, missing: readonly string[]) =>
      Effect.gen(function* () {
        if (!agent.available()) return null;

        const lines = [
          `Produit: ${product.name}${product.brand === null ? '' : ` (${product.brand})`}.`,
          `Calories pour 100 g: ${Math.round(product.kcalPer100)}.`,
          `Connu pour 100 g: ${knownMacros(product)}.`,
          `Manque: ${Arr.join(missing, ', ')}.`,
          product.ingredients === null ? '' : `Ingrédients: ${Str.slice(product.ingredients, 0, 400)}.`,
        ];
        const known = Arr.join(
          Arr.filter(lines, (line) => line.length > 0),
          '\n',
        );

        const answer = yield* agent.run<unknown>({
          system: SYSTEM_PROMPT,
          effort: 'low',
          text: known,
          schema: jsonSchema(),
          spend: { purpose: 'macros' },
          // The numbers fill the shared catalog, whoever scanned first: no
          // person's language belongs in them, so the prompt stays as written.
          language: 'fr',
        });

        const parsed = safeParse(answerSchema, answer.parsed);
        if (!parsed.success) {
          yield* Effect.logWarning(`no macros for ${product.barcode}`);
          return null;
        }
        return parsed.data;
      }).pipe(
        // A scan waits on this, and a meal being logged too: past the deadline
        // the product goes without the line rather than keeping the person.
        Effect.timeoutOrElse({ duration: FILL_DEADLINE, orElse: () => Effect.succeed(null) }),
        Effect.orElseSucceed(() => null),
      );

    return Layer.succeed(MacroWriter, MacroWriter.of({ complete }));
  }),
);
