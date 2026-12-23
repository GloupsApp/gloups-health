import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';

/**
 * Meals' photos and their smaller copies, stored in the EU. Production's bucket
 * is older than this Worker and is not moved: another name or property here
 * would replace it, and lose the photos.
 */
export const PhotosBucket = Cloudflare.R2.Bucket(
  'GloupsPhotos',
  Alchemy.Stack.useSync(({ stage }) => ({
    jurisdiction: 'eu' as const,
    locationHint: 'weur' as const,
    forceDestroy: stage !== 'prod',
  })),
);
