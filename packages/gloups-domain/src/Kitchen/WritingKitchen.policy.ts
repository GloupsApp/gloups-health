import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { AiFailure } from '../Ai/Failure.ts';
import type { MealIdea, WeekMeal } from '../Ai/MealIdea.ts';
import { type BatchBrief, PlanWriter } from '../Ai/PlanWriter.ts';
import type { Written } from '../Ai/Written.ts';
import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dayOf } from '../Day/Day.id.ts';
import { PlanMeal } from '../Day/PlanMeal.command.ts';
import { personOf } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { momentTargets, sessionMinutes } from '../rules/batch.ts';
import type { Language } from '../rules/language.ts';
import { planOf } from '../rules/planned.ts';
import { ceilingKcal } from '../rules/slot-target.ts';
import { KitchenAsked } from './AskKitchen.command.ts';
import { Cooking } from './Cooking.aggregate.ts';
import type { SessionRequest, Slot } from './CookingSession.ts';
import { DraftBatch } from './DraftBatch.command.ts';
import { EndRun, type RunEnded } from './EndRun.command.ts';
import { ExpireRun } from './ExpireRun.command.ts';
import { FailRun } from './FailRun.command.ts';
import { fittedLines, fittedPlan } from './fitted.ts';
import { makeKitchenBrief } from './kitchen-brief.ts';
import { KitchenRun } from './KitchenRun.aggregate.ts';
import { type KitchenRunId, runName } from './KitchenRun.id.ts';
import type { RunState } from './KitchenRun.state.ts';
import { RedraftDish } from './RedraftDish.command.ts';
import { RestartRun } from './RestartRun.command.ts';
import { ShoppingList } from './ShoppingList.aggregate.ts';
import { StockUp } from './StockUp.command.ts';
import type { Part, RunFailure, Wish } from './Wish.ts';
import { WritePart } from './WritePart.command.ts';

const MAX_IDEAS = 3;
/** A run that keeps dying must not keep paying for the same answer. */
const MAX_ATTEMPTS = 2;

/**
 * Has the model write the meals a person asked for, and hands each over as soon
 * as it is written. Nobody has to stay: a week lands on its days, and a session
 * among the proposals, with the app closed.
 */
export class WritingKitchen extends Domain.Policy('WritingKitchen', { from: KitchenRun, on: [KitchenAsked] }) {}

/** The run was stopped, or another attempt took over: what this one still writes goes nowhere. */
class RunOver extends Schema.TaggedError<RunOver, { readonly brand: unique symbol }>()('RunOver', {}) {}

/** One attempt at a run, and all it can say of it. */
interface Attempt {
  readonly run: KitchenRunId;
  readonly attempt: number;
  readonly person: PersonId;
  readonly language: Language;
  readonly now: number;
  /** The run as this attempt found it. */
  readonly found: RunState;
  /** The name of the next command it sends. */
  readonly named: () => { readonly commandId: string };
  /** Fails once nothing it writes counts any more. */
  readonly checkOpen: Effect.Effect<void, RunOver>;
  readonly restart: Effect.Effect<void>;
  readonly write: (part: Part) => Effect.Effect<void, RunOver>;
  readonly end: (outcome: RunEnded['outcome']) => Effect.Effect<void>;
  readonly fail: (reason: RunFailure) => Effect.Effect<void>;
}

/** Reads an answer to its end, each piece as it comes, and gives the whole of it. */
const follow = Effect.fnUntraced(function* <Piece, Whole, E>(
  answer: Stream.Stream<Written<Piece, Whole>, AiFailure>,
  on: { readonly part: (part: Piece) => Effect.Effect<void, E>; readonly restarted: Effect.Effect<void> },
) {
  const last = yield* answer.pipe(
    Stream.tap((written) => {
      if (written._tag === 'Part') return on.part(written.part);
      return written._tag === 'Restarted' ? on.restarted : Effect.void;
    }),
    Stream.runLast,
  );
  const written = Option.getOrNull(last);
  // Never so: an answer ends with the whole of it, or fails.
  if (written?._tag !== 'Done') return yield* AiFailure.make({ code: 'ai_unreadable' });
  return written.value;
});

/** Meals already handed over stand, even when the rest of the answer could not be read. */
const standing =
  (isKept: () => boolean) =>
  <A, E, R>(answer: Effect.Effect<readonly A[], E | AiFailure, R>) =>
    Effect.catchIf(
      answer,
      (error) => Schema.is(AiFailure)(error) && error.code === 'ai_unreadable' && isKept(),
      () => Effect.succeed([]),
    );

type MealPart = Extract<Part, { readonly _tag: 'Meal' }>;

