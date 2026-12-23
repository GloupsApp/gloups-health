import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import { ClearPlans } from '../src/Day/ClearPlans.command.ts';
import { DismissReading } from '../src/Day/DismissReading.command.ts';
import { ExpireEstimate } from '../src/Day/ExpireEstimate.command.ts';
import { FailEstimate } from '../src/Day/FailEstimate.command.ts';
import { LogMeal } from '../src/Day/LogMeal.command.ts';
import { MealPlanned, PlanMeal } from '../src/Day/PlanMeal.command.ts';
import { RecordEstimate } from '../src/Day/RecordEstimate.command.ts';
import { RemoveBoxes } from '../src/Day/RemoveBoxes.command.ts';
import { RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { RemovePlan } from '../src/Day/RemovePlan.command.ts';
import { RestartReading } from '../src/Day/RestartReading.command.ts';
import { SplitMeal } from '../src/Day/SplitMeal.command.ts';
import { SpotFood } from '../src/Day/SpotFood.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { decideDay } from '../src/Day/Day.decide.ts';
import { DayId } from '../src/Day/Day.id.ts';
import { AMealIsReadOrThere, AMealIsThereOnce, AMomentHasOnePlan, AReadingIsThereOnce } from '../src/Day/Day.rules.ts';
import { DayState, emptyDay, foldDay } from '../src/Day/Day.state.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { MealType } from '../src/rules/meal.ts';
import { Plan } from '../src/rules/planned.ts';

/*
 * The day, once for each group of its rules. All of them together make more
 * paths than the prover follows, because each list a rule reads is tried at
 * every length. Each group keeps the real `decide` and `evolve`, so what is
 * proved of it holds of the day.
 */

/** The commands that touch the plans of a day. */
const ofPlans = [RemoveMeal, DismissReading, PlanMeal, RemovePlan, ClearPlans, RemoveBoxes] as const;
/** Those that make a meal or take one away, or touch what is being read. */
const ofReadings = [
  LogMeal,
  RemoveMeal,
  SplitMeal,
  DismissReading,
  RestartReading,
  SpotFood,
  RecordEstimate,
  FailEstimate,
  ExpireEstimate,
] as const;

const { commands, events } = Day.definition;

/**
 * A meal is there once and keeps a line after every command, and those the two
 * other groups leave out touch nothing the rules of those groups read.
 */
export class DayOfMeals extends Domain.Aggregate('DayOfMeals', {
  id: DayId,
  state: DayState,
  initial: emptyDay,
  commands,
  events,
  keyOf: (command) => command.day,
  invariants: { AMealIsThereOnce },
  transitions: {
    ThePlansAreLeftAlone: ({ after, before, command }) =>
      Arr.some(ofPlans, ({ tag }) => tag === command._tag) || after.plans === before.plans,
    TheNamesAreLeftAlone: ({ after, before, command }) =>
      Arr.some(ofReadings, ({ tag }) => tag === command._tag) ||
      (after.reading === before.reading &&
        after.meals.length === before.meals.length &&
        Arr.every(after.meals, (meal, at) => meal.id === before.meals[at]?.id)),
  },
  decide: decideDay,
  evolve: foldDay,
}) {}

export class DayOfPlans extends Domain.Aggregate('DayOfPlans', {
  id: DayId,
  state: DayState,
  initial: emptyDay,
  commands: ofPlans,
  events,
  keyOf: (command) => command.day,
  invariants: { AMomentHasOnePlan },
  decide: decideDay,
  evolve: foldDay,
}) {}

export class DayOfReadings extends Domain.Aggregate('DayOfReadings', {
  id: DayId,
  state: DayState,
  initial: emptyDay,
  commands: ofReadings,
  events,
  keyOf: (command) => command.day,
  invariants: { AMealIsThereOnce, AReadingIsThereOnce, AMealIsReadOrThere },
  decide: decideDay,
  evolve: foldDay,
}) {}

const { doneMealId: _made, ...anyPlan } = Plan.fields;

/**
 * `PlanMeal` without the limits on what it accepts. The prover would try each
 * field against them, which makes more paths than it follows. What it proves of
 * any plan holds of those within the limits.
 */
class PlanAnything extends Domain.Command('PlanMeal', {
  input: { day: DayId, mealType: MealType, plan: Schema.Struct(anyPlan) },
  events: [MealPlanned],
  rejects: [NotYours],
}) {}

/** The group, with this command and no other. */
const alone = (group: Aggregate.Any, command: Aggregate.Any['definition']['commands'][number]) =>
  new Proxy(group, {
    get: (target, key): unknown =>
      key === 'definition'
        ? { ...target.definition, commands: [command === PlanMeal ? PlanAnything : command] }
        : Reflect.get(target, key),
  });

/** The readings first: they have the longest proof, which would otherwise end alone. */
export const groups: readonly Aggregate.Any[] = [DayOfReadings, DayOfMeals, DayOfPlans];

/** One command of one group: what a process proves, and the name a failure goes by. */
export const dayProofs: Readonly<Record<string, Aggregate.Any>> = Rec.fromEntries(
  Arr.flatMap(groups, (group) =>
    Arr.map(
      group.definition.commands,
      (command) => [`${group.aggregateName}.${command.tag}`, alone(group, command)] as const,
    ),
  ),
);
