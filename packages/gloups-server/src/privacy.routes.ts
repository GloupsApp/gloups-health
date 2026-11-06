import { Effect, Schema } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api';
import { Public } from './http/middleware';

/** The policy lives on the website. Older app builds still link to this address. */
const POLICY_URL = 'https://gloups.app/privacy';

const Moved = Schema.Void.pipe(HttpApiSchema.status(302));

export const privacyApi = HttpApiGroup.make('privacy')
  .add(HttpApiEndpoint.get('page', '/privacy', { success: Moved }))
  .middleware(Public);

export const privacyPage = Effect.succeed(HttpServerResponse.redirect(POLICY_URL, { status: 302 }));
