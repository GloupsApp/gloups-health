import { SignedOut, TooManyRequests } from '@gloups/contracts';
import { QuotaExhausted } from '@gloups/domain/Account/QuotaExhausted.rejection';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { describe, expect, it } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import type * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import type { Outbox } from '../src/Outbox.ts';
import { photoKey, PhotoRefused } from '../src/photos.ts';
import { asked, logged, monday, photographed } from './fixtures.ts';
import { answers, eventually, makePhone, resembles, restore, Server, summary } from './phone.ts';

const KEY = 'sam/m-1/0.jpg';
const FILE = 'plate-1.jpg';
const plate = { write: photographed('m-1'), photo: FILE };
const typedIn = { write: logged({ mealId: 'm-1', photos: [KEY] }), photo: FILE };

type Phone = Effect.Success<typeof makePhone>;

/** A phone with a photo of a plate. */
const phoneTest = <E>(
  name: string,
  test: (outbox: Outbox['Service'], phone: Phone) => Effect.Effect<void, E, Layer.Success<typeof Server>>,
) =>
  it.effect(name, () =>
    Effect.gen(function* () {
      const phone = yield* makePhone;
      phone.photos.files.set(FILE, new Uint8Array([1]));
      yield* phone.run((outbox) => test(outbox, phone));
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

it('names a photo as the server does', () => {
  expect(photoKey({ day: monday, mealId: 'm-1', position: 0 })).toBe(KEY);
});

describe('a photo of a plate', () => {
  phoneTest('is sent before the write that names it, then leaves the phone', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      let arrived = false;
      network.trouble = () => {
        arrived = photos.kept.has(KEY);
        return null;
      };
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      expect(arrived).toBe(true);
      expect(photos.files.size).toBe(0);
      expect(photos.kept).toEqual(new Set([KEY]));
      const days = yield* Day;
      yield* resembles(days.get(monday), { reading: [{ aim: { evidence: { key: KEY } } }] });
    }),
  );

  phoneTest('waits with everything else when nobody takes it', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      photos.fails = SignedOut.make();
      yield* outbox.add(plate, 'c-1');
      yield* outbox.add({ write: logged({ mealId: 'm-2' }) }, 'c-2');
      yield* outbox.flush;
      expect(network.sent).toEqual([]);

      photos.fails = TooManyRequests.make();
      yield* outbox.flush;
      photos.fails = null;
      yield* outbox.flush;
      expect(network.sent).toEqual([]);
      yield* TestClock.adjust('1 minute');
      yield* eventually(summary(outbox), { waiting: [], dropped: [] });
      expect(network.sent).toEqual(['c-1', 'c-2']);
    }),
  );

  phoneTest('that the server would never take drops its write, not the others', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      photos.fails = PhotoRefused.make();
      yield* outbox.add(plate, 'c-1');
      yield* outbox.add({ write: logged({ mealId: 'm-2' }) }, 'c-2');
      yield* outbox.flush;
      expect(network.sent).toEqual(['c-2']);
      yield* answers(summary(outbox), { waiting: [], dropped: [['c-1', 'PhotoRefused']] });
      expect(photos.files.size).toBe(0);
    }),
  );

  phoneTest('the phone cannot read is tried again later: a locked phone hides its files', (outbox, { photos }) =>
    Effect.gen(function* () {
      photos.files.delete(FILE);
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      yield* answers(summary(outbox), { waiting: ['c-1'], dropped: [] });
      photos.files.set(FILE, new Uint8Array([1]));
      yield* outbox.retry;
      yield* answers(summary(outbox), { waiting: [], dropped: [] });
    }),
  );

  phoneTest('goes from the server too when its write is given up, once there is a network', (outbox, phone) =>
    Effect.gen(function* () {
      const { network, photos } = phone;
      // The photo arrives, then the server has no analysis left.
      yield* Effect.forEach([1, 2, 3], (n) => outbox.add({ write: asked({ mealId: `p-${n}` }) }, `p-${n}`), { concurrency: 1 });
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      yield* answers(summary(outbox), { waiting: ['c-1'], dropped: [] });
      expect(photos.kept).toEqual(new Set([KEY]));

      photos.fails = SignedOut.make();
      yield* outbox.forget('c-1');
      yield* outbox.flush;
      expect(photos.files.size).toBe(0);
      yield* resembles(outbox.current, { unwanted: [KEY] });
      photos.fails = null;
      network.sent.length = 0;
      yield* outbox.flush;
      expect(photos.kept).toEqual(new Set());
      yield* resembles(outbox.current, { entries: [{}, {}, {}], unwanted: [] });
      expect(network.sent).toEqual([]);
    }),
  );

  phoneTest('stays when the meal typed in instead names it', (outbox, { photos }) =>
    Effect.gen(function* () {
      photos.fails = SignedOut.make();
      yield* outbox.add(plate, 'c-1');
      yield* outbox.add(typedIn, 'c-2');
      yield* outbox.forget('c-1');
      expect(photos.files.size).toBe(1);
      photos.fails = null;
      yield* outbox.flush;
      expect(photos.kept).toEqual(new Set([KEY]));
      const days = yield* Day;
      yield* resembles(days.get(monday), { meals: [{ id: 'm-1', photos: [KEY] }] });
    }),
  );

  phoneTest('is wanted again when a later write names it', (outbox, { photos }) =>
    Effect.gen(function* () {
      photos.fails = SignedOut.make();
      yield* outbox.add(plate, 'c-1');
      yield* outbox.forget('c-1');
      photos.files.set(FILE, new Uint8Array([1]));
      yield* outbox.add(typedIn, 'c-2');
      photos.fails = null;
      yield* outbox.flush;
      expect(photos.kept).toEqual(new Set([KEY]));
    }),
  );

  phoneTest('stays when the server may hold its meal, though it never said so', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      network.trouble = () => 'lost reply';
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      yield* outbox.forget('c-1');
      yield* outbox.flush;
      expect(photos.kept).toEqual(new Set([KEY]));
    }),
  );

  phoneTest('stays on the phone, with its write, when whoever answered was not the server', (outbox, phone) =>
    Effect.gen(function* () {
      phone.photos.fails = yield* Schema.decodeUnknownEffect(Schema.String)(0).pipe(Effect.flip);
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      yield* answers(summary(outbox), { waiting: ['c-1'], dropped: [] });
      expect(phone.photos.files.size).toBe(1);
    }),
  );

  phoneTest('still on its way when the account signs out leaves nothing behind', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();
      const started = yield* Deferred.make<void>();
      photos.uploading = Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(gate)));
      yield* outbox.add(plate, 'c-1');
      yield* Deferred.await(started);
      yield* outbox.clear;
      yield* Deferred.succeed(gate, undefined);
      yield* outbox.flush;
      expect(photos.kept).toEqual(new Set());
      expect(photos.files.size).toBe(0);
      expect(network.sent).toEqual([]);
    }),
  );

  phoneTest('goes when the account signs out, whatever becomes of the others', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      network.trouble = () => ({ fails: QuotaExhausted.make({ resetsAt: 1 }) });
      const ids = ['m-1', 'm-2', 'm-3'];
      for (const id of ids) {
        photos.files.set(`${id}.jpg`, new Uint8Array([1]));
        yield* outbox.add({ write: photographed(id), photo: `${id}.jpg` }, id);
      }
      yield* outbox.flush;
      expect(photos.kept.size).toBe(3);
      photos.stuck.add('sam/m-1/0.jpg');
      yield* outbox.clear;
      expect(photos.kept).toEqual(new Set(['sam/m-1/0.jpg']));
    }),
  );

  it.effect('of a write that can no longer be read goes when that was told, or the account signs out', () =>
    Effect.gen(function* () {
      const { network, photos, run, store } = yield* makePhone;
      network.trouble = () => 'away';
      const strand = Effect.gen(function* () {
        photos.files.set(FILE, new Uint8Array([1]));
        yield* run((outbox) => outbox.add(plate, 'c-1'));
        yield* restore(store, () => ({ entries: [], unread: [{ draft: { photo: FILE, write: { _tag: 'Unheard' } } }] }));
      });
      yield* strand;
      yield* run((outbox) =>
        Effect.gen(function* () {
          yield* outbox.flush;
          expect(photos.files.size).toBe(1);
          yield* outbox.acknowledge;
          expect(photos.files.size).toBe(0);
        }),
      );
      yield* strand;
      photos.files.set('nobody-knows.jpg', new Uint8Array([1]));
      yield* run((outbox) => outbox.clear);
      expect(photos.files.size).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(Server)),
  );

  phoneTest('goes with the account that signs out', (outbox, { network, photos }) =>
    Effect.gen(function* () {
      yield* Effect.forEach([1, 2, 3], (n) => outbox.add({ write: asked({ mealId: `p-${n}` }) }, `p-${n}`), { concurrency: 1 });
      yield* outbox.add(plate, 'c-1');
      yield* outbox.flush;
      yield* outbox.clear;
      expect(photos.files.size).toBe(0);
      expect(photos.kept).toEqual(new Set());
      network.sent.length = 0;
      yield* outbox.retry;
      expect(network.sent).toEqual([]);
    }),
  );
});
