// Someone who uses the app, and reads it in French.
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";

import { t } from "../../src/i18n/index.ts";
import { app, soon } from "../app-on-phone.ts";
import { labelled } from "../kit/bench.ts";

type Values = Readonly<Record<string, unknown>>;

/** What the app says for `key`. */
export const said = (key: string): string => t("fr", key as never);

/** The same for a key with something to put in. */
export const saidWith =
  (key: string) =>
  (values: Values): string =>
    t("fr", key as never, values as never);

/** Their hands and eyes. They wait for what the journal answers when it can. */
export const using = Effect.gen(function* () {
  const { device, home, open, play } = yield* app;
  const finds = (what: Locator.Locator) => soon(play.expect(what).toExist());
  const presses = (label: string) => {
    // The one on top: a sheet can repeat the words of the page under it.
    const last = Locator.make(label, (root) =>
      Arr.takeRight(Locator.all(root, labelled(label)), 1)
    );

    return finds(last).pipe(
      Effect.andThen(play.fire(last, "press", { x: 0, y: 0 }))
    );
  };

  return {
    device,
    finds,
    home,
    open,
    play,
    press: (key: string) => presses(said(key)),
    presses,
    sees: (key: string) => finds(Locator.text(said(key))),
    types: (key: string, value: string) =>
      play.fire(labelled(said(key)), "input", { value }),
    /** Answers the system's own dialog. */
    answers: (key: string) =>
      Effect.andThen(
        Effect.sync(() => {
          device.answerAlert(said(key));
        }),
        TestHost.settle
      ),
    selects: (selectedScreenKey: string) =>
      play.fire(Locator.tag("rnsTabs"), "tabSelected", {
        provenance: 1,
        selectedScreenKey,
      }),
  };
});
