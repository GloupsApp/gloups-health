import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Schema from 'effect/Schema';
import * as HttpApi from 'effect/http-api/HttpApi';
import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint';
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup';
import * as HttpApiMiddleware from 'effect/http-api/HttpApiMiddleware';
import * as HttpApiSchema from 'effect/http-api/HttpApiSchema';
import { agentScopeSchema } from './agent-access';
import { mobileEventBatchSchema } from './telemetry';

/*
 * What the app, the web and the store call that is neither a command nor a view
 * of the health journal. A request that does not fit its schema gets an empty
 * 400. Errors carry no detail: their name is the whole answer.
 */

type Branded = { readonly brand: unique symbol };

/** No session, or one that has ended. */
export class SignedOut extends Schema.TaggedError<SignedOut, Branded>()('SignedOut', {}, { httpApiStatus: 401 }) {}

/** Too many requests in a minute. Sending again later is right. */
export class TooManyRequests extends Schema.TaggedError<TooManyRequests, Branded>()(
  'TooManyRequests',
  {},
  { httpApiStatus: 429 },
) {}

/** The person never connected this agent, or already sent it away. */
export class AgentNotConnected extends Schema.TaggedError<AgentNotConnected, Branded>()(
  'AgentNotConnected',
  {},
  { httpApiStatus: 404 },
) {}

/** No such photo, or someone else's: the answer does not say which. */
export class PhotoNotFound extends Schema.TaggedError<PhotoNotFound, Branded>()(
  'PhotoNotFound',
  {},
  { httpApiStatus: 404 },
) {}

/** Nobody has a picture of this product. */
export class ImageNotFound extends Schema.TaggedError<ImageNotFound, Branded>()(
  'ImageNotFound',
  {},
  { httpApiStatus: 404 },
) {}

/** This catalogue, or its list of changes, has not been built. */
export class CatalogueNotBuilt extends Schema.TaggedError<CatalogueNotBuilt, Branded>()(
  'CatalogueNotBuilt',
  {},
  { httpApiStatus: 404 },
) {}

/** The webhook does not carry the store's secret. */
export class WebhookRefused extends Schema.TaggedError<WebhookRefused, Branded>()(
  'WebhookRefused',
  {},
  { httpApiStatus: 401 },
) {}

/** Who `SignedIn` found: Better Auth's id for them, as plain text so this package needs no domain. */
export class SignedInPerson extends Context.Service<SignedInPerson, { readonly personId: string }>()(
  '@gloups/contracts/edge-api/SignedInPerson',
) {}

/** The app's token, or the web's session cookie. An agent's token opens nothing here. */
export class SignedIn extends HttpApiMiddleware.Service<SignedIn, { provides: SignedInPerson }>()('gloups/SignedIn', {
  error: SignedOut,
}) {}

/** Runs before the body is decoded, so a stranger learns nothing from its shape. */
export class SignedWebhook extends HttpApiMiddleware.Service<SignedWebhook>()('gloups/SignedWebhook', {
  error: WebhookRefused,
}) {}

/** Counts a request before anything else looks at it. */
export class RateLimit extends HttpApiMiddleware.Service<RateLimit>()('gloups/RateLimit', {
  error: TooManyRequests,
}) {}

/** An agent someone let into their account. */
export const ConnectedAgent = Schema.Struct({
  clientId: Schema.String,
  name: Schema.String,
  uri: Schema.NullOr(Schema.String),
  scopes: Schema.Array(agentScopeSchema),
  connectedAt: Schema.DateTimeUtcFromString,
});
export interface ConnectedAgent extends Schema.Schema.Type<typeof ConnectedAgent> {}

/** Under `/api`, because the web's Worker forwards nothing else. */
const agents = HttpApiGroup.make('agents')
  .add(HttpApiEndpoint.get('list', '/api/me/agents', { success: Schema.Array(ConnectedAgent) }))
  .add(
    HttpApiEndpoint.delete('disconnect', '/api/me/agents/:clientId', {
      params: { clientId: Schema.String },
      success: HttpApiSchema.NoContent,
      error: AgentNotConnected,
    }),
  )
  .middleware(SignedIn)
  .middleware(RateLimit);

const jpegStream = HttpApiSchema.StreamUint8Array({ contentType: 'image/jpeg' });

/** The phone makes its photos far smaller. */
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

/** How every JPEG begins. */
const JPEG_START = [0xff, 0xd8, 0xff];

/** The bytes of a photo: looked at, or an account could keep files of any kind with us. */
export const PhotoBytes = Schema.Uint8Array.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(PHOTO_MAX_BYTES),
  Schema.makeFilter((bytes) => Arr.every(JPEG_START, (byte, at) => bytes[at] === byte)),
);

/** Where a photo is kept, which is what a meal calls it. It follows from the meal, so one sent twice is kept once. */
export function photoKey(photo: {
  readonly personId: string;
  readonly mealId: string;
  readonly position: number;
}): string {
  return `${photo.personId}/${photo.mealId}/${photo.position}.jpg`;
}

