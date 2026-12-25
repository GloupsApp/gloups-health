import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";

import { beside } from "#kit/beside";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { Change } from "../draft.ts";
import type { Rate } from "../rates.ts";

/** The paces to pick from, each with what it costs and where it leads. */
export const PaceCard = <Msg>(
  h: Look<Msg>,
  {
    chosen,
    onChange,
    rates,
  }: {
    readonly rates: readonly Rate[];
    readonly chosen: number;
    readonly onChange: (change: Change) => Msg;
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return Group(h)
    .prop("role", "radiogroup")
    .children(
      Arr.map(rates, ({ aside, detail, kgPerWeek, label, warning }, index) => {
        const isOn = kgPerWeek === chosen;

        return Tap(h, {
          id: `rate:${kgPerWeek}`,
          onPress: onChange(Change.Rate({ rateKgPerWeek: kgPerWeek })),
          state: { checked: isOn, selected: isOn },
        })
          .key(String(kgPerWeek))
          .props({
            accessibilityLabel: Arr.join(
              Arr.filter([label, detail, warning], Predicate.isNotNull),
              ". "
            ),
            role: "radio",
          })
          .style({
            alignItems: "center",
            borderTopColor: color.line,
            borderTopWidth: index === 0 ? 0 : hairline,
            flexDirection: "row",
            gap: space.sm,
            marginLeft: space.lg,
            minHeight: 58,
            paddingRight: space.lg,
            paddingVertical: 10,
          })
          .children(
            h.view.style({ flex: 1, gap: 2 }).children(
              h.view
                .style({
                  alignItems: "baseline",
                  columnGap: space.sm,
                  justifyContent: "space-between",
                  ...beside(h).row,
                })
                .children(
                  Text(h, isOn ? "bodyStrong" : "body")
                    .style({ flexShrink: 1 })
                    .children(label),
                  aside !== null &&
                    Text(h, "caption", "inkSecondary")
                      .prop("numberOfLines", 1)
                      .children(aside)
                ),
              Text(h, "caption", "inkSecondary").children(detail),
              warning !== null &&
                h.view
                  .style({
                    alignSelf: "flex-start",
                    backgroundColor: color.surface,
                    borderRadius: radius.pill,
                    marginTop: 4,
                    paddingHorizontal: space.sm,
                    paddingVertical: 3,
                  })
                  .children(
                    Text(h, "meta", "accentText")
                      .prop("numberOfLines", 1)
                      .style({ fontSize: 12, lineHeight: 16 })
                      .children(warning)
                  )
            ),
            // Its room is kept, so the words stay put whichever is ticked.
            h.view.style({ alignItems: "flex-end", width: 24 }).children(
              isOn &&
                Icon({
                  color: color.accent,
                  name: "check",
                  size: 17,
                  weight: "bold",
                })
            )
          );
      })
    );
};
