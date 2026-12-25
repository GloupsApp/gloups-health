import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { TestClock } from "effect/testing";
import { Locator } from "effect/ui/testing";

import { NumberField } from "../../src/kit/NumberField.ts";
import { SearchField } from "../../src/kit/SearchField.ts";
import type { Look } from "../../src/kit/theme.ts";
import { bench, benchIn, phone, type Said, say } from "./bench.ts";

const input = Locator.tag("input");

const field =
  (value: number | null) => (h: Look<Said>, said: readonly unknown[]) => {
    const last = said.at(-1);

    return NumberField(h, {
      onEmit: { Changed: ({ value: changed }) => say(changed) },
      props: { value: typeof last === "number" ? last : value },
      view: (drawn) => drawn.input(h.input.style({ lineHeight: 22 })),
    });
  };

layer(phone, { buildPerTest: true })("a figure", (it) => {
  it.effect("leaves once it is settled, and the letters stay", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ language: "fr" })(field(70));
      const type = (value: string) =>
        drawn.play.fire(input, "input", { value });

      yield* type("72,");
      yield* type("72,5");
      yield* TestClock.adjust("499 millis");
      const early = drawn.said();
      yield* TestClock.adjust("1 millis");
      yield* type("72,50");
      yield* TestClock.adjust("1 second");

      expect(early).toStrictEqual([]);
      expect(drawn.said()).toStrictEqual([72.5]);
      expect(drawn.props(input)["value"]).toBe("72,50");
    })
  );

  it.effect("goes back to the last one when what was left is no figure", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ language: "fr" })(field(72.5));

      yield* drawn.play.fire(input, "input", { value: "0" });
      yield* drawn.play.fire(input, "endEditing", { value: "0" });
      yield* TestClock.adjust("1 second");

      expect(drawn.said()).toStrictEqual([]);
      expect(drawn.props(input)["value"]).toBe("72,5");
    })
  );

  it.effect("leaves at once with the field, and only once", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(field(null));

      yield* drawn.play.fire(input, "input", { value: "80" });
      yield* drawn.play.fire(input, "endEditing", { value: "80" });
      yield* TestClock.adjust("1 second");

      expect(drawn.said()).toStrictEqual([80]);
    })
  );

  it.effect("gives way to one set elsewhere while it settles", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h, said) =>
        h.view.children(
          field(70)(h, said),
          h.view.prop("accessibilityLabel", "One more").on("press", say(75))
        )
      );

      yield* drawn.play.fire(input, "input", { value: "80" });
      yield* TestClock.adjust("200 millis");
      yield* drawn.press("One more");
      yield* TestClock.adjust("1 second");

      expect(drawn.said()).toStrictEqual([75]);
      expect(drawn.props(input)["value"]).toBe("75");
    })
  );

  it.effect("is written in the person's language from the start", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ language: "fr" })(field(72.5));

      expect(drawn.props(input)).toMatchObject({ value: "72,5" });
      // iOS draws a field's text low under one.
      expect(drawn.props(input)["lineHeight"]).toBeUndefined();
    })
  );
});

const search = (h: Look<Said>) =>
  SearchField(h, {
    onEmit: { Searched: ({ query }) => say(query) },
    props: { placeholder: "Search" },
  });

layer(phone, { buildPerTest: true })("a search", (it) => {
  it.effect("tells the settled word, and an empty field at once", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(search);
      const type = (value: string) =>
        drawn.play.fire(input, "input", { value });

      yield* type("app");
      yield* type("apple ");
      yield* TestClock.adjust("300 millis");
      yield* type("apples");
      yield* type("");
      yield* TestClock.adjust("1 second");

      expect(drawn.said()).toStrictEqual(["apple", ""]);
    })
  );
});
