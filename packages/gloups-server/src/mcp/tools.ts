import {
  daySummarySchema,
  favoriteLineSchema,
  isoDateSchema,
  list,
  mealSchema,
  mealTypeSchema,
  text,
} from '@gloups/contracts';
import { DateTime, Effect, Schema } from 'effect';
import { Tool, Toolkit } from 'effect/ai';
import { AgentAccess } from '../account/application/agent-access';
import type { AgentScope } from '../account/domain/agent-access';
import { Days } from '../logging/application/days';
import { Meals } from '../logging/application/meals';
import { Health } from '../progress/application/health';
import { dateAt } from '../shared/domain/wall-clock';
import { CurrentAgent } from './current-agent';

/**
 * Why a tool did nothing, in words the agent can pass on. The reason is a
 * closed list, so it can be counted without reading what was asked.
 */
export const ToolRefusal = Schema.Struct({
  reason: Schema.Literals(['scope_missing', 'invalid_input']),
  message: Schema.String,
});

/** A moment, written so an agent knows what to send: the app's own dates read anything. */
const moment = Schema.String.check(
  Schema.makeFilter((value) => !Number.isNaN(Date.parse(value)) || 'expected an ISO 8601 date and time'),
).annotate({ description: 'ISO 8601 date and time with its offset, such as 2026-11-09T12:30:00+01:00' });

/** As `new Date(value)` reads it: a time without an offset is on the server's clock. */
function at(value: string | undefined, now: Date) {
  return value === undefined ? now : dateAt(Date.parse(value));
}

const KG_MIN = 20;
const KG_MAX = 400;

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
  parameters: Schema.Struct({
    kg: Schema.Finite.check(Schema.isBetween({ minimum: KG_MIN, maximum: KG_MAX })),
    measuredAt: Schema.optionalKey(moment),
  }),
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

/** Runs the tool for the person behind the agent, if its grant reaches this far. */
function within<A, E, R>(scope: AgentScope, use: (grant: typeof CurrentAgent.Service) => Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const grant = yield* CurrentAgent;
    const access = yield* AgentAccess;
    yield* access.require(grant, scope).pipe(
      Effect.mapError(() => ({
        reason: 'scope_missing' as const,
        message: `This connection was not allowed ${scope}. Ask the person to reconnect Gloups and allow it.`,
      })),
    );
    return yield* use(grant);
  });
}

export const GloupsToolHandlers = GloupsTools.toLayer(
  Effect.gen(function* () {
    const access = yield* AgentAccess;
    const days = yield* Days;
    const meals = yield* Meals;
    const health = yield* Health;
    const scoped = <A, E, R>(scope: AgentScope, use: (grant: typeof CurrentAgent.Service) => Effect.Effect<A, E, R>) =>
      within(scope, use).pipe(Effect.provideService(AgentAccess, access));

    return GloupsTools.of({
      get_day: ({ date }) => scoped('meals:read', ({ userId }) => days.getDay(userId, date)),
      record_weight: ({ kg, measuredAt }) =>
        scoped('body:write', ({ userId }) =>
          Effect.flatMap(DateTime.nowAsDate, (now) => health.recordWeight(userId, kg, at(measuredAt, now))),
        ).pipe(Effect.as({ recorded: true })),
      log_meal: ({ eatenAt, ...entry }) =>
        scoped('meals:write', ({ userId }) =>
          Effect.flatMap(DateTime.nowAsDate, (now) =>
            meals.create(userId, { ...entry, ...(eatenAt === undefined ? {} : { eatenAt: at(eatenAt, now) }) }, now),
          ),
        ),
    });
  }),
);
