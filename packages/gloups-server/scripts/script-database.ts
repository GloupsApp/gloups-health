import { Effect, Layer } from 'effect';
import { databaseUrl } from '../src/config';
import { databaseLayer } from '../src/db/database';

/** The database DATABASE_URL names, for a script someone runs by hand. */
export const scriptDatabaseLayer = databaseUrl.pipe(Effect.map(databaseLayer), Layer.unwrap);
