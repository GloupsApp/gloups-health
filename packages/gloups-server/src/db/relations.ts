import { defineRelations } from 'drizzle-orm';
import * as schema from './schema';

export const relations = defineRelations(schema, (r) => ({
  account: { user: r.one.user({ from: r.account.userId, to: r.user.id, optional: false }) },
  activityDay: { user: r.one.user({ from: r.activityDay.userId, to: r.user.id, optional: false }) },
  batchCook: {
    user: r.one.user({ from: r.batchCook.userId, to: r.user.id, optional: false }),
    planned: r.many.plannedMeal({ from: r.batchCook.id, to: r.plannedMeal.batchId }),
    shopping: r.many.shoppingItem({ from: r.batchCook.id, to: r.shoppingItem.batchId }),
  },
  budgetAdjustment: {
    user: r.one.user({ from: r.budgetAdjustment.userId, to: r.user.id, optional: false }),
  },
  coachLever: { user: r.one.user({ from: r.coachLever.userId, to: r.user.id, optional: false }) },
  coachMessage: { user: r.one.user({ from: r.coachMessage.userId, to: r.user.id, optional: false }) },
  correction: { user: r.one.user({ from: r.correction.userId, to: r.user.id, optional: false }) },
  fastedMoment: { user: r.one.user({ from: r.fastedMoment.userId, to: r.user.id, optional: false }) },
  favorite: { user: r.one.user({ from: r.favorite.userId, to: r.user.id, optional: false }) },
  hungerDay: { user: r.one.user({ from: r.hungerDay.userId, to: r.user.id, optional: false }) },
  meal: {
    user: r.one.user({ from: r.meal.userId, to: r.user.id, optional: false }),
    items: r.many.mealItem({ from: r.meal.id, to: r.mealItem.mealId }),
    photos: r.many.mealPhoto({ from: r.meal.id, to: r.mealPhoto.mealId }),
  },
  mealItem: {
    meal: r.one.meal({ from: r.mealItem.mealId, to: r.meal.id, optional: false }),
    photo: r.one.mealPhoto({ from: r.mealItem.photoId, to: r.mealPhoto.id }),
  },
  mealPhoto: {
    meal: r.one.meal({ from: r.mealPhoto.mealId, to: r.meal.id, optional: false }),
    items: r.many.mealItem({ from: r.mealPhoto.id, to: r.mealItem.photoId }),
  },
  plannedMeal: {
    user: r.one.user({ from: r.plannedMeal.userId, to: r.user.id, optional: false }),
    batch: r.one.batchCook({ from: r.plannedMeal.batchId, to: r.batchCook.id }),
    shopping: r.many.shoppingItem({ from: r.plannedMeal.id, to: r.shoppingItem.plannedMealId }),
  },
  portionFix: { user: r.one.user({ from: r.portionFix.userId, to: r.user.id, optional: false }) },
  profile: { user: r.one.user({ from: r.profile.userId, to: r.user.id, optional: false }) },
  session: { user: r.one.user({ from: r.session.userId, to: r.user.id, optional: false }) },
  shoppingItem: {
    user: r.one.user({ from: r.shoppingItem.userId, to: r.user.id, optional: false }),
    planned: r.one.plannedMeal({ from: r.shoppingItem.plannedMealId, to: r.plannedMeal.id }),
    batch: r.one.batchCook({ from: r.shoppingItem.batchId, to: r.batchCook.id }),
  },
  user: {
    profile: r.one.profile({ from: r.user.id, to: r.profile.userId }),
    accounts: r.many.account({ from: r.user.id, to: r.account.userId }),
    sessions: r.many.session({ from: r.user.id, to: r.session.userId }),
    meals: r.many.meal({ from: r.user.id, to: r.meal.userId }),
    coachMessages: r.many.coachMessage({ from: r.user.id, to: r.coachMessage.userId }),
    coachLevers: r.many.coachLever({ from: r.user.id, to: r.coachLever.userId }),
    weightEntries: r.many.weightEntry({ from: r.user.id, to: r.weightEntry.userId }),
    weightTombstones: r.many.weightTombstone({ from: r.user.id, to: r.weightTombstone.userId }),
    activityDays: r.many.activityDay({ from: r.user.id, to: r.activityDay.userId }),
    corrections: r.many.correction({ from: r.user.id, to: r.correction.userId }),
    favorites: r.many.favorite({ from: r.user.id, to: r.favorite.userId }),
    portionFixes: r.many.portionFix({ from: r.user.id, to: r.portionFix.userId }),
    adjustments: r.many.budgetAdjustment({ from: r.user.id, to: r.budgetAdjustment.userId }),
    hungerDays: r.many.hungerDay({ from: r.user.id, to: r.hungerDay.userId }),
    fastedMoments: r.many.fastedMoment({ from: r.user.id, to: r.fastedMoment.userId }),
    plannedMeals: r.many.plannedMeal({ from: r.user.id, to: r.plannedMeal.userId }),
    shoppingItems: r.many.shoppingItem({ from: r.user.id, to: r.shoppingItem.userId }),
    batches: r.many.batchCook({ from: r.user.id, to: r.batchCook.userId }),
  },
  weightEntry: { user: r.one.user({ from: r.weightEntry.userId, to: r.user.id, optional: false }) },
  weightTombstone: {
    user: r.one.user({ from: r.weightTombstone.userId, to: r.user.id, optional: false }),
  },
}));
