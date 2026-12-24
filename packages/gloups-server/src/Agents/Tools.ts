import * as Model from '@alchemy.run/domain/Model';
import {
  type AgentScope,
  daySummarySchema,
  favoriteLineSchema,
  isoDateSchema,
  list,
  mealSchema,
  mealTypeSchema,
  text,
} from '@gloups/contracts';
import { unknownBody } from '@gloups/domain/Body/Body.state';
import { Kg } from '@gloups/domain/Body/WeighIn.command';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { emptyDay } from '@gloups/domain/Day/Day.state';
import { Foods } from '@gloups/domain/Day/limits';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import type { PersonId } from '@gloups/domain/Person.id';
import { timeZoneOf } from '@gloups/domain/rules/body';
import { dayKey, GivenInstant } from '@gloups/domain/rules/calendar';
import { daySummary } from '@gloups/domain/rules/day';
import { declared, MAX_FIGURE, mealView } from '@gloups/domain/rules/meal';
import { mealTypeAt } from '@gloups/domain/rules/slot';
import { Session } from '@gloups/domain/Session.middleware';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { Array as Arr, Clock, Context, Effect, Layer, Option, Schema } from 'effect';
import { Tool, Toolkit } from 'effect/ai';
import { Digest, SecureRandom } from 'effect/crypto';
import type { AgentGrant } from '../Identity/AgentGrants.ts';
import { dayAnswer, mealAnswer } from './Answers.ts';

/** The agent calling, for whom, and how far its grant reaches. Set once per request. */
export class CurrentAgent extends Context.Service<CurrentAgent, AgentGrant>()('@gloups/server/Agents/Tools/CurrentAgent') {}

/**
 * Why a tool did nothing, in words the agent can pass on. The reason is a
 * closed list, so it can be counted without reading what was asked.
 */
const ToolRefusal = Schema.Struct({
  reason: Schema.Literals(['scope_missing', 'invalid_input']),
  message: Schema.String,
});

const isGiven = Schema.is(GivenInstant);

/** A moment, written so an agent knows what to send: the app's own dates read anything. */
const moment = Schema.String.check(
  Schema.makeFilter((value) => {
    const at = Date.parse(value);
    if (Number.isNaN(at)) return 'expected an ISO 8601 date and time';
    return isGiven(at) || 'expected a time between 1970 and 2100';
  }),
).annotate({ description: 'ISO 8601 date and time with its offset, such as 2026-11-09T12:30:00+01:00' });

/** Now, for what an agent did not date. */
const given = (value: string | undefined) =>
  value === undefined ? Clock.currentTimeMillis : Effect.succeed(Date.parse(value));

const GetDay = Tool.make('get_day', {
  description:
    "One day of the person's food log: every meal with its calories and macros, the day's totals against their targets, and how much is left. Dates are the person's own calendar days, YYYY-MM-DD.",
  parameters: Schema.Struct({ date: isoDateSchema }),
  success: daySummarySchema,
  failure: ToolRefusal,
  failureMode: 'return',
  dependencies: [CurrentAgent],
})
  .annotate(Tool.Title, 'Read a day')
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const RecordWeight = Tool.make('record_weight', {
  description: 'Records one weigh-in, in kilograms. Leave measuredAt out for now.',
  parameters: Schema.Struct({ kg: Kg, measuredAt: Schema.optionalKey(moment) }),
  success: Schema.Struct({ recorded: Schema.Boolean }),
  failure: ToolRefusal,
  failureMode: 'return',
  dependencies: [CurrentAgent],
})
  .annotate(Tool.Title, 'Record a weight')
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

const LogMeal = Tool.make('log_meal', {
  description:
    'Logs a meal the person ate, item by item, with the calories and macros you worked out for each portion. Gloups keeps your numbers as given. Give the quantity in the unit people say (2 slices, 1 bowl) and the grams when you know them. Pass the same requestId to retry without logging twice.',
  parameters: Schema.Struct({
    title: Schema.optionalKey(text(1, 80)),
    eatenAt: Schema.optionalKey(moment),
    mealType: Schema.optionalKey(mealTypeSchema),
    items: list(favoriteLineSchema, { min: 1, max: 20 }),
    requestId: Schema.optionalKey(text(8, 64)),
  }),
  success: Schema.Struct({ meal: mealSchema }),
  failure: ToolRefusal,
  failureMode: 'return',
  dependencies: [CurrentAgent],
})
  .annotate(Tool.Title, 'Log a meal')
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const GloupsTools = Toolkit.make(GetDay, RecordWeight, LogMeal);

type Journal = Effect.Success<typeof GloupsApi.clientInProcess>;

/** Signs in the owner of a grant already checked, in place of a session: an agent holds none. */
const trusting = (personId: PersonId): Session['Service'] => (effect) =>
  Effect.provideService(effect, CurrentPerson, { personId });

const food = ({ name, hidden, ...portion }: typeof favoriteLineSchema.Type) => declared({ name, hidden, portion });

