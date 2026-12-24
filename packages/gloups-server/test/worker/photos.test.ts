import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { PHOTO_MAX_BYTES } from '@gloups/contracts';
import * as Alchemy from 'alchemy';
import { expect } from 'bun:test';
import { Array as Arr, Effect, String as Str } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest, type HttpMethod } from 'effect/http';
import sharp from 'sharp';
import { PhotosBucket } from '../../src/Photos/PhotosBucket.ts';
import PhotosProbe from './photos.worker.ts';

const SAM = '0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11';
const ALEX = '1c9f6a44-9f0e-4d51-8f0b-2f4f0b6f3f22';

const Stack = Alchemy.Stack(
  'PhotosProbe',
  { providers: Cloudflare.providers(), state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const bucket = yield* PhotosBucket;
    const { url } = yield* PhotosProbe;
    return { url: url.as<string>(), id: bucket.LogicalId, declared: bucket.Props, jurisdiction: bucket.jurisdiction };
  }),
);

const { test, beforeAll, deploy } = Test.make({
  providers: Cloudflare.providers(),
  state: Alchemy.inMemoryState(),
  dev: true,
});
const stack = beforeAll(deploy(Stack), { timeout: 180_000 });

const drawn = (width: number, colour: string) =>
  Effect.map(
    Effect.promise(() =>
      sharp({ create: { width, height: width / 2, channels: 3, background: colour } })
        .jpeg()
        .toBuffer(),
    ),
    (image) => new Uint8Array(image),
  );

/** One request, as the app sends it, and what came back with the status it should have. */
const send = Effect.fnUntraced(
  function* (
    status: number,
    method: HttpMethod.HttpMethod,
    path: string,
    sent: { person?: string; body?: Uint8Array } = {},
  ) {
    const { url } = yield* stack;
    const { person, body: photo } = sent;
    const response = yield* HttpClientRequest.make(method)(new URL(path, url)).pipe(
      person === undefined ? (request) => request : HttpClientRequest.bearerToken(person),
      photo === undefined ? (request) => request : HttpClientRequest.bodyUint8Array(photo, 'image/jpeg'),
      HttpClient.execute,
    );
    expect(response.status).toBe(status);
    const body = yield* response.arrayBuffer;
    const bytes = new Uint8Array(body);
    return { headers: response.headers, bytes, text: new TextDecoder().decode(bytes) };
  },
  Effect.provide(FetchHttpClient.layer),
);

const journal = Effect.fnUntraced(function* (asked: unknown) {
  const { url } = yield* stack;
  const response = yield* HttpClientRequest.post(new URL('/journal', url)).pipe(
    HttpClientRequest.bodyJsonUnsafe(asked),
    HttpClient.execute,
  );
  expect(response.status).toBe(200);
  return yield* response.json;
}, Effect.provide(FetchHttpClient.layer));

/** All the bucket holds of someone. */
const holds = Effect.fnUntraced(function* (person: string, keys: readonly string[]) {
  const kept = yield* journal({ _tag: 'Keys', prefix: `${person}/` });
  expect(kept).toEqual(keys);
});

const widthOf = (image: Uint8Array) => Effect.map(Effect.promise(() => sharp(image).metadata()), ({ width }) => width);

const at = (key: string, width?: string) =>
  `/media/photo?key=${encodeURIComponent(key)}${width === undefined ? '' : `&width=${width}`}`;

test(
  "production's bucket is the one it has",
  Effect.gen(function* () {
    const { id, declared, jurisdiction } = yield* deploy(Stack, { stage: 'prod' });
    expect({ id, declared, jurisdiction }).toEqual({
      id: 'GloupsPhotos',
      declared: { jurisdiction: 'eu', locationHint: 'weur', forceDestroy: false },
      jurisdiction: 'eu',
    });
  }),
  { timeout: 120_000 },
);

test(
  'a photo sent twice is kept once, and the last one is what is served',
  Effect.gen(function* () {
    const person = `${SAM}-twice`;
    const key = `${person}/meal-1/0.jpg`;
    const first = yield* drawn(1000, 'red');
    const second = yield* drawn(800, 'blue');

    const saved = yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: first });
    expect(saved.text).toBe(`{"key":"${key}"}`);
    const before = yield* send(200, 'GET', at(key, '160'), { person });

    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: second });
    yield* holds(person, [key]);

    const read = yield* send(200, 'GET', at(key), { person });
    expect(read.bytes).toEqual(second);
    expect(read.headers['content-type']).toBe('image/jpeg');
    expect(read.headers['cache-control']).toBe('private, max-age=86400');
    // The smaller copy of the first photo went with it.
    const after = yield* send(200, 'GET', at(key, '160'), { person });
    expect(after.bytes).not.toEqual(before.bytes);
  }),
  { timeout: 60_000 },
);

test(
  'a smaller copy has the width asked for, and is kept beside its photo',
  Effect.gen(function* () {
    const person = `${SAM}-small`;
    const key = `${person}/meal-1/0.jpg`;
    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: yield* drawn(1000, 'red') });

    const small = yield* send(200, 'GET', at(key, '160'), { person });
    const again = yield* send(200, 'GET', at(key, '160'), { person });
    const large = yield* send(200, 'GET', at(key, '480'), { person });
    const widths = yield* Effect.all([widthOf(small.bytes), widthOf(large.bytes)], { concurrency: 1 });
    expect(widths).toEqual([160, 480]);
    expect(again.bytes).toEqual(small.bytes);
    yield* holds(person, [key, `${key}.w160.jpg`, `${key}.w480.jpg`]);
  }),
  { timeout: 60_000 },
);

