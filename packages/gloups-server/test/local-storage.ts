import { D1 } from '@alchemy.run/cloudflare-runtime/core/bindings';
import { getPlatformProxy } from '@alchemy.run/cloudflare-runtime/core/platform-proxy';
import { dotAlchemyDirectory } from 'alchemy/AlchemyContext';
import { Effect } from 'effect';

/** A workerd over the folder where the local deploys of these tests keep their databases. */
export const openLocalStorage = (name: string) =>
  getPlatformProxy<{ readonly D1: { readonly fetch: typeof fetch } }>({
    name,
    persist: { directory: `${Effect.runSync(dotAlchemyDirectory)}/local` },
    bindings: [D1.raw({ binding: 'D1', id: name })],
  });
