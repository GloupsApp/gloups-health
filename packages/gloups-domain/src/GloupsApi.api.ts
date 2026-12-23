import * as Domain from '@alchemy.run/domain';

import { Gloups } from './Gloups.model.ts';

/**
 * What the app and the web reach, each call behind `Session`. A command only
 * the server sends has no `Session`, and stays out of this list: anyone could
 * send it.
 */
export class GloupsApi extends Domain.Api('GloupsApi', {
  model: Gloups,
  commands: [
    'GiveHealthConsent',
    'SetKitchen',
    'SaveProfile',
    'WeighIn',
    'CorrectWeighIn',
    'DeleteWeighIn',
    'SyncHealth',
    'AcknowledgeReview',
    'UndoReview',
    'LogMeal',
    'EditMeal',
    'MoveMeal',
    'RemoveMeal',
    'AddFoods',
    'ResizeMealItem',
    'SwapMealItem',
    'ConfirmMealItem',
    'RemoveMealItem',
    'SplitMeal',
    'RescaleMeal',
    'SetEatenShare',
    'ConfirmCooking',
    'AskEstimate',
    'DismissReading',
    'NoteHunger',
    'NoteFast',
    'PlanMeal',
    'RemovePlan',
    'ClearPlans',
    'EatPlanned',
  ],
  views: ['Me', 'BodySheet', 'DaySheet'],
}) {}
