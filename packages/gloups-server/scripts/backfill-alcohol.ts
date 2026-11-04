/**
 * Fills in the ethanol on meals logged before alcohol was counted.
 *
 * It spends real money, so it is run by hand:
 *   bun run --filter @mioum/api backfill:alcohol
 *
 * Only meals whose every item is at zero are touched, so it is safe to run
 * twice, and the model is asked about drinks alone: a plate of pasta needs no
 * round trip to be told it holds no alcohol.
 */
import { eq } from 'drizzle-orm';
import { meal, mealItem } from '../src/db/schema';
import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
import { z } from 'zod';
import { AgentService } from '../src/ai/agent.service';

const SYSTEM_PROMPT = `Tu donnes la quantité d'alcool pur d'une liste d'aliments et de boissons déjà mesurés, pour une application française de suivi nutritionnel.

Réponds une valeur en grammes d'éthanol par ligne, dans le même ordre, en te basant sur la quantité indiquée et non sur 100 ml.

Un verre de vin de 125 ml à 12 degrés contient 12 g d'éthanol, une bière de 330 ml à 5 degrés en contient 13 g, une dose de spiritueux de 40 ml à 40 degrés en contient 13 g. Donne une ligne par aliment, dans l'ordre, même celles à zéro: tout ce qui n'est pas une boisson alcoolisée vaut 0.`;

const answerSchema = z.object({
  drinks: z.array(z.object({ name: z.string(), alcoholG: z.number().min(0).max(300) })),
});

/** Only these are worth a round trip; everything else is water and food. */
const MAYBE_ALCOHOLIC =
  /(bi[eè]re|vin|rouge|blanc|ros[ée]|champagne|cr[ée]mant|cidre|whisky|vodka|rhum|gin|tequila|pastis|ricard|apero|ap[ée]ritif|cocktail|mojito|spritz|punch|liqueur|porto|martini|sangria|kir|calvados|cognac|armagnac|amaretto|baileys|alcool|IPA|lager|stout|pinte|shot|digestif|hydromel|sak[ée]|soju)/i;

async function main(db: Database): Promise<void> {
  const agent = new AgentService(new ConfigService(), db);
  agent.initialize();
  try {
    const meals = await Effect.runPromise(
      db.query.meal.findMany({
        where: { status: 'ANALYZED', NOT: { items: { alcoholG: { ne: 0 } } } },
        with: { items: { orderBy: { position: 'asc' } } },
        orderBy: { eatenAt: 'asc' },
      }),
    );

    const candidates = meals.filter((meal) =>
      [meal.title, ...meal.items.map((item) => item.name)].some((text) => MAYBE_ALCOHOLIC.test(text)),
    );

    console.log(
      `${meals.length} repas sans alcool renseigné, ${candidates.length} susceptibles d'en contenir`,
    );

    for (const loggedMeal of candidates) {
      if (loggedMeal.items.length === 0) continue;

      const listing = loggedMeal.items
        .map((item) => `- ${item.name}: ${item.quantity} ${item.unit}`)
        .join('\n');

      const answer = (
        await agent.run<z.infer<typeof answerSchema>>({
          system: SYSTEM_PROMPT,
          effort: 'low',
          text: `Repas: ${loggedMeal.title}\n\n${listing}`,
          schema: jsonSchema(),
        })
      ).parsed;
      // A short answer would silently zero the tail of the list.
      if (!answer || answer.drinks.length !== loggedMeal.items.length) {
        console.log(`${loggedMeal.title}: réponse inutilisable, laissé tel quel`);
        continue;
      }

      const grams = answer.drinks.map((entry) => Math.round(entry.alcoholG * 10) / 10);
      const total = Math.round(grams.reduce((sum, value) => sum + value, 0) * 10) / 10;

      if (total === 0) continue;

      await Effect.runPromise(
        db.transaction((tx) =>
          Effect.gen(function* () {
            for (const [index, item] of loggedMeal.items.entries()) {
              yield* tx.update(mealItem).set({ alcoholG: grams[index] }).where(eq(mealItem.id, item.id));
            }
            yield* tx.update(meal).set({ alcoholG: total }).where(eq(meal.id, loggedMeal.id));
          }),
        ),
      );

      console.log(`${loggedMeal.title}: ${total} g`);
    }
  } finally {
    agent.close();
  }
}

void withDatabase(new ConfigService().getOrThrow('DATABASE_URL'), main);

/** The answer shape, as JSON Schema, without the dialect marker the CLI refuses. */
function jsonSchema(): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(answerSchema, { io: 'input' }) as Record<string, unknown>;
  void $schema;
  return rest;
}
