import * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import * as Component from "effect/ui/Component";
import { Locator, Play, TestHost } from "effect/ui/testing";
import * as UiSchema from "effect/ui/UiSchema";

import {
  Ambient,
  AmbientLive,
  type Surroundings,
} from "../../src/ambient/components/Ambient.ts";
import type { Look } from "../../src/kit/theme.ts";
import * as Locales from "../../src/native/services/Locales.ts";
import * as SystemBackground from "../../src/native/services/SystemBackground.ts";

const Said = UiSchema.TaggedEnum({ Said: { what: Schema.Unknown } });
export type Said = typeof Said.Type;

/** A message that says `what`, which the bench keeps. */
export const say = (what: unknown): Said => Said.Said({ what });

const home: Surroundings = {
  hairline: 0.5,
  hours24: false,
  insets: { bottom: 34, left: 0, right: 0, top: 47 },
  language: "en",
  largeText: false,
  locale: "en-US",
  os: "ios",
  reduceMotion: false,
  reduceTransparency: false,
  scheme: "light",
};

type Drawing<R> = (
  h: Look<Said>,
  said: readonly unknown[]
) => Native.NoTextInput<Said, R>;

/**
 * Draws a piece of the kit for whoever has these surroundings, and keeps what
 * it says.
 */
export const benchIn =
  (around: Partial<Surroundings>) =>
  <R>(view: Drawing<R>) =>
    Effect.gen(function* () {
      const { scheme, ...phoneOf } = { ...home, ...around };
      const device = yield* TestDevice.TestDevice;
      device.setColorScheme(scheme);
      device.setFontScale(phoneOf.largeText ? 3 : 1);
      device.setAccessibility("reduceMotion", phoneOf.reduceMotion);
      device.setAccessibility("reduceTransparency", phoneOf.reduceTransparency);

      const play = yield* Play.make(
        Component.provide(
          Native.component({
            name: "Bench",
            model: Schema.Array(Schema.Unknown),
            message: Said,
            reads: { app: Ambient },
          }).make({
            init: () => [],
            update: { Said: ($, { what }) => Arr.append($.model, what) },
            view: (h, said) => h.view.children(view(h, said)),
          }),
          [
            AmbientLive,
            {
              provider: Ambient,
              props: () => ({ initial: { ...phoneOf, scheme } }),
            },
          ]
        ),
        {}
      );

      return {
        play,
        press: (label: string) =>
          play.fire(labelled(label), "press", { x: 0, y: 0 }),
        props: (locator: Locator.Locator) => play.root.get(locator).props ?? {},
        said: () => play.root.model(),
      };
    });

/** Draws a piece of the kit at home: an iPhone in English, in the light. */
export const bench = benchIn({});

/** Finds what was given the native prop `name`: `Locator.attr` is for HTML. */
export const withProp =
  (name: string) =>
  (value: string | number | boolean): Locator.Locator =>
    Locator.make(`${name}=${value}`, (root) =>
      Arr.filter(Locator.elements(root), ({ props }) => props?.[name] === value)
    );

export const labelled = withProp("accessibilityLabel");

/** A phone for the bench, which keeps no time of its own. */
export const phone = Layer.mergeAll(
  TestDevice.layer("ios"),
  Locales.layerTest([]),
  SystemBackground.layerTest(),
  AtomRegistry.layer
).pipe(Layer.provideMerge(TestHost.layer()));
