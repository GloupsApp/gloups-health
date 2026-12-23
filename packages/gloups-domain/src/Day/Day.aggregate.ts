import * as Domain from '@alchemy.run/domain';

import { AddFoods } from './AddFoods.command.ts';
import { EstimateAsked } from './AskEstimate.command.ts';
import { ClearPlans } from './ClearPlans.command.ts';
import { ConfirmCooking } from './ConfirmCooking.command.ts';
import { ConfirmMealItem } from './ConfirmMealItem.command.ts';
import { decideDay } from './Day.decide.ts';
import { DayId } from './Day.id.ts';
import { AMealIsReadOrThere, AMealIsThereOnce, AMomentHasOnePlan, AReadingIsThereOnce } from './Day.rules.ts';
import { DayState, emptyDay, foldDay } from './Day.state.ts';
import { DismissReading } from './DismissReading.command.ts';
import { PlanEaten } from './EatPlanned.command.ts';
import { EditMeal } from './EditMeal.command.ts';
import { ExpireEstimate } from './ExpireEstimate.command.ts';
import { FailEstimate } from './FailEstimate.command.ts';
import { LogMeal } from './LogMeal.command.ts';
import { MealMovedAway } from './MoveMeal.command.ts';
import { NoteFast } from './NoteFast.command.ts';
import { NoteHunger } from './NoteHunger.command.ts';
import { PlanMeal } from './PlanMeal.command.ts';
import { RecordEstimate } from './RecordEstimate.command.ts';
import { RemoveBoxes } from './RemoveBoxes.command.ts';
import { RemoveMeal } from './RemoveMeal.command.ts';
import { RemoveMealItem } from './RemoveMealItem.command.ts';
import { RemovePlan } from './RemovePlan.command.ts';
import { RescaleMeal } from './RescaleMeal.command.ts';
import { ResizeMealItem } from './ResizeMealItem.command.ts';
import { RestartReading } from './RestartReading.command.ts';
import { SetEatenShare } from './SetEatenShare.command.ts';
import { SplitMeal } from './SplitMeal.command.ts';
import { SpotFood } from './SpotFood.command.ts';
import { SwapMealItem } from './SwapMealItem.command.ts';

/** One calendar day of one person: what they ate, what is being read, and what is planned. */
export class Day extends Domain.Aggregate('Day', {
  id: DayId,
  state: DayState,
  initial: emptyDay,
  commands: [
    LogMeal,
    EditMeal,
    RemoveMeal,
    AddFoods,
    ResizeMealItem,
    SwapMealItem,
    ConfirmMealItem,
    RemoveMealItem,
    SplitMeal,
    RescaleMeal,
    SetEatenShare,
    ConfirmCooking,
    DismissReading,
    RestartReading,
    SpotFood,
    RecordEstimate,
    FailEstimate,
    ExpireEstimate,
    NoteHunger,
    NoteFast,
    PlanMeal,
    RemovePlan,
    ClearPlans,
    RemoveBoxes,
  ],
  events: [EstimateAsked, MealMovedAway, PlanEaten],
  keyOf: (command) => command.day,
  invariants: { AMealIsThereOnce, AMomentHasOnePlan, AReadingIsThereOnce, AMealIsReadOrThere },
  decide: decideDay,
  evolve: foldDay,
}) {}
