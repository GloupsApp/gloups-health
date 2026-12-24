import { dayOf } from '@gloups/domain/Day/Day.id';
import { PlanMeal } from '@gloups/domain/Day/PlanMeal.command';
import { addDays } from '@gloups/domain/rules/calendar';
import { planOf } from '@gloups/domain/rules/planned';
import { it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';
import * as Command from 'effect/ui/Command';
import * as Component from 'effect/ui/Component';
import { Html } from 'effect/ui/html';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import * as UiSchema from 'effect/ui/UiSchema';

import { shownDay } from '../src/overlay.ts';
import { SavedDay } from '../src/saved.ts';
import { Keep, Waiting } from '../src/waiting.ts';
import { sam } from './fixtures.ts';
import { hold } from './held.ts';
import { makePhone, Server } from './phone.ts';

const Message = UiSchema.TaggedEnum({ ClickedPlan: {}, Told: {} });
const week = Arr.makeBy(7, (n) => ({ day: dayOf(sam, addDays('2026-12-21', n)) }));
const soup = PlanMeal.make({
  day: dayOf(sam, '2026-12-23'),
  mealType: 'lunch',
  plan: planOf({ title: 'Soup', totalKcal: 300 }),
});

/** What is planned over some days, as a page of the app reads it: each day is its own sheet, saved apart. */
const WeekScreen = Html.component({
  name: 'WeekScreen',
  model: Schema.Struct({}),
  message: Message,
  queries: {
    days: { queryMany: SavedDay, args: () => week },
    outbox: { query: Waiting, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: {
    ClickedPlan: ($) =>
      $.run(
        Keep.make({ draft: { write: soup }, commandId: 'c-1' }).pipe(
          Command.match({ onSuccess: () => Message.Told(), onFailure: () => Message.Told() }),
        ),
      ),
    Told: ($) => $.model,
  },
  view: (h) => {
    const entries = h.queries.outbox.pipe(
      AsyncResult.value,
      Option.match({ onNone: () => [], onSome: (outbox) => outbox.entries }),
    );
    const titles = Arr.map(h.queries.days, ({ args: { day }, result }) =>
      result.pipe(
        AsyncResult.value,
        Option.match({
          onNone: () => '?',
          onSome: (sheet) =>
            Arr.join(
              Arr.map(shownDay({ day, sheet: Option.some(sheet), entries }).plans, ({ title }) => title),
              '+',
            ),
        }),
      ),
    );
    return h.div(
      h.p.attr('aria-label', 'Plans').children(Arr.join(titles, ',')),
      h.button.on('click', Message.ClickedPlan()).children('Plan soup'),
    );
  },
});

const plans = HtmlLocator.label('Plans');

it.effect('a week shows what is planned at once with no network, and what is planned meanwhile', () =>
  Effect.gen(function* () {
    yield* hold;
    const phone = yield* makePhone;
    const open = HtmlPlay.make(WeekScreen.pipe(Component.provide(phone.app(sam))), {});
    yield* Effect.scoped(
      Effect.gen(function* () {
        const play = yield* open;
        const later = TestClock.withLive(Effect.sleep('10 millis'));
        const isThere = play.expect(plans).toHaveText('Lentils,,,,,,');
        yield* Effect.retry(isThere, { times: 500, while: () => Effect.as(later, true) });
      }),
    );

    yield* phone.network.goAway;
    const play = yield* open;
    yield* play.expect(plans).toHaveText('Lentils,,,,,,');
    yield* play.click(HtmlLocator.role('button', { name: 'Plan soup' }));
    yield* play.expect(plans).toHaveText('Lentils,,Soup,,,,');
  }).pipe(Effect.scoped, Effect.provide([TestHost.layer(), Server])),
);
