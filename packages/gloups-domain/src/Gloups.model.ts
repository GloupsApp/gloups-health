import * as Domain from '@alchemy.run/domain';
import * as Layer from 'effect/Layer';

import { Account } from './Account/Account.aggregate.ts';
import { Me, MeLive } from './Account/Me.view.ts';
import { Body } from './Body/Body.aggregate.ts';
import { BodySheet, BodySheetLive } from './Body/BodySheet.view.ts';
import { AnsweringCoach, AnsweringCoachLive } from './Coach/AnsweringCoach.policy.ts';
import { AskingCoach } from './Coach/AskingCoach.decision.ts';
import { ClearingThread, ClearingThreadLive } from './Coach/ClearingThread.policy.ts';
import { CoachThread } from './Coach/CoachThread.aggregate.ts';
import { CoachTurn } from './Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet, CoachTurnSheetLive } from './Coach/CoachTurnSheet.view.ts';
import { Conversation, ConversationLive } from './Coach/Conversation.view.ts';
import { DeleteTurn } from './Coach/DeleteTurn.rewrite.ts';
import { ForgetTurns, ForgetTurnsLive } from './Coach/ForgetTurns.saga.ts';
import { KeepingCoachGesture } from './Coach/KeepingCoachGesture.decision.ts';
import { NotingPlate } from './Coach/NotingPlate.decision.ts';
import { ReservingCoachAnalysis } from './Coach/ReservingCoachAnalysis.decision.ts';
import { SettingLever } from './Coach/SettingLever.decision.ts';
import { SettlingTurn, SettlingTurnLive } from './Coach/SettlingTurn.policy.ts';
import { AskingEstimate } from './Day/AskingEstimate.decision.ts';
import { Day } from './Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from './Day/DaySheet.view.ts';
import { EatingPlanned } from './Day/EatingPlanned.decision.ts';
import { MovingMeal } from './Day/MovingMeal.decision.ts';
import { Erasure } from './Erasure/Erasure.aggregate.ts';
import {
  DeleteAccount,
  DeleteBody,
  DeleteCooking,
  DeleteDay,
  DeleteFavorites,
  DeleteKitchenRun,
  DeleteShoppingList,
  DeleteThread,
} from './Erasure/Forget.rewrite.ts';
import { ForgetPerson, ForgetPersonLive } from './Erasure/ForgetPerson.saga.ts';
import { Forgetting, ForgettingLive } from './Erasure/Forgetting.policy.ts';
import { RemovingPhotos, RemovingPhotosLive } from './Erasure/RemovingPhotos.policy.ts';
import { CoachExchange, CoachExchangeLive } from './Export/CoachExchange.view.ts';
import { ExportAccount, ExportAccountLive } from './Export/ExportAccount.query.ts';
import { ExportCoach, ExportCoachLive } from './Export/ExportCoach.query.ts';
import { ExportMonth, ExportMonthLive } from './Export/ExportMonth.query.ts';
import { Habits, HabitsLive } from './Journal/Habits.view.ts';
import { MealHistory, MealHistoryLive } from './Journal/MealHistory.query.ts';
import { MonthBook, MonthBookLive } from './Journal/MonthBook.view.ts';
import { ReviewingBudget, ReviewingBudgetLive } from './Journal/ReviewingBudget.policy.ts';
import { Shelf, ShelfLive } from './Journal/Shelf.view.ts';
import { WeekPlan, WeekPlanLive } from './Journal/WeekPlan.view.ts';
import { AskingKitchen } from './Kitchen/AskingKitchen.decision.ts';
import { Cooking } from './Kitchen/Cooking.aggregate.ts';
import { CookingSheet, CookingSheetLive } from './Kitchen/CookingSheet.view.ts';
import { DroppingLines, DroppingLinesLive } from './Kitchen/DroppingLines.policy.ts';
import { FavoriteList, FavoriteListLive } from './Kitchen/FavoriteList.view.ts';
import { Favorites } from './Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from './Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunSheet, KitchenRunSheetLive } from './Kitchen/KitchenRunSheet.view.ts';
import { PlacingBoxes, PlacingBoxesLive } from './Kitchen/PlacingBoxes.policy.ts';
import { ReturningQuestion, ReturningQuestionLive } from './Kitchen/ReturningQuestion.policy.ts';
import { ShoppingList } from './Kitchen/ShoppingList.aggregate.ts';
import { ShoppingSheet, ShoppingSheetLive } from './Kitchen/ShoppingSheet.view.ts';
import { StartingOver } from './Kitchen/StartingOver.decision.ts';
import { WritingKitchen, WritingKitchenLive } from './Kitchen/WritingKitchen.policy.ts';
import { FindProduct, FindProductLive } from './Library/FindProduct.query.ts';
import { MealTips, MealTipsLive } from './Library/MealTips.query.ts';
import { OfflineManifest, OfflineManifestLive } from './Library/OfflineManifest.query.ts';
import { ProductAlternatives, ProductAlternativesLive } from './Library/ProductAlternatives.query.ts';
import { SearchProducts, SearchProductsLive } from './Library/SearchProducts.query.ts';
import { ReadingPlate, ReadingPlateLive } from './Reading/ReadingPlate.policy.ts';
import { ReturningAllowance, ReturningAllowanceLive } from './Reading/ReturningAllowance.policy.ts';

