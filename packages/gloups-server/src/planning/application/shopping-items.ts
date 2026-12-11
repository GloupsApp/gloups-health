import type { ShoppingInput, ShoppingItem } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { PlannedMealId } from '../domain/planned-meal';
import type { ShoppingItemId, ShoppingLine } from '../domain/shopping';

/** Where the shopping list is kept. */
export class ShoppingItems extends Context.Service<
  ShoppingItems,
  {
    list(userId: UserId): Effect.Effect<ShoppingItem[]>;
    add(userId: UserId, input: ShoppingInput): Effect.Effect<ShoppingItem>;
    /** The lines a planned meal lists, or undefined when there is no such meal. */
    plannedLines(userId: UserId, id: PlannedMealId): Effect.Effect<ShoppingLine[] | undefined>;
    /** The names not yet ticked. */
    waiting(userId: UserId): Effect.Effect<string[]>;
    addPlannedLines(
      userId: UserId,
      id: PlannedMealId,
      lines: readonly ShoppingLine[],
    ): Effect.Effect<void>;
    /** Answers the line, or undefined when there is no such line. */
    check(
      userId: UserId,
      id: ShoppingItemId,
      checked: boolean,
    ): Effect.Effect<ShoppingItem | undefined>;
    /** Answers whether the line existed. */
    remove(userId: UserId, id: ShoppingItemId): Effect.Effect<boolean>;
    clear(userId: UserId, onlyChecked: boolean): Effect.Effect<void>;
  }
>()('@gloups/server/planning/application/shopping-items/ShoppingItems') {}
