import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { QuestionReturned } from '../src/Account/ReturnAllowance.command.ts';
import type { BatchBrief } from '../src/Ai/PlanWriter.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { type DayId, dayOf } from '../src/Day/Day.id.ts';
import { PlanEaten } from '../src/Day/EatPlanned.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { PlanRemoved, RemovePlan } from '../src/Day/RemovePlan.command.ts';
import { DeleteCooking } from '../src/Erasure/Forget.rewrite.ts';
import { AskKitchen, KitchenAsked, KitchenRunStarted, RecipeNotFound } from '../src/Kitchen/AskKitchen.command.ts';
import { BatchNotFound } from '../src/Kitchen/BatchNotFound.rejection.ts';
import { BatchCalledOff, CallOffBatch } from '../src/Kitchen/CallOffBatch.command.ts';
import { BatchConfirmed, ConfirmBatch } from '../src/Kitchen/ConfirmBatch.command.ts';
import { currentAt, draftAt } from '../src/Kitchen/Cooking.state.ts';
import type { CookingSession } from '../src/Kitchen/CookingSession.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { CookingSheet } from '../src/Kitchen/CookingSheet.view.ts';
import { BatchDrafted, DraftBatch } from '../src/Kitchen/DraftBatch.command.ts';
import { RunEnded } from '../src/Kitchen/EndRun.command.ts';
import { RunFailed } from '../src/Kitchen/FailRun.command.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { PlacingBoxes, PlacingBoxesLive } from '../src/Kitchen/PlacingBoxes.policy.ts';
import { ShoppingItemsRemoved } from '../src/Kitchen/RemoveShoppingItems.command.ts';
import { RunRestarted } from '../src/Kitchen/RestartRun.command.ts';
import { PantrySet } from '../src/Kitchen/ChangePantry.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { StartOver } from '../src/Kitchen/StartOver.command.ts';
import { ShoppingItemsAdded } from '../src/Kitchen/StockUp.command.ts';
import { PartWritten } from '../src/Kitchen/WritePart.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { type BatchBox, boxPlan, CURRENT_MS, dealBoxes, DRAFT_MS, replaceDish } from '../src/rules/batch.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import { dishOf } from '../src/rules/planned.ts';
import { alex, asAlex, asSam, sam, tuesday } from './Day.fixtures.ts';
import {
  account,
  answering,
  cooking,
  dahl,
  dishes,
  known,
  now,
  request,
  shopping,
  story,
  storyTold,
  storyWith,
  toldBatch,
} from './Kitchen.fixtures.ts';
import { toldLate } from './told-late.ts';

const wednesday = dayOf(sam, '2026-12-23');
const runId = KitchenRunId.make('sam.b-1');
const run = KitchenRun.ref(runId);
const swapId = KitchenRunId.make('sam.b-2');
const swapRun = KitchenRun.ref(swapId);
const swap = AskKitchen.make({ run: swapId, wish: { _tag: 'Dish', batchId: 'b-1', index: 0 }, language: 'fr' });

const { cookDate, slots } = request;
const session: CookingSession = {
  id: 'b-1',
  writtenBy: 'b-1',
  ...request,
  minutes: 90,
  ...dishes,
  boxes: dealBoxes({ recipes: dishes.recipes, slots, cookDate }),
};
const drafted = BatchDrafted.make({ batch: session });
const confirmed = BatchConfirmed.make({ batch: session, language: 'fr' });
const confirm = ConfirmBatch.make({ person: sam, batchId: 'b-1', language: 'fr' });
const callOff = CallOffBatch.make({ person: sam, batchId: 'b-1' });

const boxed = ({ mealType, recipe: index, storage }: BatchBox, batchId = 'b-1') => {
  const recipe = dishes.recipes[index];
  if (recipe === undefined) throw new RangeError('no such dish');
  const plan = boxPlan({ batchId, recipe, storage, language: 'fr' });
  return MealPlanned.make({ plan: { ...plan, mealType, doneMealId: null } });
};
const boxesOn = (day: DayId) =>
  Arr.map(
    Arr.filter(session.boxes, ({ date }) => dayOf(sam, date) === day),
    (box) => boxed(box),
  );

const line = { checked: false, plannedFor: null, weekId: null, batchId: 'b-1' };
const beans = {
  id: 'b-1:shopping.0',
  name: 'Haricots rouges',
  quantity: '2 boîtes',
  alternative: null,
  usedFor: 'Chili sin carne',
  ...line,
};
const chicken = {
  id: 'b-1:shopping.1',
  name: 'Filets de poulet',
  quantity: '300 g',
  alternative: 'escalopes de dinde',
  usedFor: 'Poulet rôti',
  ...line,
};
const bought = ShoppingItemsAdded.make({ items: [beans, chicken] });

