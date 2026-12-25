// Reminders the phone keeps by itself. When one comes while the app is open,
// native asks JavaScript whether to show it.
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { expo, type NativeError } from "./Module.ts";
import {
  type Permission,
  permissionOf,
  type PermissionResponse,
} from "./Permission.ts";

/** Comes every day at a time of the phone's clock. */
export interface Reminder {
  /** Takes the place of the one that had this id. */
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** Where it leads, for `opened`. */
  readonly href: string;
  readonly hour: number;
  readonly minute: number;
}

/** Comes once, with a sound. */
export interface Alert extends Pick<
  Reminder,
  "body" | "href" | "id" | "title"
> {
  readonly at: number;
}

const TIMER = "gloups.timer.";

/**
 * What the alerts of the timers are grouped under. Android 16 puts those of an
 * app that names no group in one of its own, and only the first of them then
 * rings: the second dish would burn in silence.
 */
const TIMERS = "gloups.timers";

/** The alert of a timer, by the place of its step. */
export const timerId = (step: number): string => `${TIMER}${step}`;

export const isTimer = (id: string): boolean => Str.startsWith(id, TIMER);

export class Notifications extends Context.Service<
  Notifications,
  {
    readonly permission: Effect.Effect<Permission, NativeError>;
    /** Shows the system's question if it still can, and says the answer. */
    readonly request: Effect.Effect<Permission, NativeError>;
    /** Whether an alert comes on time. Without it Android may hold it back. */
    readonly exact: Effect.Effect<Permission, NativeError>;
    /**
     * Opens the system's screen that allows it, and says the answer once the
     * person is back. Android restarts an app that loses it there, and then
     * this never ends: nothing may wait for it.
     */
    readonly requestExact: Effect.Effect<Permission, NativeError>;
    readonly schedule: (
      planned: Alert | Reminder
    ) => Effect.Effect<void, NativeError>;
    /**
     * Rings now, if the phone has not yet: without exact alarms, Android holds
     * an alert back, and rings once for all those it then delivers together.
     */
    readonly ringLate: (alert: Alert) => Effect.Effect<void, NativeError>;
    /** Drops what is planned. */
    readonly cancelWhere: (
      isOne: (id: string) => boolean
    ) => Effect.Effect<void, NativeError>;
    /** Drops what the phone still shows. */
    readonly dismissWhere: (
      isOne: (id: string) => boolean
    ) => Effect.Effect<void, NativeError>;
    /** Drops what is planned, and what the phone still shows. */
    readonly clear: Effect.Effect<void, NativeError>;
    /**
     * The `href` of each reminder the person taps, the one that launched the
     * app first. Each is told once, to the first who listens.
     */
    readonly opened: Stream.Stream<string>;
  }
>()("@gloups/mobile/native/services/Notifications") {}

interface PermissionsModule {
  readonly getPermissionsAsync: () => Promise<PermissionResponse>;
  readonly requestPermissionsAsync: (
    asked:
      | {
          readonly allowAlert: true;
          readonly allowBadge: true;
          readonly allowSound: true;
        }
      | undefined
  ) => Promise<PermissionResponse>;
  readonly getExactAlarmPermissionsAsync: () => Promise<PermissionResponse>;
  readonly requestExactAlarmPermissionsAsync: () => Promise<PermissionResponse>;
}

interface Scheduler {
  readonly scheduleNotificationAsync: (
    id: string,
    content: {
      readonly title: string;
      readonly body: string;
      readonly data: { readonly href: string };
      readonly sound?: "default";
      readonly threadIdentifier?: string;
    },
    trigger:
      | {
          readonly type: "daily";
          readonly hour: number;
          readonly minute: number;
        }
      | {
          readonly type: "date";
          readonly timestamp: number;
          /** On Android, on time if `exact` is allowed. iOS reads none of it. */
          readonly delivery: "alarmClock";
        }
      /** Now. */
      | null
  ) => Promise<string>;
  readonly getAllScheduledNotificationsAsync: () => Promise<
    readonly { readonly identifier: string }[]
  >;
  readonly cancelScheduledNotificationAsync: (id: string) => Promise<void>;
  readonly cancelAllScheduledNotificationsAsync: () => Promise<void>;
}

interface Presenter {
  readonly getPresentedNotificationsAsync: () => Promise<
    readonly { readonly request: { readonly identifier: string } }[]
  >;
  readonly dismissNotificationAsync: (id: string) => Promise<void>;
  readonly dismissAllNotificationsAsync: () => Promise<void>;
}

