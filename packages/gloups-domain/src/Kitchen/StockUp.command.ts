import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Name, PlanInput } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { IsoDate } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItems.command.ts';
import { Origin, PlannedFor, ShoppingItem } from './ShoppingItem.ts';

export class ShoppingItemsAdded extends Domain.Event('ShoppingItemsAdded', { items: Schema.Array(ShoppingItem) }) {}

/** Lines already waiting are for a cooking session from now on, and no longer for the meal they were bought for. */
export class ShoppingItemsJoined extends Domain.Event('ShoppingItemsJoined', {
  batchId: Schema.String,
  joined: Schema.Array(Schema.Struct({ itemId: Schema.String, usedFor: Schema.NullOr(Schema.String) })),
}) {}

export const StockLine = Schema.Struct({
  ...PlanInput.fields.ingredients.value.fields,
  usedFor: Schema.NullOr(Name),
});

/**
 * Buys what a planned meal or a cooking session needs, but for what is always
 * at home and what is already waiting: planned twice, it is bought once. What
 * was still to buy for another dish at that moment goes.
 */
export class StockUp extends Domain.Command('StockUp', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    lines: Schema.Array(StockLine).check(Schema.isMaxLength(100)),
    /** The planned meal they are for. */
    plannedFor: Schema.NullOr(Schema.Struct({ ...PlannedFor.fields, date: IsoDate, title: Name })),
    /** The cooking session they are for: a line already waiting then says so. */
    batchId: Origin,
    /**
     * The week they are for. What another planned meal needs then does not count
     * as waiting: two dinners with chicken need it twice.
     */
    weekId: Origin,
  },
  events: [ShoppingItemsRemoved, ShoppingItemsAdded, ShoppingItemsJoined],
  rejects: [NotYours],
}) {}