/** Everything Gloups knows and every rule it keeps. The server hosts it, and the phone runs its rules offline. */
export class Gloups extends Domain.Model('Gloups', {
  aggregates: [
    Account,
    Body,
    Day,
    ShoppingList,
    Favorites,
    Cooking,
    KitchenRun,
    CoachTurn,
    CoachThread,
    // Kept when a person goes. Any other one needs a rewrite below, and its place in `ForgetPerson`.
    Erasure,
  ],
  decisions: [
    AskingEstimate,
    EatingPlanned,
    MovingMeal,
    AskingKitchen,
    StartingOver,
    AskingCoach,
    ReservingCoachAnalysis,
    KeepingCoachGesture,
    SettingLever,
    NotingPlate,
  ],
  views: [
    Me,
    BodySheet,
    DaySheet,
    MonthBook,
    WeekPlan,
    Shelf,
    Habits,
    ShoppingSheet,
    FavoriteList,
    CookingSheet,
    KitchenRunSheet,
    CoachTurnSheet,
    Conversation,
    CoachExchange,
  ],
  policies: [
    ReviewingBudget,
    ReadingPlate,
    ReturningAllowance,
    RemovingPhotos,
    DroppingLines,
    PlacingBoxes,
    WritingKitchen,
    ReturningQuestion,
    AnsweringCoach,
    SettlingTurn,
    ClearingThread,
    Forgetting,
  ],
  sagas: [ForgetTurns, ForgetPerson],
  queries: [
    MealHistory,
    FindProduct,
    SearchProducts,
    ProductAlternatives,
    OfflineManifest,
    MealTips,
    ExportAccount,
    ExportMonth,
    ExportCoach,
  ],
  rewrites: [
    DeleteAccount,
    DeleteBody,
    DeleteDay,
    DeleteShoppingList,
    DeleteFavorites,
    DeleteCooking,
    DeleteKitchenRun,
    DeleteTurn,
    DeleteThread,
  ],
}) {}

/**
 * What the model needs to run: `Gloups.layer(GloupsHandlers)`. It asks for the
 * ports of `src/Ai` and the outside systems, which the server implements.
 */
export const GloupsHandlers = Layer.mergeAll(
  MeLive,
  BodySheetLive,
  DaySheetLive,
  MonthBookLive,
  WeekPlanLive,
  ShelfLive,
  HabitsLive,
  ShoppingSheetLive,
  FavoriteListLive,
  CookingSheetLive,
  KitchenRunSheetLive,
  CoachTurnSheetLive,
  ConversationLive,
  CoachExchangeLive,
  ReviewingBudgetLive,
  ReadingPlateLive,
  ReturningAllowanceLive,
  RemovingPhotosLive,
  DroppingLinesLive,
  PlacingBoxesLive,
  WritingKitchenLive,
  ReturningQuestionLive,
  AnsweringCoachLive,
  SettlingTurnLive,
  ClearingThreadLive,
  ForgettingLive,
  ForgetTurnsLive,
  ForgetPersonLive,
  MealHistoryLive,
  FindProductLive,
  SearchProductsLive,
  ProductAlternativesLive,
  OfflineManifestLive,
  MealTipsLive,
  ExportAccountLive,
  ExportMonthLive,
  ExportCoachLive,
);
