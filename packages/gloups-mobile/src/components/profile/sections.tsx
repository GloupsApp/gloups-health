import {
  MAX_SAFE_DEFICIT_RATIO,
  MIN_BUDGET_KCAL,
  dailyDeltaKcal,
  project,
} from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { AnimatedNumber } from "@/components/animated-number";
import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { MeasureRow } from "@/components/measure-row";
import { NumberField } from "@/components/number-field";
import { Segmented } from "@/components/segmented";
import { Tap } from "@/components/tap";
import { healthStoreOffered } from "@/health/offered";
import { formatNumber } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { formatDay, formatKg, formatTargetKg } from "@/lib/progress-format";
import type { ProfileDraft } from "@/store/me";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

type Draft = ProfileDraft;

export type Panel = "body" | "activity" | "meals";

type SetDraft = (draft: Draft) => void;

const USUAL_MEALS: {
  type: Draft["skippedMoments"][number];
  label:
    | "account.profile.breakfast"
    | "common.mealType.lunch"
    | "common.mealType.dinner";
}[] = [
  { label: "account.profile.breakfast", type: "breakfast" },
  { label: "common.mealType.lunch", type: "lunch" },
  { label: "common.mealType.dinner", type: "dinner" },
];

const RATES = [0.25, 0.5, 0.75] as const;

const SEXES = ["male", "female"] as const;

/** What a toggle adds or removes slides in; the blocks below follow instead of jumping. */
export const settle = LinearTransition.duration(220).reduceMotion(
  ReduceMotion.System
);
export const appear = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
export const vanish = FadeOut.duration(140).reduceMotion(ReduceMotion.System);

const kg = (value: number) => formatNumber(value);

export const footerStyle = (theme: Theme) => [
  theme.text.caption,
  { color: theme.color.inkSecondary, paddingHorizontal: theme.space.lg },
];

export const warningStyle = (theme: Theme) => [
  theme.text.caption,
  { color: theme.color.accentText, paddingHorizontal: theme.space.lg },
];

/** Each meal ticked or not; one meal a day always stays: a day of three fasts is not a habit to plan for. */
const toggleSkipped = (
  skipped: Draft["skippedMoments"],
  type: Draft["skippedMoments"][number],
  on: boolean
) => {
  if (!on) {
    return skipped.filter((one) => one !== type);
  }

  return skipped.length < 2 ? [...skipped, type] : skipped;
};

/** One shape whatever the figures, so a row keeps its height while they change. */
const rateDetail = (
  t: TFunction,
  losing: boolean,
  maintenance: number,
  daily: number,
  part: number
) => {
  if (!losing) {
    return t("account.profile.rates.more", { kcal: formatKcal(daily) });
  }

  return maintenance === 0
    ? t("account.profile.rates.less", { kcal: formatKcal(daily) })
    : t("account.profile.rates.lessShare", {
        kcal: formatKcal(daily),
        percent: Math.round(part * 100),
      });
};

/*
  Each rate says what it takes from a day, the share of what this person
  spends, and when it arrives; the ones past a quarter are named as such
  before being touched.
*/
export const rateOptions = (
  t: TFunction,
  draft: Draft,
  maintenance: number,
  now: Date
) => {
  const losing = draft.goal === "lose";

  return RATES.map((rate) => {
    const asked = Math.round(Math.abs(dailyDeltaKcal(draft.goal, rate)));

    // A loss stops at the floor, so the day may give up less than the rate asks.
    const daily = losing
      ? Math.max(0, Math.min(asked, maintenance - MIN_BUDGET_KCAL[draft.sex]))
      : asked;

    const part = !losing || maintenance === 0 ? 0 : daily / maintenance;
    // The projection Progrès draws, run at this pace from the latest weigh-in.
    const effective = asked === 0 ? 0 : (rate * daily) / asked;

    const reached =
      draft.targetWeightKg === null || effective <= 0
        ? null
        : project(
            draft.weightKg,
            losing ? -effective : effective,
            draft.targetWeightKg,
            draft.activityLevel,
            now
          );

    const date = reached === null ? null : formatDay(reached.onDate);

    return {
      aside:
        date === null
          ? undefined
          : t("account.profile.rates.perWeek", { rate: kg(rate) }),
      date,
      detail: rateDetail(t, losing, maintenance, daily, part),
      label:
        date === null
          ? t("account.profile.rates.perWeek", { rate: kg(rate) })
          : t("account.profile.rates.byDate", { date }),
      tag:
        part > MAX_SAFE_DEFICIT_RATIO
          ? t("account.profile.rates.tooFast")
          : undefined,
      value: String(rate),
    };
  });
};

