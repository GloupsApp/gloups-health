import * as Schema from 'effect/Schema';

/** Route groups, never paths: a path can hold an id. */
export const MOBILE_SCREENS = [
  'activity',
  'batch',
  'camera',
  'coach',
  'courses',
  'cuisine',
  'day',
  'history',
  'home',
  'log',
  'macro',
  'manual',
  'meal',
  'nutrient',
  'onboarding',
  'paywall',
  'photo',
  'product',
  'products',
  'progress',
  'scanner',
  'session',
  'settings',
  'week',
  'weight',
  'welcome',
] as const;

/**
 * Every field is a closed list or a bounded number. Nothing here can carry a
 * person's words or data, and an event has no account, device, or request id.
 */
export const mobileEventSchema = Schema.Struct({
  name: Schema.Literals(['screen', 'http', 'startup', 'js_error', 'queue_dropped']),
  operation: Schema.Literals([...MOBILE_SCREENS, 'api', 'app_start', 'queue', 'render_js', 'unhandled_js', 'unknown']),
  outcome: Schema.Literals([
    'success',
    'error',
    'dropped',
    'http_2xx',
    'http_3xx',
    'http_4xx',
    'http_5xx',
    'network_error',
  ]),
  platform: Schema.Literals(['ios', 'android']),
  release: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._+-]{1,64}$/u)),
  timestamp: Schema.DateFromString,
  durationMs: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 300_000 }))),
  count: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 }))),
});

export const mobileEventBatchSchema = Schema.Struct({
  events: Schema.Array(mobileEventSchema).check(Schema.isMaxLength(20)),
});

export type MobileEvent = typeof mobileEventSchema.Type;
export type MobileEventBatch = typeof mobileEventBatchSchema.Type;
