import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { Catalogue, OfflineCountry, OfflineManifest as Manifest } from '../Catalogue.external.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

/** Which catalogue a phone can hold, so it knows whether its own is the latest. */
export class OfflineManifest extends Domain.Query(
  'OfflineManifest',
  {
    input: { country: OfflineCountry },
    /** Null when none was built for that country. */
    success: Schema.NullOr(Manifest),
    middleware: [Session, Throttle],
  },
  { description: 'The version and the size of the catalogue a phone can hold.' },
) {}

export const OfflineManifestLive = OfflineManifest.toLayer(
  Effect.gen(function* () {
    const catalogue = yield* Catalogue;
    return ({ country }) => catalogue.manifest({ country });
  }),
);