/** The widths a card and a meal's header ask for. Any other would fill the bucket with copies. */
export const PhotoWidth = Schema.Literals(['160', '480']);
export type PhotoWidth = typeof PhotoWidth.Type;

/** Both become part of `photoKey`, so neither may hold a slash or a dot. */
const photoAddress = {
  mealId: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/u)),
  position: Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 99 })),
};

const photos = HttpApiGroup.make('photos')
  .add(
    /** The key follows from the address, so a photo sent twice is kept once. */
    HttpApiEndpoint.put('save', '/media/photos/:mealId/:position', {
      params: photoAddress,
      payload: PhotoBytes.pipe(HttpApiSchema.asUint8Array({ contentType: 'image/jpeg' })),
      success: Schema.Struct({ key: Schema.String }),
      /** Counted by person too: one with many addresses is still one. */
      error: TooManyRequests,
    }),
  )
  .add(
    /** For a photo whose meal never came to be. One that is already gone is fine. */
    HttpApiEndpoint.delete('remove', '/media/photos/:mealId/:position', {
      params: photoAddress,
      success: HttpApiSchema.NoContent,
    }),
  )
  .add(
    /** By key, because photos from before the rebuild keep the keys they had. */
    HttpApiEndpoint.get('read', '/media/photo', {
      query: { key: Schema.String, width: Schema.optionalKey(PhotoWidth) },
      success: jpegStream,
      error: PhotoNotFound,
    }),
  )
  .middleware(SignedIn)
  .middleware(RateLimit);

/** The countries a phone can hold the catalogue of. */
export const OfflineCountry = Schema.Literals(['fr', 'us']);
export type OfflineCountry = typeof OfflineCountry.Type;

const catalogue = HttpApiGroup.make('catalogue')
  .add(
    /** A packaging shot is public, so it needs no session and caches anywhere. */
    HttpApiEndpoint.get('image', '/catalog/image/:code', {
      params: { code: Schema.String.check(Schema.isPattern(/^(?:\d{8}|\d{12,14})$/u)) },
      query: { size: Schema.optionalKey(Schema.Literal('full')) },
      success: jpegStream,
      error: ImageNotFound,
    }),
  )
  .add(
    HttpApiEndpoint.get('file', '/catalog/offline/catalog.sqlite', {
      query: { country: OfflineCountry },
      success: HttpApiSchema.StreamUint8Array({ contentType: 'application/vnd.sqlite3' }),
      error: CatalogueNotBuilt,
    }).middleware(SignedIn),
  )
  .add(
    /** What changed since the build before, for a phone that holds that one. */
    HttpApiEndpoint.get('changes', '/catalog/offline/delta.json', {
      query: { country: OfflineCountry },
      success: HttpApiSchema.StreamUint8Array({ contentType: 'application/json' }),
      error: CatalogueNotBuilt,
    }).middleware(SignedIn),
  )
  .middleware(RateLimit);

/** Anonymous: no session is asked for, and sending one would name the person. */
const events = HttpApiGroup.make('events')
  .add(
    HttpApiEndpoint.post('record', '/api/telemetry/mobile', {
      payload: mobileEventBatchSchema,
      success: HttpApiSchema.Accepted,
    }),
  )
  .middleware(RateLimit);

/** The slice of the store's event that decides whether someone is paying. */
const StoreEvent = Schema.Struct({
  /** The same each time the store sends this event again. */
  id: Schema.NonEmptyString,
  type: Schema.String,
  /** Missing from a transfer, which is about more than one person. */
  app_user_id: Schema.optionalKey(Schema.NonEmptyString),
  /** Every name of whom a subscription left, and of whom it went to. */
  transferred_from: Schema.NonEmptyString.pipe(Schema.Array, Schema.optionalKey),
  transferred_to: Schema.NonEmptyString.pipe(Schema.Array, Schema.optionalKey),
  product_id: Schema.optionalKey(Schema.String),
  expiration_at_ms: Schema.Finite.pipe(Schema.NullOr, Schema.optionalKey),
  event_timestamp_ms: Schema.optionalKey(Schema.Finite),
});

/** Not rate limited: only the store knows the secret, and a refused purchase would come late. */
const billing = HttpApiGroup.make('billing').add(
  HttpApiEndpoint.post('webhook', '/billing/webhook', {
    payload: Schema.Struct({ event: StoreEvent }),
    /** False when the event changed nothing: that is no error on the store's side. */
    success: Schema.Struct({ handled: Schema.Boolean }),
  }).middleware(SignedWebhook),
);

/** The API's endpoints beside sign-in, the agents' `/mcp` and the health journal. */
export class EdgeApi extends HttpApi.make('gloups-edge')
  .add(agents)
  .add(photos)
  .add(catalogue)
  .add(events)
  .add(billing) {}
