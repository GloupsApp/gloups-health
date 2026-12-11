import {
  allergySchema,
  applianceSchema,
  cookingLevelSchema,
  dietSchema,
  type Allergy,
  type Appliance,
  list,
  orElse,
  parse,
  safeParse,
} from '@gloups/contracts';
import { eq } from 'drizzle-orm';
import { Array as Arr, Effect, Function, Schema } from 'effect';
import type { Database } from '../../db/database';
import { user } from '../../db/schema';
import { AccountGone } from '../../shared/domain/refusals';

// Columns hold plain strings: a value the contracts no longer know is dropped
// rather than trusted.
const strings = list(Schema.String);

function equipmentColumn(column: unknown) {
  return Arr.filter(parse(strings, column), (one): one is Appliance => safeParse(applianceSchema, one).success);
}

function allergyColumn(column: unknown) {
  return Arr.filter(parse(strings, column), (one): one is Allergy => safeParse(allergySchema, one).success);
}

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

function kitchenOf(db: Pick<Database['Service'], 'select'>, userId: string) {
  return Effect.gen(function* () {
    const [account] = yield* db.select(kitchenColumns).from(user).where(eq(user.id, userId));
    if (account === undefined) return yield* AccountGone.make({});
    return {
      equipment: equipmentColumn(account.equipment ?? []),
      household: account.household,
      diet: parse(orElse(dietSchema, 'omnivore'), account.diet),
      allergies: allergyColumn(account.allergies ?? []),
      dislikes: account.dislikes,
      pantry: account.pantry ?? [],
      cookingLevel: parse(orElse(cookingLevelSchema, 'easy'), account.cookingLevel),
      novelty: account.novelty,
    };
  });
}

/** A person's kitchen as their account keeps it, tidied of values the contracts no longer know. */
export const readKitchen: {
  (userId: string): (db: Pick<Database['Service'], 'select'>) => ReturnType<typeof kitchenOf>;
  (db: Pick<Database['Service'], 'select'>, userId: string): ReturnType<typeof kitchenOf>;
} = Function.dual(2, kitchenOf);