interface Emitter {
  readonly addListener: (
    event: "onDidReceiveNotificationResponse",
    listener: () => void
  ) => { readonly remove: () => void };
  readonly getLastNotificationResponse: () => unknown;
  readonly clearLastNotificationResponse: () => void;
}

interface Handler {
  readonly addListener: (
    event: "onHandleNotification",
    listener: (event: { readonly id: string }) => void
  ) => { readonly remove: () => void };
  readonly handleNotificationAsync: (
    id: string,
    behavior: {
      readonly shouldPlaySound: boolean;
      readonly shouldSetBadge: boolean;
      readonly shouldShowBanner: boolean;
      readonly shouldShowList: boolean;
    }
  ) => Promise<void>;
}

const permissions = expo<PermissionsModule>(
  "ExpoNotificationPermissionsModule"
);

/** iOS is always on time, and has no such question. */
const exactly = (
  method: string,
  ask: (native: PermissionsModule) => Promise<PermissionResponse>
): Effect.Effect<Permission, NativeError> =>
  Effect.flatMap(Native.Device, ({ os }) =>
    os === "ios"
      ? Effect.succeed("granted")
      : Effect.map(permissions(method, ask), permissionOf)
  );

const scheduler = expo<Scheduler>("ExpoNotificationScheduler");

const presenter = expo<Presenter>("ExpoNotificationPresenter");

const emitter = expo<Emitter>("ExpoNotificationsEmitter");

const handler = expo<Handler>("ExpoNotificationsHandlerModule");

const Data = Schema.Struct({ href: Schema.String });

/** iOS answers `data`, Android `dataString`, the same as JSON. */
const Response = Schema.Struct({
  notification: Schema.Struct({
    request: Schema.Struct({
      content: Schema.Union([
        Schema.Struct({ dataString: Schema.fromJsonString(Data) }),
        Schema.Struct({ data: Data }),
      ]),
    }),
  }),
});

const hrefOf = (response: unknown): Option.Option<string> =>
  Option.map(
    Schema.decodeUnknownOption(Response)(response),
    ({ notification: { request } }) =>
      "data" in request.content
        ? request.content.data.href
        : request.content.dataString.href
  );

const opened = Stream.callback<string, NativeError>(
  Effect.fnUntraced(function* (hrefs) {
    // Native keeps the last tap and also sends it. Reading the kept one, and
    // clearing it, tells each once whether or not anyone listened in time.
    const take = (native: Emitter) => {
      const href = hrefOf(native.getLastNotificationResponse());
      native.clearLastNotificationResponse();

      if (Option.isSome(href)) {
        Queue.offerUnsafe(hrefs, href.value);
      }
    };

    yield* Effect.acquireRelease(
      emitter("listen", (native) =>
        native.addListener("onDidReceiveNotificationResponse", () =>
          take(native)
        )
      ),
      (subscription) => Effect.sync(() => subscription.remove())
    );
    yield* emitter("last", take);
  })
);

/**
 * While the app is open, only a timer rings: the app shows by itself what a
 * reminder says. Native waits three seconds for an answer, then shows and rings
 * whatever came, so a reminder is answered too.
 */
const answering = Effect.gen(function* () {
  const come = yield* Queue.unbounded<string>();

  yield* Effect.acquireRelease(
    handler("listen", (native) =>
      native.addListener("onHandleNotification", ({ id }) => {
        Queue.offerUnsafe(come, id);
      })
    ),
    (subscription) => Effect.sync(() => subscription.remove())
  );
  yield* Stream.fromQueue(come).pipe(
    Stream.runForEach((id) => {
      const rings = isTimer(id);

      return Effect.ignore(
        handler("answer", (native) =>
          native.handleNotificationAsync(id, {
            shouldPlaySound: rings,
            shouldSetBadge: false,
            shouldShowBanner: rings,
            shouldShowList: rings,
          })
        )
      );
    }),
    Effect.forkScoped
  );
});

/** The ids of what is planned. */
const planned = scheduler("list", (native) =>
  native.getAllScheduledNotificationsAsync()
).pipe(Effect.map(Arr.map(({ identifier }) => identifier)));

const cancel = (id: string) =>
  scheduler("cancel", (native) => native.cancelScheduledNotificationAsync(id));

const contentOf = ({ body, href, title }: Alert | Reminder) => ({
  title,
  body,
  data: { href },
});
const ringing = { sound: "default", threadIdentifier: TIMERS } as const;

