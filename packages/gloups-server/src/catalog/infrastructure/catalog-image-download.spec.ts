import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import type { Database } from '../../db/database';
import { catalogImageClient, downloadCatalogImage } from './catalog-image-download';

const BARCODE = '3033710065967';
const BYTES = new Uint8Array([1, 2, 3]);

let asked: string[];

beforeEach(() => {
  asked = [];
});

function database(catalogUrl: string | null, productUrl: string | null = null) {
  return {
    query: {
      catalogEntry: { findFirst: () => Effect.succeed(catalogUrl === null ? undefined : { imageUrl: catalogUrl }) },
      product: { findFirst: () => Effect.succeed(productUrl === null ? undefined : { imageUrl: productUrl }) },
    },
  } as unknown as Database['Service'];
}

const answering = (response: () => Response) =>
  catalogImageClient(
    HttpClient.make((request, url) => {
      asked.push(url.href);
      return Effect.succeed(HttpClientResponse.fromWeb(request, response()));
    }),
    { directory: '/catalog', lookupUserAgent: 'Lookups/1.0', imageUserAgent: 'Images/1.0' },
  );

const download = (db: Database['Service'], respond: () => Response, full = false) =>
  downloadCatalogImage(db, answering(respond), BARCODE, full);

describe('downloadCatalogImage', () => {
  it('takes the product table when the catalogue has no shot', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bytes = yield* download(
          database(null, 'https://images.openfoodfacts.org/images/products/303/front_fr.4.400.jpg'),
          () => new Response(BYTES),
        );

        expect(bytes).toEqual(BYTES);
        expect(asked).toEqual(['https://static.openfoodfacts.org/images/products/303/front_fr.4.400.jpg']);
      }),
    ));

  it('asks the full cut of a shot from the fast host', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* download(
          database('https://images.openfoodfacts.org/images/products/303/front_fr.12.200.jpg'),
          () => new Response(BYTES),
          true,
        );

        expect(asked).toEqual(['https://static.openfoodfacts.org/images/products/303/front_fr.12.full.jpg']);
      }),
    ));

  it.each([
    'https://attacker.example/images/products/303/front_fr.12.200.jpg',
    'http://169.254.169.254/latest/meta-data',
    'https://attacker.example/https://images.openfoodfacts.org/x.jpg',
    'https://static.openfoodfacts.org.attacker.example/x.jpg',
  ])('fetches nothing from %s', (url) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bytes = yield* download(database(url), () => new Response(BYTES));
        expect(bytes).toBeNull();
        expect(asked).toEqual([]);
      }),
    ));

  it('has no image without an address, a good answer or a body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const shot = 'https://static.openfoodfacts.org/images/products/303/front_fr.12.200.jpg';

        const unknown = yield* download(database(null), () => new Response(BYTES));
        expect(unknown).toBeNull();
        const refused = yield* download(database(shot), () => new Response('', { status: 404 }));
        expect(refused).toBeNull();
        const empty = yield* download(database(shot), () => new Response(new Uint8Array()));
        expect(empty).toBeNull();
      }),
    ));
});
