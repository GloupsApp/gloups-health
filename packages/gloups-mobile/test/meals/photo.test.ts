import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Router from "effect/ui/Router";
import { Locator } from "effect/ui/testing";

import { findPhotoLive } from "../../src/cards/FindPhoto.ts";
import { PhotoPage } from "../../src/pages/photo.ts";
import { bench, phone } from "../kit/bench.ts";

const visited: unknown[] = [];
const signedIn = Layer.mergeAll(
  phone,
  findPhotoLive({
    baseUrl: "https://api.example.test",
    token: Effect.succeed(Redacted.make("synthetic")),
  }),
  Router.Back.toLayer(() =>
    Effect.sync(() => {
      visited.push("back");

      return "navigated" as const;
    })
  )
);

const image = Locator.tag("image");
const page = (props: Parameters<typeof PhotoPage>[1]["props"]) =>
  bench((h) => PhotoPage(h, { props }));

it.effect("shows each photo whole, behind the session, one to a page", () =>
  Effect.gen(function* () {
    const { play, press } = yield* page({
      id: "m1",
      photos: ["sam/m1/0.jpg", "sam/m1/1.jpg"],
    });
    yield* play.expect(image).toHaveCount(2);
    expect(play.root.all(image)[0]?.props).toMatchObject({
      resizeMode: "contain",
      source: {
        headers: { authorization: "Bearer synthetic" },
        uri: "https://api.example.test/media/photo?key=sam%2Fm1%2F0.jpg",
      },
    });
    yield* play.expect(Locator.text("1 / 2")).toExist();
    yield* play.fire(Locator.tag("scroll"), "momentumScrollEnd", {
      contentHeight: 0,
      contentWidth: 780,
      height: 0,
      width: 390,
      x: 390,
      y: 0,
    });
    yield* play.expect(Locator.text("2 / 2")).toExist();
    yield* press("Close the photo");
    expect(visited).toStrictEqual(["back"]);
  }).pipe(Effect.scoped, Effect.provide(signedIn))
);

it.effect("shows a packaging at its full size, with no session", () =>
  Effect.gen(function* () {
    const { play } = yield* page({ id: "3017620422003", kind: "product" });
    const [picture] = play.root.all(image);
    expect(picture?.props?.["source"]).toStrictEqual({
      uri: "https://api.gloups.app/catalog/image/3017620422003?size=full",
    });
    yield* play.expect(Locator.text(/\//u)).toBeAbsent();
  }).pipe(Effect.scoped, Effect.provide(signedIn))
);
