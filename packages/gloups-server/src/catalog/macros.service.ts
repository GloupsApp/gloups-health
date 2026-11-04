import { Effect } from 'effect';
import { Logger } from '../logger';
import { z } from 'zod';
import type { Agent } from '../ai/agent.service';
import type { CatalogProduct } from './openfoodfacts';

const SYSTEM_PROMPT = `Tu complètes la composition d'un produit alimentaire français dont l'étiquette est incomplète.

On te donne son nom, sa marque, sa liste d'ingrédients quand elle existe, et les valeurs connues pour 100 g. Tu rends les quatre macronutriments pour 100 g: protéines, glucides, lipides, fibres.

Reprends telles quelles les valeurs déjà connues. N'estime que celles qui manquent, d'après ce que ce produit est vraiment: un yaourt nature n'a pas de fibres, un pain complet en a six à huit grammes, une conserve de pois chiches sept.

Reste cohérent avec les calories données: quatre par gramme de protéines et de glucides, neuf par gramme de lipides, et l'alcool à part. Si tes chiffres dépassent les calories connues, baisse-les.

Quand tu n'as vraiment aucune idée, mets 0 plutôt qu'un chiffre inventé.`;

const answerSchema = z.object({
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
});

let cachedSchema: Record<string, unknown> | null = null;

function jsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(answerSchema, { io: 'input' }) as Record<
      string,
      unknown
    >;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

export class ProductMacrosService {
  private readonly logger = new Logger(ProductMacrosService.name);

  constructor(private readonly agent: Agent) {}

  /**
   * Open Food Facts carries what someone typed off a packet, and fibre is the
   * line people skip: a wholemeal bread comes back with none. Rather than
   * count it as zero, the model reads the product for what it is. Asked once
   * per barcode, since the answer is kept on the product.
   */
  complete = Effect.fn('ProductMacrosService.complete')(
    { self: this },
    function* (this: ProductMacrosService, product: CatalogProduct) {
      const missing = this.missing(product);
      if (missing.length === 0 || !this.agent.available()) return null;

      const known = [
        `Produit: ${product.name}${product.brand === null ? '' : ` (${product.brand})`}.`,
        `Calories pour 100 g: ${Math.round(product.kcalPer100)}.`,
        `Connu pour 100 g: ${this.knownLine(product)}.`,
        `Manque: ${missing.join(', ')}.`,
        product.ingredients === null ? '' : `Ingrédients: ${product.ingredients.slice(0, 400)}.`,
      ]
        .filter((line) => line.length > 0)
        .join('\n');

      const answer = yield* this.agent.run<unknown>({
        system: SYSTEM_PROMPT,
        effort: 'low',
        text: known,
        schema: jsonSchema(),
        spend: { purpose: 'macros' },
      });

      const parsed = answerSchema.safeParse(answer.parsed);
      if (!parsed.success) {
        yield* this.logger.warn(`no macros for ${product.barcode}`);
        return null;
      }

      // Only what the label left out: a declared figure is never overwritten.
      return {
        ...product,
        proteinPer100: missing.includes('protéines') ? parsed.data.proteinG : product.proteinPer100,
        carbPer100: missing.includes('glucides') ? parsed.data.carbG : product.carbPer100,
        fatPer100: missing.includes('lipides') ? parsed.data.fatG : product.fatPer100,
        fiberPer100: missing.includes('fibres') ? parsed.data.fiberG : product.fiberPer100,
      };
    },
  );

  /**
   * A zero beside real calories is a line nobody filled in: no food with a
   * hundred calories per hundred grams is made of nothing at all.
   */
  private missing(product: CatalogProduct): string[] {
    if (product.kcalPer100 <= 0) return [];

    const out: string[] = [];
    if (product.proteinPer100 === 0 && product.carbPer100 === 0 && product.fatPer100 === 0) {
      out.push('protéines', 'glucides', 'lipides');
    }
    if (product.fiberPer100 === 0) out.push('fibres');
    return out;
  }

  private knownLine(product: CatalogProduct): string {
    const known = [
      product.proteinPer100 > 0 ? `${product.proteinPer100} g de protéines` : '',
      product.carbPer100 > 0 ? `${product.carbPer100} g de glucides` : '',
      product.fatPer100 > 0 ? `${product.fatPer100} g de lipides` : '',
      product.fiberPer100 > 0 ? `${product.fiberPer100} g de fibres` : '',
    ].filter((one) => one.length > 0);

    return known.length === 0 ? 'rien' : known.join(', ');
  }
}