type Rate = ReturnType<typeof rateOptions>[number];

/** When the target is reached: by the trend, by the chosen pace, or not at all. */
const arrivalLine = (
  t: TFunction,
  targetWeightKg: number | null,
  trendArrival: string | null,
  arrival: string | null
) => {
  if (targetWeightKg === null) {
    return t("account.profile.pickTarget");
  }

  if (trendArrival !== null) {
    return `${trendArrival.charAt(0).toUpperCase()}${trendArrival.slice(1)}`;
  }

  return arrival === null
    ? t("account.profile.noDate")
    : t("account.profile.rates.byDate", { date: arrival });
};

/** Where the usual movement comes from: Health, nothing yet, or a typical day. */
const activityNote = (theme: Theme, t: TFunction, usual: number | null) => {
  if (usual !== null) {
    return (
      <Text style={[theme.text.caption, { color: theme.color.positiveText }]}>
        {t("account.profile.readFromHealth")}
      </Text>
    );
  }

  if (healthStoreOffered()) {
    return (
      <>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("account.profile.noWatch")}
        </Text>
        <Button
          label={t("account.profile.linkHealth")}
          variant="secondary"
          size="compact"
          onPress={() => router.push("/settings/health")}
          style={{ alignSelf: "flex-start" }}
        />
      </>
    );
  }

  return (
    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
      {t("account.profile.typicalDayOnly")}
    </Text>
  );
};

/** One figure of the body, as a form row. */
const Measure = ({
  label,
  value,
  onChange,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
}) => {
  const { t } = useTranslation();

  return (
    <MeasureRow
      label={label}
      value={value}
      onChange={onChange}
      suffix={suffix}
      accessibilityLabel={
        suffix === undefined
          ? label
          : t("account.profile.inUnit", { label, unit: suffix })
      }
    />
  );
};

/** The figure every choice moves, what it is made of, and for a moment how far it moved. */
export const Budget = ({
  value,
  maintenance,
  adjust,
  goal,
  dim,
}: {
  value: number;
  maintenance: number;
  adjust: number;
  goal: Draft["goal"];
  dim: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const previous = useRef(value);
  const [delta, setDelta] = useState(0);

  useEffect(() => {
    if (value === previous.current) {
      return;
    }

    setDelta(value - previous.current);
    previous.current = value;
    const timer = setTimeout(() => setDelta(0), 1600);

    return () => clearTimeout(timer);
  }, [value]);

  const gap = Math.abs(maintenance - value);

  // The bar is the larger of the two figures; the lighter part is what the goal takes or adds.
  const share =
    maintenance <= 0
      ? 1
      : Math.min(value, maintenance) / Math.max(value, maintenance);

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: 6,
        opacity: dim ? 0.5 : 1,
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.md,
      }}
    >
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, flex: 1 },
          ]}
        >
          {t("account.dailyGoal")}
        </Text>
        {/* Its room is kept while empty, so the figure beside it never shifts. */}
        <Text
          numberOfLines={1}
          style={[
            theme.text.meta,
            { color: theme.color.inkSecondary, textAlign: "right", width: 76 },
          ]}
        >
          {delta === 0
            ? ""
            : `${delta > 0 ? "+" : ""}${formatKcal(delta)}\u00A0cal`}
        </Text>
        <AnimatedNumber
          value={value}
          format={(figure) => `${formatKcal(figure)}\u00A0cal`}
          style={[theme.text.figure, { color: theme.color.ink }]}
        />
      </View>
      {maintenance > 0 && (
        <View
          style={{
            backgroundColor:
              goal === "gain" ? `${theme.color.accent}59` : theme.color.track,
            borderRadius: 4,
            flexDirection: "row",
            height: 8,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              backgroundColor: theme.color.accent,
              width: `${share * 100}%`,
            }}
          />
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          gap: theme.space.sm,
          justifyContent: "space-between",
        }}
      >
        <Text
          numberOfLines={1}
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, flexShrink: 1 },
          ]}
        >
          {goal === "maintain"
            ? t("account.profile.budget.maintain")
            : t("account.profile.budget.burn", {
                kcal: formatKcal(maintenance),
              })}
        </Text>
        {goal !== "maintain" && (
          <Text
            numberOfLines={1}
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {`${t(goal === "lose" ? "account.profile.budget.less" : "account.profile.budget.more", { kcal: formatKcal(gap) })}${adjust === 0 ? "" : t("account.profile.budget.adjusted")}`}
          </Text>
        )}
      </View>
    </View>
  );
};