const mealPart = ({ date, mealType }: Slot, meal: WeekMeal): MealPart => {
  const { carbG, fatG, fiberG, ingredients, minutes, proteinG, steps, title, totalKcal, why } = meal;
  const plan = planOf({
    title,
    totalKcal,
    proteinG,
    carbG,
    fatG,
    fiberG,
    minutes,
    ingredients,
    steps,
    description: why,
  });
  return { _tag: 'Meal', date, plan: { ...fittedPlan(plan), mealType, doneMealId: null } };
};

/** The policy, and how long after the question a run is over, whatever became of its answer. */
export const writingKitchen = (deadline: Duration.Input) => WritingKitchen.toLayer(
  Effect.gen(function* () {
    const runs = yield* KitchenRun;
    const cookings = yield* Cooking;
    const days = yield* Day;
    const lists = yield* ShoppingList;
    const writer = yield* PlanWriter;
    const brief = yield* makeKitchenBrief;

    const writeIdeas = Effect.fn('writeIdeas')(function* (at: Attempt, slot: Slot) {
      const [open] = yield* brief.openSlots({ ...at, slots: [slot] });
      if (open === undefined) return yield* at.end('full');
      const ceiling = ceilingKcal(open.target);
      const known = yield* brief.ofPerson(at);

      let kept = 0;
      // A meal that does not fit is not an idea, whatever the model believes.
      const keep = (idea: MealIdea) => {
        if (idea.totalKcal > ceiling || kept >= MAX_IDEAS) return Effect.void;
        kept += 1;
        return at.write({ _tag: 'Idea', idea });
      };
      const { language, person } = at;
      const ideas = yield* follow(writer.ideas({ person, language, ...known, ...open }), {
        part: keep,
        restarted: Effect.andThen(
          at.restart,
          Effect.sync(() => {
            kept = 0;
          }),
        ),
      }).pipe(standing(() => kept > 0));
      if (kept === 0) yield* Effect.forEach(ideas, keep, { concurrency: 1, discard: true });
      yield* at.end('done');
    });

    /** Puts a meal of the week on its day, and what it needs on the list. Named by its moment, so it is done once. */
    const place = Effect.fn('place')(
      function* ({ person, run }: Attempt, { date, plan }: MealPart) {
        const { doneMealId: _made, mealType, ...meal } = plan;
        const named = { commandId: `${run}:${date}:${mealType}` };
        yield* days.send(PlanMeal.make({ day: dayOf(person, date), mealType, plan: meal }), named);
        yield* lists.send(
          StockUp.make({
            person,
            lines: fittedLines(Arr.map(plan.ingredients, (line) => ({ ...line, usedFor: null }))),
            plannedFor: { date, mealType, title: plan.title },
            batchId: null,
            weekId: runName(run),
          }),
          named,
        );
        // Whoever asked for the week asks for all that follows.
      },
      (placing, { person }) => Effect.provideService(placing, CurrentPerson, { personId: person }),
    );

    const writeWeek = Effect.fn('writeWeek')(function* (at: Attempt, slots: readonly Slot[]) {
      const placed = Arr.flatMap(at.found.parts, (part) => (part._tag === 'Meal' ? [part] : []));
      // The attempt before may have died between writing one of them and placing it.
      yield* Effect.forEach(placed, (part) => place(at, part), { concurrency: 1, discard: true });

      const empty = Arr.filter(
        slots,
        ({ date, mealType }) => !Arr.some(placed, (part) => part.date === date && part.plan.mealType === mealType),
      );
      const open = yield* brief.openSlots({ ...at, slots: empty });
      if (open.length === 0) return yield* at.end(placed.length === 0 ? 'full' : 'done');
      const known = yield* brief.ofPerson(at);

      const filled = new Set<number>();
      const keep = (meal: WeekMeal) => {
        const slot = open[meal.slot];
        if (slot === undefined || filled.has(meal.slot) || meal.totalKcal > ceilingKcal(slot.target))
          return Effect.void;
        filled.add(meal.slot);
        const part = mealPart(slot, meal);
        // Stopped halfway, it would be a meal said to be planned that is not, or whose shopping is missing.
        return at.write(part).pipe(Effect.andThen(place(at, part)), Effect.uninterruptible);
      };
      const { language, person } = at;
      const meals = yield* follow(writer.week({ person, language, ...known, slots: open }), {
        part: keep,
        // A moment already filled stays so: the second answer fills the others.
        restarted: Effect.void,
      }).pipe(standing(() => placed.length + filled.size > 0));
      yield* Effect.forEach(meals, keep, { concurrency: 1, discard: true });
      yield* at.end('done');
    });

    const isWritten = Effect.fn('isWritten')(function* ({ person, run }: Attempt) {
      const { current, draft } = yield* cookings.get(person);
      return Arr.some([draft, current], (one) => one !== null && one.writtenBy === runName(run));
    });

    /** Writes the dishes of a session, or the one that takes the place of another. */
    const writeDishes = Effect.fn('writeDishes')(function* (
      at: Attempt,
      { swap, ...request }: SessionRequest & Pick<BatchBrief, 'swap'>,
    ) {
      const [{ budget, skipped }, known] = yield* Effect.all([brief.ordinaryDay(at), brief.ofPerson(at)], {
        concurrency: 'unbounded',
      });
      const { cookDate, inBox, people, slots } = request;
      const moments = momentTargets({ slots, cookDate, budget, skipped });
      const minutes = sessionMinutes(moments, inBox);
      const { language, person } = at;
      const asked = { person, language, ...known, cookDate, moments, minutes, people, inBox };
      const plan = yield* follow(writer.batch(swap === undefined ? asked : { ...asked, swap }), {
        part: (recipe) => at.write({ _tag: 'Dish', recipe }),
        restarted: at.restart,
      });
      // A person who stopped it meanwhile wants no proposal in the place of the one they have.
      yield* at.checkOpen;
      return { plan, minutes };
    });

    const writeBatch = Effect.fn('writeBatch')(function* (at: Attempt, request: SessionRequest) {
      const written = yield* isWritten(at);
      if (!written) {
        const { minutes, plan } = yield* writeDishes(at, request);
        const { person, run } = at;
        yield* cookings.send(DraftBatch.make({ person, batchId: runName(run), request, minutes, plan }), at.named());
      }
      yield* at.end('done');
    });

    const writeDish = Effect.fn('writeDish')(function* (
      at: Attempt,
      { batchId, index }: { readonly batchId: string; readonly index: number },
    ) {
      const written = yield* isWritten(at);
      if (written) return yield* at.end('done');
      const { person, run } = at;
      const { draft } = yield* cookings.get(person);
      if (draft === null || draft.id !== batchId) return yield* at.fail('batch_not_found');

      const { cookDate, inBox, people, recipes, shopping, slots, steps } = draft;
      const { plan: dish } = yield* writeDishes(at, {
        cookDate,
        inBox,
        people,
        slots,
        swap: { index, plan: { recipes, steps, shopping } },
      });
      const { events } = yield* cookings.send(
        RedraftDish.make({ person, batchId, index, dish, writtenBy: runName(run) }),
        at.named(),
      );
      // Said yes to, or thrown away, while the model was writing.
      yield* events.length === 0 ? at.fail('batch_not_found') : at.end('done');
    });

    const answer = (at: Attempt, wish: Wish) => {
      switch (wish._tag) {
        case 'Ideas':
          return writeIdeas(at, wish);
        case 'Week':
          return writeWeek(at, wish.slots);
        case 'Batch': {
          const { _tag: _wish, ...request } = wish;
          return writeBatch(at, request);
        }
        case 'Dish':
          return writeDish(at, wish);
      }
    };

    return Effect.fn(function* ({ envelope, event: { language, wish }, source: { id: run } }) {
      const found = yield* runs.get(run);
      if (found.status !== 'writing') return;
      // Counted from the question: an attempt after the first does not put it off.
      const deadlineAt = DateTime.addDuration(envelope.at, deadline);
      yield* runs.schedule(ExpireRun.make({ run }), { at: deadlineAt, commandId: `${run}:deadline` });

      const person = personOf(run);
      const attempt = found.attempt + 1;
      let sent = 0;
      // Named after the attempt: the next one writes other words, and a name is never used for two.
      const named = () => {
        sent += 1;
        return { commandId: `${run}:${attempt}:${sent}` };
      };
      const checkOpen = Effect.gen(function* () {
        const { attempt: current, status } = yield* runs.get(run);
        if (status !== 'writing' || current !== attempt) return yield* RunOver.make();
      });
      const at: Attempt = {
        run,
        attempt,
        person,
        language,
        now: DateTime.toEpochMillis(envelope.at),
        found,
        named,
        checkOpen,
        restart: Effect.suspend(() => runs.send(RestartRun.make({ run, attempt }), named())).pipe(Effect.orDie),
        write: Effect.fnUntraced(function* (part) {
          const { events } = yield* runs.send(WritePart.make({ run, attempt, part }), named()).pipe(Effect.orDie);
          if (events.length === 0) return yield* RunOver.make();
        }),
        end: (outcome) => runs.send(EndRun.make({ run, attempt, outcome }), named()).pipe(Effect.orDie),
        fail: (reason) => runs.send(FailRun.make({ run, attempt, reason }), named()).pipe(Effect.orDie),
      };

      yield* at.restart;
      if (attempt > MAX_ATTEMPTS) return yield* at.fail('ai_failed');
      yield* answer(at, wish).pipe(
        Effect.catchTag('AiFailure', ({ code }) => at.fail(code)),
        // A model thinking in silence writes nothing to refuse, so the run is looked at too.
        Effect.raceFirst(Effect.repeat(checkOpen, Schedule.spaced('1 second'))),
        Effect.catchTag('RunOver', () => Effect.void),
      );
    }, Effect.orDie);
  }),
);

export const WritingKitchenLive = writingKitchen('5 minutes');