const service = Layer.succeed(
  Notifications,
  Notifications.of({
    permission: Effect.map(
      permissions("get", (native) => native.getPermissionsAsync()),
      permissionOf
    ),
    request: Effect.flatMap(Native.Device, ({ os }) =>
      permissions("request", (native) =>
        native.requestPermissionsAsync(
          os === "ios"
            ? { allowAlert: true, allowBadge: true, allowSound: true }
            : undefined
        )
      )
    ).pipe(Effect.map(permissionOf)),
    exact: exactly("getExact", (native) =>
      native.getExactAlarmPermissionsAsync()
    ),
    requestExact: exactly("requestExact", (native) =>
      native.requestExactAlarmPermissionsAsync()
    ),
    schedule: (one) => {
      const { id } = one;
      const content = contentOf(one);

      return Effect.asVoid(
        scheduler("schedule", (native) =>
          "at" in one
            ? native.scheduleNotificationAsync(
                id,
                { ...content, ...ringing },
                {
                  type: "date",
                  timestamp: one.at,
                  delivery: "alarmClock",
                }
              )
            : native.scheduleNotificationAsync(id, content, {
                type: "daily",
                hour: one.hour,
                minute: one.minute,
              })
        )
      );
    },
    ringLate: Effect.fnUntraced(function* (alert) {
      const { id } = alert;
      const ids = yield* planned;

      if (Arr.contains(ids, id)) {
        yield* cancel(id);
        yield* scheduler("ring", (native) =>
          native.scheduleNotificationAsync(
            id,
            { ...contentOf(alert), ...ringing },
            null
          )
        );
      }
    }),
    cancelWhere: (isOne) =>
      Effect.flatMap(planned, (ids) =>
        Effect.forEach(Arr.filter(ids, isOne), cancel, {
          concurrency: 1,
          discard: true,
        })
      ),
    dismissWhere: (isOne) =>
      presenter("list", (native) =>
        native.getPresentedNotificationsAsync()
      ).pipe(
        Effect.map(Arr.map(({ request: { identifier } }) => identifier)),
        Effect.flatMap((ids) =>
          Effect.forEach(
            Arr.filter(ids, isOne),
            (id) =>
              presenter("dismiss", (native) =>
                native.dismissNotificationAsync(id)
              ),
            { concurrency: 1, discard: true }
          )
        )
      ),
    clear: scheduler("cancelAll", (native) =>
      native.cancelAllScheduledNotificationsAsync()
    ).pipe(
      Effect.andThen(
        presenter("dismissAll", (native) =>
          native.dismissAllNotificationsAsync()
        )
      )
    ),
    opened: Stream.catchCause(opened, () => Stream.empty),
  })
);

export const layer = Layer.merge(
  service,
  // Without it the app runs as well: a timer still rings once it is left.
  answering.pipe(Effect.ignore, Layer.effectDiscard)
);

/** What a test's phone answers, and the reminders it holds. */
export interface TestNotifications {
  readonly permission?: Permission;
  /** The answer to the system's question. */
  readonly answer?: Permission;
  /** How often the system's question was asked. */
  readonly asked?: { count: number };
  readonly exact?: Permission;
  /** How often the system's screen for exact alarms was opened. */
  readonly exactAsked?: { count: number };
  readonly scheduled?: Map<string, Alert | Reminder>;
  /** The ids of those it rang, and still shows. */
  readonly shown?: Set<string>;
  /** The reminders the person taps. */
  readonly opened?: Stream.Stream<string>;
}

export const layerTest = ({
  permission = "granted",
  answer = permission,
  asked = { count: 0 },
  exact = "granted",
  exactAsked = { count: 0 },
  scheduled = new Map(),
  shown = new Set(),
  opened: taps = Stream.empty,
}: TestNotifications = {}): Layer.Layer<Notifications> =>
  Layer.sync(Notifications, () => {
    let given = permission;

    return Notifications.of({
      permission: Effect.sync(() => given),
      request: Effect.sync(() => {
        asked.count += 1;
        given = answer;

        return given;
      }),
      exact: Effect.succeed(exact),
      requestExact: Effect.sync(() => {
        exactAsked.count += 1;

        return exact;
      }),
      schedule: (reminder) =>
        Effect.sync(() => void scheduled.set(reminder.id, reminder)),
      ringLate: ({ id }) =>
        Effect.sync(() => {
          if (scheduled.delete(id)) {
            shown.add(id);
          }
        }),
      dismissWhere: (isOne) =>
        Effect.sync(() => {
          for (const id of Arr.filter([...shown], isOne)) {
            shown.delete(id);
          }
        }),
      cancelWhere: (isOne) =>
        Effect.sync(() => {
          for (const id of Arr.filter([...scheduled.keys()], isOne)) {
            scheduled.delete(id);
          }
        }),
      clear: Effect.sync(() => scheduled.clear()),
      opened: taps,
    });
  });