export const Section = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <Animated.View layout={settle} style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{label}</Eyebrow>
      {children}
    </Animated.View>
  );
};

/** A grouped row that opens its settings in place, with its current value on the trailing side. */
const Disclosure = ({
  label,
  value,
  accessibilityValue,
  open,
  onPress,
  first = false,
}: {
  label: string;
  value: string;
  accessibilityValue?: string;
  open: boolean;
  onPress: () => void;
  first?: boolean;
}) => {
  const theme = useTheme();

  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={`${label}, ${accessibilityValue ?? value}`}
      accessibilityState={{ expanded: open }}
      style={{ paddingLeft: theme.space.lg }}
    >
      <View
        style={{
          alignItems: "center",
          borderTopColor: theme.color.line,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: 48,
          paddingRight: theme.space.md,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.ink }]}>
          {label}
        </Text>
        {/* One line whatever the figures: it sits above the fields being typed in. */}
        <Text
          numberOfLines={1}
          style={[
            theme.text.body,
            { color: theme.color.inkSecondary, flex: 1, textAlign: "right" },
          ]}
        >
          {value}
        </Text>
        <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}>
          <Icon
            name="chevron"
            size={14}
            weight="bold"
            color={theme.color.inkSecondary}
          />
        </View>
      </View>
    </Tap>
  );
};

export const SaveButton = ({
  saving,
  unsafe,
  onSave,
}: {
  saving: boolean;
  unsafe: boolean;
  onSave: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      disabled={saving || unsafe}
      onPress={onSave}
      accessibilityLabel={t("common.save")}
      accessibilityState={{ busy: saving, disabled: saving || unsafe }}
      dim={!saving}
      style={{
        alignItems: "flex-end",
        justifyContent: "center",
        minHeight: 44,
        minWidth: 100,
        paddingHorizontal: theme.space.sm,
      }}
    >
      {saving ? (
        <ActivityIndicator color={theme.color.accent} />
      ) : (
        <Text
          style={[
            theme.text.bodyStrong,
            { color: theme.color.accentText, fontWeight: "700" },
          ]}
        >
          {t("common.save")}
        </Text>
      )}
    </Tap>
  );
};

