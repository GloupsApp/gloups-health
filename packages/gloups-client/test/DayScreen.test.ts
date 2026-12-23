import { totalsOf } from '@gloups/domain/rules/meal';
import { it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Num from 'effect/Number';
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
import { logged, monday, rice, sam } from './fixtures.ts';
import { makePhone, Server } from './phone.ts';

const Message = UiSchema.TaggedEnum({ ClickedLog: {}, Kept: {}, NotKept: {} });

/** A screen as the app builds them: the sheet, what waits over it, and a button that writes. */
const DayScreen = Html.component({
  name: 'DayScreen',
  model: Schema.Struct({ made: Schema.Int }),
  message: Message,
  queries: {
    sheet: { query: SavedDay, args: () => ({ day: monday }) },
    outbox: { query: Waiting, args: () => ({}) },
  },
}).make({
  init: () => ({ made: 0 }),
  update: {
    ClickedLog: ($) => {
      const mealId = `m-${$.model.made}`;
      const draft = { write: logged({ mealId, items: [rice] }) };
      return $.evolve({ made: (made) => made + 1 }).run(
        Keep.make({ draft, commandId: mealId }).pipe(
          Command.match({ onSuccess: () => Message.Kept(), onFailure: () => Message.NotKept() }),
        ),
      );
    },
    Kept: ($) => $.model,
    NotKept: ($) => $.model,
  },
  view: (h) => {
    const entries = h.queries.outbox.pipe(
      AsyncResult.value,
      Option.match({ onNone: () => [], onSome: (outbox) => outbox.entries }),
    );
    const day = shownDay({ day: monday, sheet: AsyncResult.value(h.queries.sheet), entries });
    const kcal = Num.sumAll(Arr.map(day.meals, (meal) => totalsOf(meal).totalKcal));
    const waiting = Arr.filter(entries, ({ committed }) => committed === null);
    return h.div(
      h.p.attr('aria-label', 'Eaten').children(`${kcal} kcal`),
      h.p.attr('aria-label', 'Waiting').children(`${waiting.length}`),
      h.button.on('click', Message.ClickedLog()).children('Log rice'),
    );
  },
});

const eaten = HtmlLocator.label('Eaten');
const waiting = HtmlLocator.label('Waiting');
const log = HtmlLocator.role('button', { name: 'Log rice' });

it.effect('a meal logged on the screen counts at once, with a network or not', () =>
  Effect.gen(function* () {
    const phone = yield* makePhone;
    const play = yield* HtmlPlay.make(DayScreen.pipe(Component.provide(phone.app(sam))), {});
    yield* play.expect(eaten).toHaveText('0 kcal');
    yield* play.click(log);
    yield* play.expect(eaten).toHaveText('130 kcal');
    // The server in this process answers when it can.
    const sent = play.expect(waiting).toHaveText('0');
    const later = TestClock.withLive(Effect.sleep('10 millis'));
    yield* Effect.retry(sent, { times: 500, while: () => Effect.as(later, true) });

    phone.network.trouble = () => 'away';
    yield* play.click(log);
    yield* play.expect(eaten).toHaveText('260 kcal');
    yield* play.expect(waiting).toHaveText('1');
  }).pipe(Effect.scoped, Effect.provide([TestHost.layer(), Server])),
);
