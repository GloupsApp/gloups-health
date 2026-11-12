import { describe, expect, it } from 'bun:test';
import { BunCrypto } from '@effect/platform-bun';
import { Effect, Layer } from 'effect';
import { Database } from '../../../db/database';
import { UserId } from '../../../shared/domain/user-id';
import { EstimationCache, type PhotoRequest } from '../../application/estimations';
import { estimationCacheLayer } from './estimation-adapters';

const cache = estimationCacheLayer.pipe(
  Layer.provide(Layer.merge(Layer.succeed(Database, {} as Database['Service']), BunCrypto.layerDigest)),
);

const run = <A>(use: (service: EstimationCache['Service']) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.flatMap(Effect.service(EstimationCache), use).pipe(Effect.provide(cache)));

const photo: PhotoRequest = {
  userId: UserId.make('user-1'),
  image: Buffer.from([1, 2, 3]),
  mediaType: 'image/jpeg',
  eatenAt: new Date(0),
  language: 'fr',
};

/*
 * The digests below were written by the previous hashing, so answers already
 * paid for stay reachable. French keeps them: the prompts were French then too.
 */
describe('the estimation cache key', () => {
  const context = { habits: 'h', portions: 'p', corrections: ['c1', 'c2'], timeZone: 'Europe/Paris' };

  it('reads a sentence the same however it is spaced or cased', async () => {
    expect(await run((service) => service.textKey('  Un   CROISSANT ', 8, context, 'fr'))).toBe(
      'd3d47ae6637262c20e0d29ca2201dcc0764e9776289d6ec26a8e972bde76f3c9',
    );
  });

  it('keeps an answer named in English apart from the French one', async () => {
    const french = await run((service) => service.textKey('un croissant', 8, context, 'fr'));
    const english = await run((service) => service.textKey('un croissant', 8, context, 'en'));
    expect(english).not.toBe(french);

    const photoFr = await run((service) => service.photoKey(photo));
    const photoEn = await run((service) => service.photoKey({ ...photo, language: 'en' }));
    expect(photoEn).not.toBe(photoFr);
  });

  it('covers the image, the note and the depth', async () => {
    const asked = { ...photo, note: 'une note', depth: { distanceCm: 30, frameWidthCm: 12 } };

    expect(await run((service) => service.photoKey(asked))).toBe(
      '28d6b684ee209e132a58341b2757826925c401688d7eba7765c2a2e06342ec99',
    );
  });

  it('holds a place for a note and a depth that were not given', async () => {
    expect(await run((service) => service.photoKey(photo))).toBe(
      '00943c0e43d318ea044040a99def940ff4f1d82e5450019b464d1a3c0c0f6128',
    );
  });
});