/** The weigh-in, the target and the road between them, or the weight to stay around. */
export const GoalCard = ({
  draft,
  setDraft,
  suggested,
  aimsUnderFloor,
  trendArrival,
  arrival,
}: {
  draft: Draft;
  setDraft: SetDraft;
  suggested: number;
  aimsUnderFloor: boolean;
  trendArrival: string | null;
  arrival: string | null;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const losing = draft.goal === "lose";

  return (
    <Animated.View
      layout={settle}
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: theme.space.sm,
        padding: theme.space.lg,
      }}
    >
      {draft.goal === "maintain" ? (
        <View>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("account.profile.stayAround")}
          </Text>
          <Text
            style={[theme.text.figure, { color: theme.color.ink }]}
          >{`${formatKg(draft.weightKg)}\u00A0kg`}</Text>
        </View>
      ) : (
        <>
          <View
            style={{
              alignItems: "flex-end",
              flexDirection: "row",
              gap: theme.space.md,
              justifyContent: "space-between",
            }}
          >
            <View style={{ flexShrink: 1 }}>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("account.profile.weighIn")}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[theme.text.figure, { color: theme.color.ink }]}
              >{`${formatKg(draft.weightKg)}\u00A0kg`}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("account.targetWeight")}
              </Text>
              {/* Drawn as a field, always there: the one figure on this screen meant to be typed first. */}
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: theme.color.surface,
                  borderRadius: theme.radius.pill,
                  flexDirection: "row",
                  gap: theme.space.xs,
                  minHeight: 44,
                  minWidth: 110,
                  paddingHorizontal: theme.space.md,
                }}
              >
                <NumberField
                  value={draft.targetWeightKg}
                  onChange={(targetWeightKg) =>
                    setDraft({ ...draft, targetWeightKg })
                  }
                  placeholder={formatTargetKg(suggested)}
                  accessibilityLabel={t("account.profile.targetWeightKilos")}
                  style={[
                    theme.text.figure,
                    {
                      color: aimsUnderFloor
                        ? theme.color.accentText
                        : theme.color.ink,
                      flex: 1,
                      minHeight: 44,
                      padding: 0,
                      textAlign: "right",
                    },
                  ]}
                />
                <Text
                  style={[theme.text.meta, { color: theme.color.inkSecondary }]}
                >
                  kg
                </Text>
              </View>
            </View>
          </View>
          <Svg
            width="100%"
            height={32}
            viewBox="0 0 230 32"
            preserveAspectRatio="none"
          >
            <Path
              d={losing ? "M0 4L230 28V32H0Z" : "M0 28L230 4V32H0Z"}
              fill={theme.color.accent}
              fillOpacity={0.12}
            />
            <Path
              d={losing ? "M0 4L230 28" : "M0 28L230 4"}
              fill="none"
              stroke={theme.color.accent}
              strokeWidth={2}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          </Svg>
          <View
            style={{
              flexDirection: "row",
              gap: theme.space.md,
              justifyContent: "space-between",
            }}
          >
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {trendArrival === null
                ? t("account.profile.atThisPace")
                : t("account.profile.atYourPace")}
            </Text>
            <Text style={[theme.text.meta, { color: theme.color.ink }]}>
              {arrivalLine(t, draft.targetWeightKg, trendArrival, arrival)}
            </Text>
          </View>
        </>
      )}
    </Animated.View>
  );
};