test(
  'nobody reads or removes the photo of someone else',
  Effect.gen(function* () {
    const key = `${SAM}/meal-1/0.jpg`;
    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person: SAM, body: yield* drawn(200, 'red') });
    // Sam's id starts with this one: only the slash after it tells them apart.
    const prefix = Str.slice(SAM, 0, -1);
    for (const person of [ALEX, prefix]) {
      yield* send(404, 'GET', at(key), { person });
      yield* send(404, 'GET', at(key, '160'), { person });
      yield* send(204, 'DELETE', '/media/photos/meal-1/0', { person });
    }
    yield* send(401, 'GET', at(key));
    yield* send(401, 'PUT', '/media/photos/meal-1/0', { body: Uint8Array.of(1) });
    yield* holds(SAM, [key]);
    yield* send(200, 'GET', at(key), { person: SAM });
  }),
  { timeout: 60_000 },
);

test(
  'a photo from before the rebuild is read by the key it had, and removed with its copies',
  Effect.gen(function* () {
    const person = `${SAM}-old`;
    const key = `${person}/1762300000000-0a1b2c3d4e5f.jpg`;
    yield* journal({ _tag: 'Put', keys: [key, `${key}.w160.jpg`, `${key}.w480.jpg`] });
    const whole = yield* send(200, 'GET', at(key), { person });
    const small = yield* send(200, 'GET', at(key, '480'), { person });
    expect([whole.text, small.text]).toEqual([key, `${key}.w480.jpg`]);
    // A copy is no photo: a copy of it would outlive the photo.
    yield* send(404, 'GET', at(`${key}.w160.jpg`, '160'), { person });

    yield* journal({ _tag: 'Remove', keys: [key] });
    yield* holds(person, []);
    yield* journal({ _tag: 'Remove', keys: [key] });
    yield* send(404, 'GET', at(key), { person });
  }),
);

/** What begins as a photo, and is none. */
const jpegOf = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff].slice(0, size));
  return bytes;
};

test(
  'what is not a photo of an allowed size, at an allowed width, is refused',
  Effect.gen(function* () {
    const person = `${SAM}-refused`;
    const put = (status: number, path: string, size: number) =>
      send(status, 'PUT', path, { person, body: jpegOf(size) });
    const key = `${person}/meal-1/0.jpg`;
    yield* put(400, '/media/photos/meal-1/0', 0);
    // It is refused before it is all sent, so the sender may see the connection close instead of the answer.
    const tooLarge = yield* put(413, '/media/photos/meal-1/0', PHOTO_MAX_BYTES + 1).pipe(Effect.as(''), Effect.catch(({ reason }) => Effect.succeed(reason._tag)));
    expect(['', 'TransportError']).toContain(tooLarge);
    yield* put(400, '/media/photos/meal.1/0', 4);
    yield* send(400, 'PUT', '/media/photos/meal-1/0', { person, body: new TextEncoder().encode('<html></html>') });
    yield* holds(person, []);

    yield* put(200, '/media/photos/meal-1/0', PHOTO_MAX_BYTES);
    yield* send(400, 'GET', at(key, '161'), { person });
    yield* send(404, 'GET', at(`${person}/${Str.repeat('a', 2000)}.jpg`), { person });
    yield* holds(person, [key]);
  }),
  { timeout: 60_000 },
);

test(
  'a smaller copy that could not be made is not kept',
  Effect.gen(function* () {
    const person = `${SAM}-broken`;
    const key = `${person}/meal-1/0.jpg`;
    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: jpegOf(16) });
    yield* send(500, 'GET', at(key, '160'), { person });
    yield* holds(person, [key]);
  }),
);

test(
  'the app takes back a photo whose meal never came to be, as often as it asks',
  Effect.gen(function* () {
    const person = `${SAM}-back`;
    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: yield* drawn(200, 'red') });
    yield* send(200, 'GET', at(`${person}/meal-1/0.jpg`, '160'), { person });
    yield* send(204, 'DELETE', '/media/photos/meal-1/0', { person });
    yield* holds(person, []);
    yield* send(204, 'DELETE', '/media/photos/meal-1/0', { person });
  }),
);

test(
  'the journal reads a photo whole, and null for one that is not there',
  Effect.gen(function* () {
    const person = `${SAM}-journal`;
    yield* send(200, 'PUT', '/media/photos/meal-1/0', { person, body: jpegOf(4) });
    const there = yield* journal({ _tag: 'Read', key: `${person}/meal-1/0.jpg` });
    const missing = yield* journal({ _tag: 'Read', key: `${person}/meal-2/0.jpg` });
    expect([there, missing]).toEqual([[0xff, 0xd8, 0xff, 0], null]);
  }),
);

test(
  'erasing someone empties more photos than one listing holds, and only theirs',
  Effect.gen(function* () {
    const person = Str.slice(ALEX, 0, -1);
    const other = `${ALEX}/meal-1/0.jpg`;
    yield* journal({ _tag: 'Put', keys: [other, ...Arr.makeBy(1005, (index) => `${person}/m${index}/0.jpg`)] });
    yield* journal({ _tag: 'RemoveAll', person });
    yield* holds(person, []);
    yield* holds(ALEX, [other]);
  }),
  { timeout: 60_000 },
);
