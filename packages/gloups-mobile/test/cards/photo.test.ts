import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { FindPhoto, widthFor } from "../../src/cards/FindPhoto.ts";
import { MealPhoto } from "../../src/cards/MealPhoto.ts";
import { bench } from "../kit/bench.ts";
import { phone } from "./phone.ts";

const plate = {
  mealType: "lunch",
  radius: 10,
  size: 44,
  source: "photo",
  title: "Poke bowl",
} as const;
const key = "synthetic-person/m 1/0.jpg";

const image = Locator.tag("image");
const shapes = Locator.tag("svgEllipse");
const outline = Locator.tag("svgPath");

layer(phone(), { buildPerTest: true })("a photo of a meal", (it) => {
  it.effect("is asked for with the session, no larger than it is drawn", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) => MealPhoto(h, { ...plate, photo: key }));

      expect(drawn.props(image)).toMatchObject({
        borderRadius: 10,
        resizeMode: "cover",
        source: {
          headers: { authorization: "Bearer synthetic" },
          uri: "https://api.example.test/media/photo?key=synthetic-person%2Fm+1%2F0.jpg&width=160",
        },
        width: 44,
      });
    })
  );

  it.effect("is an outline, not a dish, while it is looked up", () =>
    Effect.gen(function* () {
      const found = yield* Deferred.make<null>();
      const Slow = FindPhoto.toLayer(() => Deferred.await(found));
      const drawn = yield* bench((h) =>
        MealPhoto(h, { ...plate, photo: key })
      ).pipe(Effect.provide(Slow));

      yield* drawn.play.expect(shapes).toBeAbsent();
      yield* drawn.play.expect(outline).toExist();
      yield* Deferred.succeed(found, null);
      yield* drawn.play.expect(shapes).toExist();
    })
  );

  it.effect("gives way to a drawing when it cannot be loaded", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) => MealPhoto(h, { ...plate, photo: key }));
      yield* drawn.play.fire(image, "error", {});

      yield* drawn.play.expect(image).toBeAbsent();
      yield* drawn.play.expect(shapes).toExist();
    })
  );

  it.effect("shows a package whole", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        MealPhoto(h, { ...plate, photo: key, source: "barcode" })
      );

      expect(drawn.props(image)["resizeMode"]).toBe("contain");
    })
  );

  it.effect("is a drawing where there is none, or an outline untitled", () =>
    Effect.gen(function* () {
      const { title: _, ...untitled } = plate;
      const dish = yield* bench((h) =>
        MealPhoto(h, { ...plate, photo: undefined })
      );
      const bare = yield* bench((h) =>
        MealPhoto(h, { ...untitled, photo: undefined })
      );

      yield* dish.play.expect(shapes).toExist();
      yield* bare.play.expect(shapes).toBeAbsent();
      yield* bare.play.expect(outline).toExist();
    })
  );

  it("comes in the two sizes the server keeps", () => {
    expect(Arr.map([28, 53, 54, 400], (size) => widthFor(size))).toStrictEqual([
      "160",
      "160",
      "480",
      "480",
    ]);
  });
});

layer(phone({ session: null }), { buildPerTest: true })(
  "a photo without a session",
  (it) => {
    it.effect("is a drawing", () =>
      Effect.gen(function* () {
        const drawn = yield* bench((h) =>
          MealPhoto(h, { ...plate, photo: key })
        );

        yield* drawn.play.expect(shapes).toExist();
      })
    );
  }
);
