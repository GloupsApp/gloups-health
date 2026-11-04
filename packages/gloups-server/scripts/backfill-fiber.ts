/**
 * Fills in the fibre grams on meals logged before fibre was tracked.
 *
 * It spends real money, so it is run by hand:
 *   pnpm --filter @mioum/api backfill:fiber
 *
 * Only meals whose every item is at zero are touched, so it is safe to run
 * twice and it never overwrites a figure the model or a product gave.
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';

const SYSTEM_PROMPT = `Tu donnes la quantité de fibres alimentaires d'une liste d'aliments déjà pesés, pour une application française de suivi nutritionnel.

Réponds une valeur en grammes par aliment, dans le même ordre, en te basant sur la quantité indiquée et non sur 100 g.

Les légumes, fruits, légumineuses, céréales complètes et oléagineux en apportent. La viande, le poisson, les œufs, les produits laitiers, les huiles et le sucre n'en apportent pas: mets 0.`;

const answerSchema = z.object({
  fibers: z.array(z.object({ name: z.string(), fiberG: z.number().min(0).max(200) })),
});

async function main(): Promise<void> {
  // Wired by hand rather than through Nest: tsx strips the decorator metadata
  // the container needs, and both classes have plain constructors.
  const prisma = new PrismaService();
  const agent = new AgentService(new ConfigService(process.env));
  agent.onModuleInit();

  const meals = await prisma.meal.findMany({
    where: { status: 'ANALYZED', items: { every: { fiberG: 0 } } },
    include: { items: { orderBy: { position: 'asc' } } },
    orderBy: { eatenAt: 'asc' },
  });

  console.log(`${meals.length} repas à compléter`);

  for (const meal of meals) {
    if (meal.items.length === 0) continue;

    const listing = meal.items
      .map((item) => `- ${item.name}: ${item.quantity} ${item.unit}`)
      .join('\n');

    const answer = (
      await agent.run<z.infer<typeof answerSchema>>({
        system: SYSTEM_PROMPT,
        effort: 'low',
        text: `Repas: ${meal.title}\n\n${listing}`,
        schema: jsonSchema(),
      })
    ).parsed;
    // A short answer would silently zero the tail of the list.
    if (!answer || answer.fibers.length !== meal.items.length) {
      console.log(`${meal.title}: réponse inutilisable, laissé tel quel`);
      continue;
    }

    const grams = answer.fibers.map((entry) => Math.round(entry.fiberG * 10) / 10);
    const total = Math.round(grams.reduce((sum, value) => sum + value, 0) * 10) / 10;

    await prisma.$transaction([
      ...meal.items.map((item, index) =>
        prisma.mealItem.update({ where: { id: item.id }, data: { fiberG: grams[index] } }),
      ),
      prisma.meal.update({ where: { id: meal.id }, data: { fiberG: total } }),
    ]);

    console.log(`${meal.title}: ${total} g`);
  }

  await prisma.$disconnect();
}

void main();

/** The answer shape, as JSON Schema, without the dialect marker the CLI refuses. */
function jsonSchema(): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(answerSchema, { io: 'input' }) as Record<
    string,
    unknown
  >;
  void $schema;
  return rest;
}