/** The paces to pick from, each with what it costs a day and where it leads. */
export const PaceSection = ({
  draft,
  setDraft,
  rates,
  arrival,
  tooFast,
  safeRate,
}: {
  draft: Draft;
  setDraft: SetDraft;
  rates: Rate[];
  arrival: string | null;
  tooFast: boolean;
  safeRate: number;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const losing = draft.goal === "lose";
  const footer = footerStyle(theme);

  return (
    <Section
      label={
        arrival === null
          ? t("account.profile.pace")
          : t("account.profile.keepPace")
      }
    >
      <View
        accessibilityRole="radiogroup"
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        {rates.map((option, index) => {
          const active = option.value === String(draft.rateKgPerWeek);

          return (
            <Tap
              key={option.value}
              onPress={() =>
                setDraft({
                  ...draft,
                  rateKgPerWeek: Number(option.value),
                })
              }
              accessibilityRole="radio"
              accessibilityState={{ checked: active, selected: active }}
              accessibilityLabel={`${option.label}. ${option.detail}${option.tag === undefined ? "" : `. ${option.tag}`}`}
              style={{ paddingLeft: theme.space.lg }}
            >
              <View
                style={{
                  alignItems: "center",
                  borderTopColor: theme.color.line,
                  borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                  flexDirection: "row",
                  gap: theme.space.sm,
                  minHeight: 58,
                  paddingRight: theme.space.lg,
                  paddingVertical: 10,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <View
                    style={{
                      alignItems: "baseline",
                      flexDirection: "row",
                      gap: theme.space.sm,
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={[
                        active ? theme.text.bodyStrong : theme.text.body,
                        { color: theme.color.ink, flexShrink: 1 },
                      ]}
                    >
                      {option.label}
                    </Text>
                    {option.aside !== undefined && (
                      <Text
                        numberOfLines={1}
                        style={[
                          theme.text.caption,
                          { color: theme.color.inkSecondary },
                        ]}
                      >
                        {option.aside}
                      </Text>
                    )}
                  </View>
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {option.detail}
                  </Text>
                  {option.tag !== undefined && (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: theme.color.surface,
                        borderRadius: theme.radius.pill,
                        marginTop: 4,
                        paddingHorizontal: theme.space.sm,
                        paddingVertical: 3,
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          theme.text.meta,
                          {
                            color: theme.color.accentText,
                            fontSize: 12,
                            lineHeight: 16,
                          },
                        ]}
                      >
                        {option.tag}
                      </Text>
                    </View>
                  )}
                </View>
                {/* A fixed slot, so the words beside it keep their place whichever row is ticked. */}
                <View style={{ alignItems: "flex-end", width: 24 }}>
                  {active && (
                    <Icon
                      name="check"
                      size={17}
                      weight="bold"
                      color={theme.color.accent}
                    />
                  )}
                </View>
              </View>
            </Tap>
          );
        })}
      </View>
      {losing && (
        <Text style={[footer, tooFast && { color: theme.color.accentText }]}>
          {t("account.profile.maxPace", { rate: kg(safeRate) })}
        </Text>
      )}
    </Section>
  );
};

/** The body, the movement and the usual meals, each opening in place. */
export const ProfileDetails = ({
  draft,
  setDraft,
  open,
  onToggle,
  usual,
  minor,
}: {
  draft: Draft;
  setDraft: SetDraft;
  open: Panel | null;
  onToggle: (section: Panel) => void;
  usual: number | null;
  minor: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const losing = draft.goal === "lose";
  const warning = warningStyle(theme);
  const sexLabel = t(`account.sex.${draft.sex}`);

  const eaten = USUAL_MEALS.filter(
    (meal) => !draft.skippedMoments.includes(meal.type)
  );

  return (
    <Animated.View layout={settle} style={{ gap: 6 }}>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        <Disclosure
          first
          label={t("account.profile.you")}
          value={`${sexLabel}, ${draft.heightCm}\u00A0cm, ${formatKg(draft.weightKg)}\u00A0kg`}
          accessibilityValue={t(`account.profile.bodyA11y.${draft.sex}`, {
            cm: draft.heightCm,
            kg: formatKg(draft.weightKg),
            sex: sexLabel,
            year: draft.birthYear,
          })}
          open={open === "body"}
          onPress={() => onToggle("body")}
        />
        {open === "body" && (
          <Animated.View
            entering={appear}
            exiting={vanish}
            layout={settle}
            style={{ paddingBottom: theme.space.xs }}
          >
            <View
              style={{
                gap: theme.space.md,
                paddingBottom: theme.space.md,
                paddingHorizontal: theme.space.lg,
              }}
            >
              <Segmented
                options={[
                  { label: t("account.sex.male"), value: "male" },
                  { label: t("account.sex.female"), value: "female" },
                ]}
                value={draft.sex}
                onChange={(value) => {
                  const sex = SEXES.find((one) => one === value);

                  if (sex !== undefined) {
                    setDraft({ ...draft, expecting: false, sex });
                  }
                }}
              />
              {draft.sex === "female" && (
                <Animated.View
                  entering={appear}
                  exiting={vanish}
                  layout={settle}
                  style={{ gap: 6 }}
                >
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {t("account.profile.pregnancy")}
                  </Text>
                  <Segmented
                    options={[
                      { label: t("account.profile.no"), value: "no" },
                      { label: t("account.profile.yes"), value: "yes" },
                    ]}
                    value={draft.expecting ? "yes" : "no"}
                    onChange={(value) =>
                      setDraft(
                        value === "yes" && losing
                          ? {
                              ...draft,
                              expecting: true,
                              goal: "maintain",
                              rateKgPerWeek: 0,
                              targetWeightKg: null,
                            }
                          : { ...draft, expecting: value === "yes" }
                      )
                    }
                  />
                </Animated.View>
              )}
            </View>
            <Measure
              label={t(`account.profile.bornIn.${draft.sex}`)}
              value={draft.birthYear}
              onChange={(birthYear) => setDraft({ ...draft, birthYear })}
            />
            <Measure
              label={t("account.measure.height")}
              suffix="cm"
              value={draft.heightCm}
              onChange={(heightCm) => setDraft({ ...draft, heightCm })}
            />
            <Measure
              label={t("account.measure.weight")}
              suffix="kg"
              value={draft.weightKg}
              onChange={(weightKg) => setDraft({ ...draft, weightKg })}
            />
            {healthStoreOffered() && (
              <Text
                style={[
                  theme.text.caption,
                  {
                    color: theme.color.inkSecondary,
                    paddingBottom: theme.space.sm,
                    paddingHorizontal: theme.space.lg,
                    paddingTop: theme.space.xs,
                  },
                ]}
              >
                {t("account.profile.weightFollows")}
              </Text>
            )}
          </Animated.View>
        )}

        <Disclosure
          label={t("account.profile.activity")}
          value={
            usual === null
              ? t("account.profile.typicalDay")
              : t("account.profile.perDay", { kcal: formatKcal(usual) })
          }
          open={open === "activity"}
          onPress={() => onToggle("activity")}
        />
        {open === "activity" && (
          <Animated.View
            entering={appear}
            exiting={vanish}
            layout={settle}
            style={{
              gap: theme.space.md,
              paddingBottom: theme.space.lg,
              paddingHorizontal: theme.space.lg,
            }}
          >
            {activityNote(theme, t, usual)}
          </Animated.View>
        )}

        <Disclosure
          label={t("account.profile.meals")}
          value={eaten.map((meal) => t(meal.label)).join(", ")}
          open={open === "meals"}
          onPress={() => onToggle("meals")}
        />
        {open === "meals" && (
          <Animated.View entering={appear} exiting={vanish} layout={settle}>
            {USUAL_MEALS.map((meal) => {
              const on = !draft.skippedMoments.includes(meal.type);

              return (
                <Tap
                  key={meal.type}
                  onPress={() =>
                    setDraft({
                      ...draft,
                      skippedMoments: toggleSkipped(
                        draft.skippedMoments,
                        meal.type,
                        on
                      ),
                    })
                  }
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={{ paddingLeft: theme.space.xxl }}
                >
                  <View
                    style={{
                      alignItems: "center",
                      borderTopColor: theme.color.line,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      flexDirection: "row",
                      minHeight: 44,
                      paddingRight: theme.space.lg,
                    }}
                  >
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.ink, flex: 1 },
                      ]}
                    >
                      {t(meal.label)}
                    </Text>
                    {on && (
                      <Icon
                        name="check"
                        size={17}
                        weight="bold"
                        color={theme.color.accent}
                      />
                    )}
                  </View>
                </Tap>
              );
            })}
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.inkSecondary,
                  paddingHorizontal: theme.space.lg,
                  paddingVertical: theme.space.md,
                },
              ]}
            >
              {t("account.profile.uncheckMeal")}
            </Text>
          </Animated.View>
        )}
      </View>
      {minor && (
        <Animated.View entering={appear} exiting={vanish} layout={settle}>
          <Text style={warning}>{t("account.profile.minor")}</Text>
        </Animated.View>
      )}
    </Animated.View>
  );
};
