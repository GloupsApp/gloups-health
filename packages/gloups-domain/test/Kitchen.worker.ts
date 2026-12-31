import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import type { WeekBrief } from '../src/Ai/PlanWriter.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { writingKitchen } from '../src/Kitchen/WritingKitchen.policy.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { besides, dishes, KitchenModel, weekMeal, writer } from './Kitchen.fixtures.ts';

/** How long a run has here, in seconds: nobody waits five minutes for a test. */
export const DEADLINE = 12;

export class KitchenApi extends Domain.Api('KitchenApi', {
  model: KitchenModel,
  commands: ['AskKitchen', 'ConfirmBatch', 'PlanMeal', 'SaveProfile', 'StockUp'],
  views: ['CookingSheet', 'DaySheet', 'KitchenRunSheet', 'ShoppingSheet'],
}) {}

const rice = { ingredients: [{ name: 'Rice', quantity: '100 g', alternative: null }] };
const dies = Stream.die(new Error('the host went away'));
const lasting = (seconds: number) => Stream.fromEffect(Effect.sleep(`${seconds} seconds`)).pipe(Stream.drain);

/** A meal for each moment, named after the language it was asked in. Whoever asks says how the host fares. */
const week = ({ language, person, slots }: WeekBrief) => {
  const meals = Arr.map(slots, (_, slot) => weekMeal({ slot, title: `${language} ${slots.length - slot}`, ...rice }));
  const written = Stream.fromIterable(Arr.map(meals, (part) => ({ _tag: 'Part', part }) as const));
  const whole = Stream.concat(written, Stream.succeed({ _tag: 'Done', value: meals, model: 'a-model' } as const));
  // An attempt that takes up from another has one moment less to fill.
  const isFirst = slots.length === 2;
  switch (person) {
    case 'dies':
      return dies;
    case 'again':
      return isFirst ? written.pipe(Stream.take(1), Stream.concat(dies)) : whole;
    case 'quiet':
      return isFirst
        ? written.pipe(Stream.take(1), Stream.concat(lasting(DEADLINE / 2)), Stream.concat(dies))
        : Stream.never;
    default:
      return whole;
  }
};
const Writer = writer({ week, batch: () => Stream.succeed({ _tag: 'Done', value: dishes, model: 'a-model' }) });

/** Whoever the token names. The real check is tested with the sessions it reads. */
const SessionAsTold = Layer.succeed(Session, (effect, { headers }) => {
  const token = headers['authorization'];
  return token === undefined
    ? Effect.fail(Unauthorized.make())
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(token) });
});

const Hosted = Layer.mergeAll(SessionAsTold, Layer.succeed(Throttle, (effect) => effect)).pipe(
  Layer.provideMerge(KitchenModel.layer(Layer.merge(besides, writingKitchen(`${DEADLINE} seconds`)))),
  Layer.provide([Writer, DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' })]),
);

export default class KitchenProbe extends Cloudflare.Worker<KitchenProbe>()(
  'KitchenProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.map(KitchenApi, ({ fetch }) => ({ fetch })).pipe(Effect.provide(Hosted)),
) {}
