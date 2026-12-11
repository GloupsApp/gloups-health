import type { inPantry } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';

/** What a person always has at home, so it never reaches the list. */
export class Pantry extends Context.Service<
  Pantry,
  {
    read(userId: UserId): Effect.Effect<Parameters<typeof inPantry>[1]>;
  }
>()('@gloups/server/planning/application/pantry') {}
