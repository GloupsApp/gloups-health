import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';

/**
 * The national catalogue, products, additives and shared estimates, in the EU.
 * Apart from the accounts, so that loading a catalogue does not hold up a sign-in.
 */
export const LibraryDb = Cloudflare.D1.Database('LibraryDb', {
  jurisdiction: 'eu',
  migrations: `${import.meta.dirname}/../../migrations/library`,
}).pipe(RemovalPolicy.protect(Alchemy.Stack.useSync(({ stage }) => stage === 'prod')));
