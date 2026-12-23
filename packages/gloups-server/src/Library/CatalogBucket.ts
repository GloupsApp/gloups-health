import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';

/**
 * Pictures of products, and the catalogues phones download. Production's bucket
 * is older than this Worker: another name or property here would replace it.
 */
export const CatalogBucket = Cloudflare.R2.Bucket(
  'GloupsCatalog',
  Alchemy.Stack.useSync(({ stage }) => ({
    jurisdiction: 'eu' as const,
    locationHint: 'weur' as const,
    forceDestroy: stage !== 'prod',
  })),
);
