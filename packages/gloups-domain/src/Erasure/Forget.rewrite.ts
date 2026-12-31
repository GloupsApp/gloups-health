import * as Domain from '@alchemy.run/domain';

import { Account } from '../Account/Account.aggregate.ts';
import { Body } from '../Body/Body.aggregate.ts';
import { CoachThread } from '../Coach/CoachThread.aggregate.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { Cooking } from '../Kitchen/Cooking.aggregate.ts';
import { Favorites } from '../Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../Kitchen/KitchenRun.aggregate.ts';
import { ShoppingList } from '../Kitchen/ShoppingList.aggregate.ts';

/*
 * What `ForgetPerson` does to each thing a person has: it goes whole, and with
 * it every view of it. `DeleteTurn` is the coach's own.
 */

export class DeleteAccount extends Domain.Rewrite('DeleteAccount', { of: Account, delete: true }) {}
export class DeleteBody extends Domain.Rewrite('DeleteBody', { of: Body, delete: true }) {}
export class DeleteDay extends Domain.Rewrite('DeleteDay', { of: Day, delete: true }) {}
export class DeleteShoppingList extends Domain.Rewrite('DeleteShoppingList', { of: ShoppingList, delete: true }) {}
export class DeleteFavorites extends Domain.Rewrite('DeleteFavorites', { of: Favorites, delete: true }) {}
export class DeleteCooking extends Domain.Rewrite('DeleteCooking', { of: Cooking, delete: true }) {}
export class DeleteKitchenRun extends Domain.Rewrite('DeleteKitchenRun', { of: KitchenRun, delete: true }) {}
export class DeleteThread extends Domain.Rewrite('DeleteThread', { of: CoachThread, delete: true }) {}
