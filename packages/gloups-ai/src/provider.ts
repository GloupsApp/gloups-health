import * as Config from 'effect/Config';

/**
 * Who answers. Another one is another privacy policy: change both in the same
 * pull request. A key that is there is no reason to use it.
 */
export const aiProvider = Config.Literals(['cloudflare', 'anthropic'], 'GLOUPS_AI_PROVIDER').pipe(
  Config.withDefault('cloudflare' as const),
);
