import * as Str from "effect/String";

import { formatKg, formatTargetKg } from "#format/progress-format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Group } from "#kit/Group";
import { NumberField } from "#kit/NumberField";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { Change, type ProfileDraft } from "../draft.ts";

/** The road from one weight to the other, down or up. */
const Slope = <Msg>(h: Look<Msg>, isLosing: boolean) => {
  const { color } = theme(h.reads.app.scheme);
  const line = isLosing ? "M0 4L230 28" : "M0 28L230 4";

  return Svg.Svg({
    height: 32,
    stretch: true,
    viewBox: [0, 0, 230, 32],
    width: "100%",
  })
    .props({
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
    })
    .children(
      Svg.Path.props({
        d: `${line}V32H0Z`,
        fill: color.accent,
        fillOpacity: 0.12,
      }),
      Svg.Path.props({
        d: line,
        fill: "none",
        stroke: color.accent,
        strokeDasharray: [4, 3],
        strokeWidth: 2,
        vectorEffect: "non-scaling-stroke",
      })
    );
};

/** Their weight, the one they aim at, and the road between; or the one to keep. */
export const GoalCard = <Msg>(
  h: Look<Msg>,
  {
    aimsUnderFloor,
    arrival,
    draft,
    onChange,
    suggestedKg,
    trendArrival,
  }: {
    readonly draft: ProfileDraft;
    readonly suggestedKg: number | null;
    readonly aimsUnderFloor: boolean;
    /** By the scale's own trend, while goal and target are the saved ones. */
    readonly trendArrival: string | null;
    /** By the pace chosen. */
    readonly arrival: string | null;
    readonly onChange: (change: Change) => Msg;
  }
) => {
  const { language, largeText, scheme } = h.reads.app;
  const { row } = beside(h);
  const { color, radius, space, text } = theme(scheme);
  const card = Group(h).key("goal").style({
    gap: space.sm,
    padding: space.lg,
  });
  const weight = `${formatKg(draft.weightKg, language)}\u00A0kg`;

  if (draft.goal === "maintain") {
    return card.children(
      h.view.children(
        Text(h, "caption", "inkSecondary").children(
          t(language, "account.profile.stayAround")
        ),
        Text(h, "figure").children(weight)
      )
    );
  }

  /** When they get there: by the trend, by the pace, or not at all. */
  const arrives = () => {
    if (draft.targetWeightKg === null) {
      return t(language, "account.profile.pickTarget");
    }

    if (trendArrival !== null) {
      return Str.capitalize(trendArrival);
    }

    return arrival === null
      ? t(language, "account.profile.noDate")
      : t(language, "account.profile.rates.byDate", { date: arrival });
  };

  return card.children(
    h.view
      .style({
        alignItems: "flex-end",
        gap: space.md,
        justifyContent: "space-between",
        ...row,
      })
      .children(
        h.view.style({ flexShrink: 1 }).children(
          Text(h, "caption", "inkSecondary").children(
            t(language, "account.profile.weighIn")
          ),
          Text(h, "figure")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .children(weight)
        ),
        h.view
          .style({ alignItems: largeText ? "stretch" : "flex-end" })
          .children(
            Text(h, "caption", "inkSecondary").children(
              t(language, "account.targetWeight")
            ),
            // Drawn as a field: it is the one figure meant to be typed first.
            h.view
              .style({
                alignItems: "center",
                backgroundColor: color.surface,
                borderRadius: radius.pill,
                flexDirection: "row",
                gap: space.xs,
                minHeight: 44,
                minWidth: 110,
                paddingHorizontal: space.md,
              })
              .children(
                NumberField(h, {
                  key: "target",
                  onEmit: {
                    Changed: ({ value }) =>
                      onChange(
                        Change.Figure({ field: "targetWeightKg", value })
                      ),
                  },
                  props: { value: draft.targetWeightKg },
                  view: ({ input }) =>
                    input(
                      h.input
                        .placeholder(
                          suggestedKg === null
                            ? ""
                            : formatTargetKg(suggestedKg, language)
                        )
                        .prop(
                          "accessibilityLabel",
                          t(language, "account.profile.targetWeightKilos")
                        )
                        .style({
                          ...text.figure,
                          color: aimsUnderFloor ? color.accentText : color.ink,
                          flex: 1,
                          minHeight: 44,
                          padding: 0,
                          textAlign: "right",
                        })
                    ),
                }),
                Text(h, "meta", "inkSecondary").children("kg")
              )
          )
      ),
    Slope(h, draft.goal === "lose"),
    h.view
      // Two dates, or large text, take a line of their own.
      .style({
        columnGap: space.md,
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
      })
      .children(
        Text(h, "caption", "inkSecondary").children(
          t(
            language,
            trendArrival === null
              ? "account.profile.atThisPace"
              : "account.profile.atYourPace"
          )
        ),
        Text(h, "meta").children(arrives())
      )
  );
};
