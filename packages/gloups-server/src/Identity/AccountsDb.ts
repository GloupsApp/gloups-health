import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';

/**
 * Accounts, sessions, connected agents and what the model cost, kept and read
 * only in the EU. Apart from the catalogue, so that putting accounts back to an
 * earlier minute leaves it alone.
 *
 * The files make our own table. Better Auth makes its own at each deploy.
 */
export const AccountsDb = Cloudflare.D1.Database('AccountsDb', {
  jurisdiction: 'eu',
  migrations: `${import.meta.dirname}/../../migrations/accounts`,
}).pipe(RemovalPolicy.protect(Alchemy.Stack.useSync(({ stage }) => stage === 'prod')));
