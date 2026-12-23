// The home screen widget reads what the app leaves in their shared storage.
// See targets/widget. Only iOS has it: elsewhere, these do nothing.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { expo } from "./Module.ts";

/** The day's figures, by the names the widget reads. */
export const WidgetDay = Schema.Struct({
  /** The day they are of: the widget shows none for a day that is not its own. */
  date: Schema.String,
  budget: Schema.Finite,
  eaten: Schema.Finite,
  remaining: Schema.Finite,
  moved: Schema.Finite,
  usual: Schema.Finite,
  bonus: Schema.Finite,
});

export type WidgetDay = typeof WidgetDay.Type;

/** None of these fails: a widget that misses an update stops nothing. */
export class Widget extends Context.Service<
  Widget,
  {
    readonly showDay: (day: WidgetDay) => Effect.Effect<void>;
    /** Empties it, for someone who leaves. */
    readonly clearDay: Effect.Effect<void>;
    /** The app's language, which can differ from the phone's. */
    readonly setLanguage: (language: string) => Effect.Effect<void>;
  }
>()("@gloups/mobile/native/services/Widget") {}

const GROUP = "group.app.gloups.health";
const KIND = "GloupsWidget";

interface ExtensionStorage {
  readonly setString: (key: string, value: string, group: string) => void;
  readonly remove: (key: string, group: string) => void;
  readonly reloadWidget: (kind: string) => void;
}

const extension = expo<ExtensionStorage>("ExtensionStorage");

const encodeDay = Schema.encodeEffect(Schema.fromJsonString(WidgetDay));

/** Has it drawn again once `use` has written to it. */
const storage = (method: string, use: (native: ExtensionStorage) => void) =>
  Effect.ignore(
    extension(method, (native) => {
      use(native);
      native.reloadWidget(KIND);
    })
  );

export const layer = Layer.sync(Widget, () => {
  /** What the widget shows, so an unchanged day is not drawn again. */
  let shown: string | null = null;

  return Widget.of({
    showDay: (day) =>
      encodeDay(day).pipe(
        Effect.flatMap((payload) =>
          payload === shown
            ? Effect.void
            : storage("showDay", (native) => {
                native.setString("day", payload, GROUP);
                shown = payload;
              })
        ),
        Effect.ignore
      ),
    clearDay: storage("clearDay", (native) => {
      shown = null;
      native.remove("day", GROUP);
    }),
    setLanguage: (language) =>
      storage("setLanguage", (native) =>
        native.setString("language", language, GROUP)
      ),
  });
});

/** What a test's widget shows. */
export interface TestWidget {
  day?: WidgetDay | undefined;
  language?: string;
}

export const layerTest = (shown: TestWidget = {}): Layer.Layer<Widget> =>
  Layer.succeed(
    Widget,
    Widget.of({
      showDay: (day) => Effect.sync(() => void (shown.day = day)),
      clearDay: Effect.sync(() => void (shown.day = undefined)),
      setLanguage: (language) =>
        Effect.sync(() => void (shown.language = language)),
    })
  );
