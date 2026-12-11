import type { Meal } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { ProductMeal } from '../domain/product';

export interface LoggedProduct {
  readonly userId: UserId;
  readonly requestId: string | undefined;
  readonly eatenAt: Date;
  readonly meal: ProductMeal;
  readonly photoKey: string | undefined;
}

/** What the catalogue needs from the journal. */
export class ProductJournal extends Context.Service<
  ProductJournal,
  {
    alreadyLogged(userId: UserId, requestId: string | undefined): Effect.Effect<Meal | null>;
    /** The person's clock. */
    timeZone(userId: UserId): Effect.Effect<string>;
    /** Keeps the packaging as the meal's own photo. A meal without one is still a meal. */
    storePackaging(userId: UserId, barcode: string): Effect.Effect<string | undefined>;
    log(entry: LoggedProduct): Effect.Effect<Meal>;
  }
>()('@gloups/server/catalog/application/product-journal/ProductJournal') {}
