import { afterAll as afterAllTests, expect } from 'bun:test';
import * as Test from '@alchemy.run/test/Bun';
import * as Alchemy from 'alchemy';
import type { ProviderCollectionLike } from 'alchemy/Provider';
import { Array as Arr, Effect, type Layer, Option, String as Str } from 'effect';
import { configured } from '../stack.ts';

interface Named {
  readonly name: string;
  readonly url: string;
}
/** `stacks/revenuecat-webhook.ts`, which lives outside this package, so TypeScript is told what the test uses of it. */
interface WebhookStack {
  readonly RevenueCatWebhook: (id: string, props: Named & { readonly projectId: string }) => Effect.Effect<unknown>;
  readonly revenueCatProviders: () => Layer.Layer<ProviderCollectionLike>;
}
const { RevenueCatWebhook, revenueCatProviders }: WebhookStack = await import(
  new URL('../../../../stacks/revenuecat-webhook.ts', import.meta.url).pathname
);

const PATH = '/projects/proj-synthetic/integrations/webhooks';
const integration = (id: string, { name, url }: Named) => ({
  object: 'webhook_integration',
  project_id: 'proj-synthetic',
  created_at: 0,
  environment: null,
  app_id: null,
  status: 'active',
  id,
  name,
  url,
});

/** What the project already holds, one a page: ours comes last, still at the address of before. */
const pages = [
  { items: [integration('other', { name: 'Not ours', url: 'https://other.example.test' })], next_page: `${PATH}?starting_after=other` },
  { items: [integration('ours', { name: 'Ours', url: 'https://old.example.test' })], next_page: null },
] as const;
/** Every change asked of the store. */
const changes: string[] = [];
const store = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) => {
    const { pathname, searchParams } = new URL(request.url);
    if (request.method === 'GET') {
      return Response.json({ object: 'list', url: PATH, ...pages[searchParams.has('starting_after') ? 1 : 0] });
    }
    return request.text().then((body) => {
      const sent = Str.match(/"url":"([^"]*)"/)(body).pipe(
        Option.flatMap((found) => Arr.get(found, 1)),
        Option.getOrElse(() => ''),
      );
      const id = pathname === PATH ? 'made' : Str.replace(`${PATH}/`, '')(pathname);
      changes.push(`${request.method} ${id} ${sent}`);
      return Response.json(
        integration(id, { name: 'synthetic', url: sent }),
        { status: id === 'made' ? 201 : 200 },
      );
    });
  },
});
afterAllTests(() => store.stop(true));

const providers = revenueCatProviders();
const { test, deploy } = Test.make({ providers, state: Alchemy.inMemoryState() });

test(
  'the store has one webhook of each name, changed in place',
  Effect.gen(function* () {
    const state = Alchemy.inMemoryState();
    const stackOf = (named: Named) =>
      Alchemy.Stack(
        `Webhook${named.name}`,
        { providers, state },
        Effect.as(RevenueCatWebhook('Webhook', { projectId: 'proj-synthetic', ...named }), {}),
      );
    const env = configured({
      REVENUECAT_API_KEY: 'synthetic',
      REVENUECAT_API_BASE_URL: `http://127.0.0.1:${store.port}`,
    });
    const stage = 'pr-7';

    // Someone made it by hand: it is taken over.
    yield* deploy(stackOf({ name: 'Ours', url: 'https://new.example.test' }), { stage }).pipe(env);
    // Known by now, so found without its name.
    yield* deploy(stackOf({ name: 'Ours', url: 'https://newer.example.test' }), { stage }).pipe(env);
    yield* deploy(stackOf({ name: 'Missing', url: 'https://new.example.test' }), { stage }).pipe(env);

    expect(changes).toEqual([
      'POST ours https://new.example.test',
      'POST ours https://newer.example.test',
      'POST made https://new.example.test',
    ]);
  }),
  { timeout: 60_000 },
);
