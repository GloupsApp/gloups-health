import {
  allergySchema,
  applianceSchema,
  cookingLevelSchema,
  dietSchema,
  type Allergy,
  type Appliance,
} from '@gloups/contracts';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import { z } from 'zod';
import type { Database } from '../../db/database';
import { user } from '../../db/schema';
import { UnauthorizedException } from '../../http/errors';

// Columns hold plain strings: a value the contracts no longer know is dropped
// rather than trusted.
const equipmentColumn = z
  .array(z.string())
  .transform((list) => list.filter((one): one is Appliance => applianceSchema.safeParse(one).success));
const allergyColumn = z
  .array(z.string())
  .transform((list) => list.filter((one): one is Allergy => allergySchema.safeParse(one).success));

export const kitchenColumns = {
  equipment: user.equipment,
  household: user.household,
  diet: user.diet,
  allergies: user.allergies,
  dislikes: user.dislikes,
  pantry: user.pantry,
  cookingLevel: user.cookingLevel,
  novelty: user.novelty,
};

export function readKitchen(db: Pick<Database, 'select'>, userId: string) {
  return Effect.gen(function* () {
    const [account] = yield* db.select(kitchenColumns).from(user).where(eq(user.id, userId));
    if (!account) return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
    return {
      equipment: equipmentColumn.parse(account.equipment ?? []),
      household: account.household,
      diet: dietSchema.catch('omnivore').parse(account.diet),
      allergies: allergyColumn.parse(account.allergies ?? []),
      dislikes: account.dislikes,
      pantry: account.pantry ?? [],
      cookingLevel: cookingLevelSchema.catch('easy').parse(account.cookingLevel),
      novelty: account.novelty,
    };
  });
}