/** The session said yes to, its boxes on their days and its shopping on the list. */
const underWay = [
  Story.given(cooking, drafted, confirmed),
  Story.given(Day.ref(tuesday), ...boxesOn(tuesday)),
  Story.given(Day.ref(wednesday), ...boxesOn(wednesday)),
  Story.given(shopping, bought),
] as const;

const asked = (id: string) => QuestionReserved.make({ runId: `kitchen/${id}`, week: '2026-12-21' });

/** A session, its days and its list, with nobody to write one. */
class Placing extends Domain.Model('Placing', {
  aggregates: [Cooking, Day, ShoppingList],
  policies: [PlacingBoxes],
  rewrites: [DeleteCooking],
}) {}

/** What puts the boxes there is told of a session only once this was done. */
const placing = <E, R>(meanwhile: Effect.Effect<unknown, E, R>) =>
  Story.make(Placing, { layer: toldLate({ policy: PlacingBoxes, live: PlacingBoxesLive, meanwhile }) });

describe('a cooking session', () => {
  it.effect('is written dish by dish, then proposed, with nothing planned', () => {
    const { answer, briefs } = answering<BatchBrief, (typeof dishes.recipes)[number], typeof dishes>({
      whole: dishes,
      pieces: dishes.recipes,
    });
    return storyWith({ batch: answer })(
      ...known(),
      Story.when(AskKitchen.make({ run: runId, wish: { _tag: 'Batch', ...request }, language: 'fr' })),
      Story.then(
        run,
        KitchenAsked.make({ wish: { _tag: 'Batch', ...request }, language: 'fr' }),
        RunRestarted.make({ attempt: 1 }),
        ...Arr.map(dishes.recipes, (recipe) => PartWritten.make({ part: { _tag: 'Dish', recipe } })),
        RunEnded.make({ outcome: 'done' }),
      ),
      Story.then(cooking, KitchenRunStarted.make({ run: runId }), drafted),
      Story.then(account, asked('b-1')),
      Story.then(Day.ref(tuesday)),
      Story.then(shopping),
      Story.view(CookingSheet, cooking, ({ current, draft, runs }) => {
        expect(current).toBeNull();
        expect(draft).toMatchObject({ id: 'b-1', people: 3, minutes: 90, draftedAt: now });
        expect(draft?.boxes).toHaveLength(4);
        expect(runs).toEqual([runId]);
        const brief = briefs.at(-1);
        expect(brief).toMatchObject({ person: sam, language: 'fr', cookDate, people: 3, minutes: 90, inBox: false });
        // A box is the size of the same meal cooked on an ordinary day.
        expect(brief?.moments).toMatchObject([
          { mealType: 'lunch', boxes: 2, fridgeBoxes: 2, dishes: 1 },
          { mealType: 'dinner', boxes: 2, fridgeBoxes: 2, dishes: 1 },
        ]);
      }),
    );
  });

  it.effect('takes less time when it cooks in the box', () => {
    const { answer, briefs } = answering<BatchBrief, never, typeof dishes>({ whole: dishes, pieces: [] });
    const wish = {
      _tag: 'Batch',
      ...request,
      inBox: true,
      slots: Arr.filter(slots, ({ mealType }) => mealType === 'lunch'),
    } as const;
    return storyWith({ batch: answer })(
      ...known(),
      Story.when(AskKitchen.make({ run: runId, wish, language: 'fr' })),
      Story.then(
        run,
        KitchenAsked.make({ wish, language: 'fr' }),
        RunRestarted.make({ attempt: 1 }),
        RunEnded.make({ outcome: 'done' }),
      ),
      Story.then(
        cooking,
        KitchenRunStarted.make({ run: runId }),
        BatchDrafted.make({
          batch: {
            ...session,
            inBox: true,
            minutes: 45,
            slots: wish.slots,
            boxes: dealBoxes({ recipes: dishes.recipes, slots: wish.slots, cookDate }),
          },
        }),
      ),
      Story.then(account, asked('b-1')),
      Story.view(CookingSheet, cooking, () => {
        expect(briefs.at(-1)).toMatchObject({ inBox: true, minutes: 45 });
      }),
    );
  });

  it.effect('joins the days and the list on yes, once however often it is said', () =>
    story(
      asSam,
      Story.given(shopping, PantrySet.make({ pantry: ['riz'] })),
      Story.given(cooking, drafted),
      Story.when(confirm),
      Story.then(cooking, confirmed),
      Story.then(Day.ref(tuesday), ...boxesOn(tuesday)),
      Story.then(Day.ref(wednesday), ...boxesOn(wednesday)),
      Story.then(shopping, bought),
      Story.when(confirm),
      Story.then(cooking),
      Story.then(Day.ref(tuesday)),
      Story.then(shopping),
      Story.state(Day.ref(tuesday), (day) => {
        expect(day.plans[0]?.note).toBe('Au frigo. 3 min in the microwave. Au moment de manger: a little coriander.');
      }),
      Story.view(CookingSheet, cooking, ({ current, draft }) => {
        expect(draft).toBeNull();
        expect(current?.id).toBe('b-1');
      }),
    ),
  );

  it.effect('puts nothing anywhere when who said yes was forgotten before it could', () => {
    const forget = Cooking.use((cookings) => cookings.rewrite(sam, DeleteCooking.make()));
    return placing(forget)(
      asSam,
      Story.given(cooking, drafted),
      Story.when(confirm),
      Story.state(cooking, Cooking.definition.initial),
      Story.then(Day.ref(tuesday)),
      Story.then(Day.ref(wednesday)),
      Story.then(shopping),
    );
  });

  it.effect('still finds its days when another was said yes to before it could', () => {
    const { minutes, recipes, steps } = session;
    const first = { ...session, shopping: [] };
    const slots = [{ date: '2026-12-28', mealType: 'lunch' }] as const;
    const second = {
      ...first,
      id: 'b-2',
      writtenBy: 'b-2',
      slots,
      boxes: dealBoxes({ recipes, slots, cookDate }),
    };
    const plan = { recipes, steps, shopping: [] };
    const draft = DraftBatch.make({ person: sam, batchId: 'b-2', minutes, request: { ...request, slots }, plan });
    const yes = ConfirmBatch.make({ person: sam, batchId: 'b-2', language: 'fr' });
    const another = Cooking.use((cookings) =>
      Effect.andThen(cookings.send(draft, { commandId: 'draft' }), cookings.send(yes, { commandId: 'yes' })),
    );
    return placing(another)(
      asSam,
      Story.given(cooking, BatchDrafted.make({ batch: first })),
      Story.when(confirm),
      Story.then(
        cooking,
        BatchConfirmed.make({ batch: first, language: 'fr' }),
        BatchDrafted.make({ batch: second }),
        BatchConfirmed.make({ batch: second, language: 'fr' }),
      ),
      Story.then(Day.ref(tuesday), ...boxesOn(tuesday)),
      Story.then(Day.ref(wednesday), ...boxesOn(wednesday)),
      Story.then(Day.ref(dayOf(sam, '2026-12-28')), ...Arr.map(second.boxes, (box) => boxed(box, 'b-2'))),
    );
  });

  it.effect('called off with a box eaten, leaves that one and the shopping', () =>
    story(
      asSam,
      ...underWay,
      Story.given(Day.ref(tuesday), PlanEaten.make({ mealType: 'lunch', mealId: 'm-1' })),
      Story.when(callOff),
      Story.then(cooking, BatchCalledOff.make({ batchId: 'b-1', dates: ['2026-12-22', '2026-12-23'] })),
      Story.then(Day.ref(tuesday), PlanRemoved.make({ mealType: 'dinner' })),
      Story.then(Day.ref(wednesday), PlanRemoved.make({ mealType: 'lunch' }), PlanRemoved.make({ mealType: 'dinner' })),
      Story.then(shopping),
      Story.when(callOff),
      Story.rejected(BatchNotFound.make()),
      Story.when(confirm),
      Story.rejected(BatchNotFound.make()),
    ),
  );

  it.effect('is one proposal at a time, gone once it is thrown away', () => {
    const later = { ...session, id: 'b-9', writtenBy: 'b-9' };
    return story(
      asSam,
      Story.given(cooking, drafted, BatchDrafted.make({ batch: later })),
      Story.when(callOff),
      Story.rejected(BatchNotFound.make()),
      Story.when(CallOffBatch.make({ person: sam, batchId: 'b-9' })),
      Story.then(cooking, BatchCalledOff.make({ batchId: 'b-9', dates: [] })),
      Story.state(cooking, { draft: null, current: null }),
    );
  });

  it('is a proposal for two hours, and under way for a week', () => {
    const { boxes: _boxes, ...rest } = session;
    const cookingAt = { draft: { ...rest, boxes: [], draftedAt: now }, current: session, runs: [] };
    expect(draftAt({ cooking: cookingAt, now: now + DRAFT_MS })).not.toBeNull();
    expect(draftAt({ cooking: cookingAt, now: now + DRAFT_MS + 1 })).toBeNull();
    const cooked = Date.UTC(2026, 11, 21);
    expect(currentAt({ cooking: cookingAt, now: cooked + CURRENT_MS })).not.toBeNull();
    expect(currentAt({ cooking: cookingAt, now: cooked + CURRENT_MS + DAY_MS })).toBeNull();
  });

  it.effect('belongs to one person', () =>
    story(
      asAlex,
      Story.given(cooking, drafted),
      Story.when(confirm),
      Story.rejected(NotYours.make()),
      Story.when(callOff),
      Story.rejected(NotYours.make()),
      Story.when(swap),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('another dish', () => {
  const plan = replaceDish({ plan: dishes, index: 0, dish: dahl });
  if (plan === null) throw new RangeError('no such dish');
  const redrafted = BatchDrafted.make({
    batch: { ...session, ...plan, writtenBy: 'b-2', boxes: dealBoxes({ recipes: plan.recipes, slots, cookDate }) },
  });

  it.effect('takes the place of one, and leaves the others', () => {
    const { answer, briefs } = answering<BatchBrief, (typeof dahl.recipes)[number], typeof dahl>({
      whole: dahl,
      pieces: dahl.recipes,
    });
    return storyWith({ batch: answer })(
      ...known(),
      Story.given(cooking, drafted),
      Story.when(swap),
      Story.then(
        swapRun,
        KitchenAsked.make({ wish: swap.wish, language: 'fr' }),
        RunRestarted.make({ attempt: 1 }),
        ...Arr.map(dahl.recipes, (recipe) => PartWritten.make({ part: { _tag: 'Dish', recipe } })),
        RunEnded.make({ outcome: 'done' }),
      ),
      Story.then(cooking, KitchenRunStarted.make({ run: swapId }), redrafted),
      Story.then(account, asked('b-2')),
      Story.view(CookingSheet, cooking, ({ draft }) => {
        expect(briefs.at(-1)?.swap).toEqual({ index: 0, plan: dishes });
        // It keeps the moment and the boxes of the dish before it.
        expect(draft?.recipes).toMatchObject([
          { title: 'Dahl de lentilles', portions: 2 },
          { title: 'Poulet rôti, patates douces' },
        ]);
        expect(Arr.map(draft?.steps ?? [], ({ text }) => text)).toEqual([
          'Roast the chicken',
          'Cook the lentils',
          'Fill the boxes',
        ]);
        expect(Arr.map(draft?.shopping ?? [], ({ name }) => name)).toEqual(['Filets de poulet', 'Lentilles corail']);
        expect(draft?.boxes).toHaveLength(4);
      }),
    );
  });

  it.effect('is refused before the model is asked, for a proposal or a dish that is not there', () =>
    story(
      asSam,
      Story.when(swap),
      Story.rejected(BatchNotFound.make()),
      Story.given(cooking, drafted),
      Story.when(AskKitchen.make({ ...swap, wish: { _tag: 'Dish', batchId: 'b-1', index: 2 } })),
      Story.rejected(RecipeNotFound.make()),
      Story.then(account),
    ),
  );

  it.effect('comes too late for a session said yes to meanwhile, and costs nothing', () =>
    storyTold({ batch: dahl })(
      ...known(),
      Story.given(cooking, drafted),
      Story.when(swap),
      Story.when(confirm),
      ...toldBatch('done'),
      Story.then(
        swapRun,
        KitchenAsked.make({ wish: swap.wish, language: 'fr' }),
        RunRestarted.make({ attempt: 1 }),
        RunFailed.make({ reason: 'batch_not_found' }),
      ),
      Story.then(cooking, KitchenRunStarted.make({ run: swapId }), confirmed),
      Story.then(account, asked('b-2'), QuestionReturned.make({ runId: 'kitchen/b-2', wasted: true })),
      Story.then(Day.ref(tuesday), ...boxesOn(tuesday)),
      Story.then(Day.ref(wednesday), ...boxesOn(wednesday)),
      Story.then(
        shopping,
        ShoppingItemsAdded.make({
          items: [beans, chicken, { ...beans, id: 'b-1:shopping.2', name: 'Riz basmati', quantity: '400 g' }],
        }),
      ),
    ),
  );
});

describe('starting a week over', () => {
  const week = [tuesday, wednesday];
  const typed = { ...line, batchId: null, usedFor: null, quantity: null, alternative: null };
  const parsley = { ...typed, id: 'i-1', name: 'Parsley' };
  const snack = { date: '2026-12-22', mealType: 'snack', title: 'Skyr' } as const;
  const skyr = { ...typed, id: 'i-2', name: 'Skyr', plannedFor: snack };
  const tart = { ...typed, id: 'i-3', name: 'Apples', plannedFor: { ...snack, date: '2026-12-28', title: 'Tart' } };
  const planned = MealPlanned.make({
    plan: {
      ...boxPlan({ batchId: 'b-1', recipe: dahl.recipes[0]!, storage: 'fridge', language: 'en' }),
      batchId: null,
      title: 'Skyr',
      mealType: 'snack',
    },
  });

  const over = BatchCalledOff.make({ batchId: 'b-1', dates: ['2026-12-22', '2026-12-23'] });

  it.effect('leaves nothing planned there, nothing to buy for it, and no session', () =>
    story(
      asSam,
      ...underWay,
      Story.given(Day.ref(tuesday), planned),
      Story.given(shopping, ShoppingItemsAdded.make({ items: [parsley, skyr, tart] })),
      Story.when(StartOver.make({ person: sam, days: [...week, tuesday] })),
      Story.then(
        Day.ref(tuesday),
        PlanRemoved.make({ mealType: 'lunch' }),
        PlanRemoved.make({ mealType: 'dinner' }),
        PlanRemoved.make({ mealType: 'snack' }),
      ),
      Story.then(Day.ref(wednesday), PlanRemoved.make({ mealType: 'lunch' }), PlanRemoved.make({ mealType: 'dinner' })),
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: [beans.id, chicken.id, 'i-2'] })),
      Story.then(cooking, over),
      Story.when(StartOver.make({ person: sam, days: week })),
      Story.then(Day.ref(tuesday)),
      Story.then(shopping),
      Story.then(cooking),
    ),
  );

  it.effect('ends a session whose boxes were taken off by hand, some or all', () => {
    const byHand = (day: DayId, mealType: 'lunch' | 'dinner') => {
      const box = Option.getOrThrow(Arr.findFirst(boxesOn(day), ({ plan }) => plan.mealType === mealType));
      return Story.when(RemovePlan.make({ day, mealType, dish: dishOf(box.plan) }));
    };
    const ends = (...removed: ReturnType<typeof byHand>[]) =>
      story(
        asSam,
        ...underWay,
        ...removed,
        Story.when(StartOver.make({ person: sam, days: week })),
        ...Arr.map(week, (day) =>
          Story.then(Day.ref(day), PlanRemoved.make({ mealType: 'lunch' }), PlanRemoved.make({ mealType: 'dinner' })),
        ),
        Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: [beans.id, chicken.id] })),
        Story.then(cooking, over),
        Story.state(cooking, ({ current }) => expect(current).toBeNull()),
      );
    const one = byHand(wednesday, 'lunch');
    return Effect.andThen(
      ends(one),
      ends(one, byHand(wednesday, 'dinner'), byHand(tuesday, 'lunch'), byHand(tuesday, 'dinner')),
    );
  });

  it.effect('keeps what was eaten, and a session with a box elsewhere', () =>
    story(
      asSam,
      ...underWay,
      Story.given(Day.ref(tuesday), PlanEaten.make({ mealType: 'lunch', mealId: 'm-1' })),
      Story.when(StartOver.make({ person: sam, days: [tuesday] })),
      Story.then(Day.ref(tuesday), PlanRemoved.make({ mealType: 'dinner' })),
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: [beans.id, chicken.id] })),
      Story.then(cooking),
      Story.when(StartOver.make({ person: sam, days: [wednesday] })),
      Story.then(Day.ref(wednesday), PlanRemoved.make({ mealType: 'lunch' }), PlanRemoved.make({ mealType: 'dinner' })),
      // One of its boxes was eaten: it was cooked.
      Story.then(cooking),
      Story.when(StartOver.make({ person: sam, days: week })),
      Story.then(cooking),
    ),
  );

  it.effect('changes nothing at all when one of the days is not theirs', () =>
    story(
      asSam,
      ...underWay,
      Story.when(StartOver.make({ person: sam, days: [tuesday, dayOf(alex, '2026-12-22')] })),
      Story.rejected(NotYours.make()),
      Story.then(Day.ref(tuesday)),
      Story.then(shopping),
      asAlex,
      Story.when(StartOver.make({ person: sam, days: [tuesday] })),
      Story.rejected(NotYours.make()),
    ),
  );
});