/**
 * What the journal takes of a food is checked here and not in the parameters:
 * agents were built on the schema of those, which names no highest figure.
 */
const isAccepted = Schema.is(Foods);
const tooBig = {
  reason: 'invalid_input' as const,
  message: `A food holds at most ${MAX_FIGURE} of each figure: its quantity, grams, calories and macros. Check the numbers and send the meal again.`,
};

const utf8 = new TextEncoder();

export const GloupsToolHandlers = GloupsTools.toLayer(
  Effect.gen(function* () {
    // Not the whole context: the span around this layer would take every later call into its own trace.
    const host = yield* Effect.context<Model.Internals | Throttle>().pipe(
      Effect.map(Context.pick(Model.Internals, Throttle)),
    );
    const digest = yield* Digest.Digest;
    const random = yield* SecureRandom.SecureRandom;

    /** Uses the journal as the person behind the agent, if its grant reaches this far. */
    const within = <A, E>(
      scope: AgentScope,
      use: (journal: Journal, grant: AgentGrant) => Effect.Effect<A, E>,
    ) =>
      Effect.gen(function* () {
        const grant = yield* CurrentAgent;
        if (!Arr.contains(grant.scopes, scope)) {
          return yield* Effect.fail({
            reason: 'scope_missing' as const,
            message: `This connection was not allowed ${scope}. Ask the person to reconnect Gloups and allow it.`,
          });
        }
        // A Worker cannot share a connection between requests, even one within itself.
        const journal = yield* GloupsApi.clientInProcess.pipe(
          Effect.provideService(Session, trusting(grant.personId)),
          Effect.provideContext(host),
        );
        return yield* use(journal, grant).pipe(Effect.orDie);
      }).pipe(Effect.scoped);

    /** The same name for the same request, and one that can also name lines and photos. */
    const mealNamed = (requestId: string | undefined) =>
      requestId === undefined ? random.uuidV4() : digest.digestHex(Digest.sha256, utf8.encode(requestId));

    return GloupsTools.of({
      get_day: ({ date }) =>
        within(
          'meals:read',
          Effect.fnUntraced(function* (journal, { personId: person, scopes }) {
            const [day, body] = yield* Effect.all(
              [journal.DaySheet.get(dayOf(person, date)), journal.BodySheet.get(person)],
              { concurrency: 'unbounded' },
            );
            const now = yield* Clock.currentTimeMillis;
            const summary = daySummary({ date, day: day ?? emptyDay, body: body ?? unknownBody, now });
            return dayAnswer({ date, person, scopes, summary });
          }),
        ),
      record_weight: ({ kg, measuredAt }) =>
        within(
          'body:write',
          Effect.fnUntraced(function* (journal, { personId: person }) {
            const receipt = yield* journal.WeighIn({ person, at: yield* given(measuredAt), kg });
            // The day it asks for next is worked out from this weight.
            yield* journal.BodySheet.get(person, { atLeast: receipt });
            return { recorded: true };
          }),
        ),
      log_meal: ({ eatenAt, items, mealType, requestId, title }) => {
        const foods = Arr.map(items, food);
        if (!isAccepted(foods)) return Effect.fail(tooBig);
        return within(
          'meals:write',
          Effect.fnUntraced(function* (journal, { personId: person }) {
            const mealId = yield* mealNamed(requestId);
            const mealOn = (date: string, options?: Parameters<Journal['DaySheet']['get']>[1]) =>
              journal.DaySheet.get(dayOf(person, date), options).pipe(
                Effect.map((day) => Arr.findFirst(day?.meals ?? [], (meal) => meal.id === mealId)),
                Effect.map(Option.map((meal) => ({ meal: mealAnswer({ meal: mealView(meal), person }) }))),
              );

            // A day knows its own meals only, and a retry may come after midnight, or after the person moved it.
            if (requestId !== undefined) {
              const habits = yield* journal.Habits.get(person);
              const before = Arr.findFirst(habits?.meals ?? [], (meal) => meal.id === mealId);
              const logged = Option.isSome(before) ? yield* mealOn(before.value.date) : Option.none();
              if (Option.isSome(logged)) return logged.value;
            }

            const body = yield* journal.BodySheet.get(person);
            const timeZone = timeZoneOf(body ?? unknownBody);
            const at = yield* given(eatenAt);
            const date = dayKey(at, timeZone);
            const receipt = yield* journal.LogMeal({
              day: dayOf(person, date),
              mealId,
              eatenAt: at,
              mealType: mealType ?? mealTypeAt(at, timeZone),
              source: 'manual',
              title: title ?? items[0].name,
              spread: 0,
              photos: [],
              items: foods,
            });
            return yield* Effect.flatMap(mealOn(date, { atLeast: receipt }), Effect.fromOption);
          }),
        );
      },
    });
  }),
).pipe(Layer.provide([Digest.layerWebCrypto, SecureRandom.layerWebCrypto]));
