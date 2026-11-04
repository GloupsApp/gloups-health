/**
 * Fills in the fibre grams on meals logged before fibre was tracked.
 *
 * It spends real money, so it is run by hand:
 *   bun run --filter @mioum/api backfill:fiber
 *
 * Only meals whose every item is at zero are touched, so it is safe to run
 * twice and it never overwrites a figure the model or a product gave.
 */
import { eq } from 'drizzle-orm';
import { meal, mealItem } from '../src/db/schema';
import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
import { z } from 'zod';
import { AgentService } from '../src/ai/agent.service';

const SYSTEM_PROMPT = `Tu donnes la quantité de fibres alimentaires d'une liste d'aliments déjà pesés, pour une application française de suivi nutritionnel.

Réponds une valeur en grammes par aliment, dans le même ordre, en te basant sur la quantité indiquée et non sur 100 g.

Les légumes, fruits, légumineuses, céréales complètes et oléagineux en apportent. La viande, le poisson, les œufs, les produits laitiers, les huiles et le sucre n'en apportent pas: mets 0.`;

const answerSchema = z.object({
  fibers: z.array(z.object({ name: z.string(), fiberG: z.number().min(0).max(200) })),
});

async function main(db: Database): Promise<void> {
  const agent = new AgentService(new ConfigService(), db);
  agent.initialize();
  try {
    const meals = await Effect.runPromise(
      db.query.meal.findMany({
        where: { status: 'ANALYZED', NOT: { items: { fiberG: { ne: 0 } } } },
        with: { items: { orderBy: { position: 'asc' } } },
        orderBy: { eatenAt: 'asc' },
      }),
    );

    console.log(`${meals.length} repas à compléter`);

    for (const loggedMeal of meals) {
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
      if (!answer || answer.fibers.length !== loggedMeal.items.length) {
        console.log(`${loggedMeal.title}: réponse inutilisable, laissé tel quel`);
        continue;
      }

      const grams = answer.fibers.map((entry) => Math.round(entry.fiberG * 10) / 10);
      const total = Math.round(grams.reduce((sum, value) => sum + value, 0) * 10) / 10;

      await Effect.runPromise(
        db.transaction((tx) =>
          Effect.gen(function* () {
            for (const [index, item] of loggedMeal.items.entries()) {
              yield* tx.update(mealItem).set({ fiberG: grams[index] }).where(eq(mealItem.id, item.id));
            }
            yield* tx.update(meal).set({ fiberG: total }).where(eq(meal.id, loggedMeal.id));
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
