import "./native-views/react-native.ts";
import type * as Native from "@effect/ui-native/Native";
import * as NativeRouter from "@effect/ui-native/NativeRouter";
import { TestDevice } from "@effect/ui-native/testing";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Locator, Play, TestHost } from "effect/ui/testing";

import { App, props } from "../src/App.ts";
import * as Locales from "../src/native/services/Locales.ts";
import * as Storage from "../src/native/services/Storage.ts";
import * as SystemBackground from "../src/native/services/SystemBackground.ts";
import { AppRoute } from "../src/routes.ts";

export const sheets = Locator.tag("rnsModalScreen");

/** The sheet on top: the last one drawn. */
export const topSheet = Locator.make("the sheet on top", (root) =>
  Arr.takeRight(Locator.all(root, sheets), 1)
);

/**
 * A phone that reads French, and writes its window's colours to `windows`. The
 * app is started by `link` when there is one.
 */
export const phone = ({
  link,
  os,
  windows = [],
}: {
  readonly link?: string;
  readonly os: "ios" | "android";
  readonly windows?: Native.Color[];
}) =>
  NativeRouter.layer({ prefixes: ["gloups://"], routes: AppRoute }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        TestDevice.layer(os).pipe(
          Layer.tap((built) =>
            Effect.sync(() => {
              Context.get(built, TestDevice.TestDevice).setInitialURL(link);
            })
          )
        ),
        Locales.layerTest([
          { languageCode: "fr", languageTag: "fr-CA", regionCode: "CA" },
        ]),
        Storage.layerMemory,
        SystemBackground.layerTest(windows)
      )
    ),
    Layer.provideMerge(TestHost.layer())
  );

/** The whole app on that phone. */
export const app = Effect.gen(function* () {
  const device = yield* TestDevice.TestDevice;
  const play = yield* Play.make(App, props);
  return {
    device,
    play,
    open: (path: string) =>
      Effect.andThen(
        Effect.sync(() => {
          device.receiveURL(`gloups://${path}`);
        }),
        TestHost.settle
      ),
  };
});
