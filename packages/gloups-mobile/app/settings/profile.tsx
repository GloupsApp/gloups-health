import {
  MAX_SAFE_DEFICIT_RATIO,
  MIN_BUDGET_KCAL,
  ageFromBirthYear,
  computeDailyBudget,
  dailyDeltaKcal,
  project,
  safeRateKgPerWeek,
  ADULT_AGE,
  lowestHealthyKg,
} from "@gloups/contracts";
import { router, usePreventRemove } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { NumberField } from "@/components/NumberField";
import { Segmented } from "@/components/Segmented";
import { Tap } from "@/components/Tap";
import { healthStoreOffered } from "@/health/offered";
import { formatNumber } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { useNow } from "@/lib/now";
import {
  formatArrival,
  formatDay,
  formatKg,
  formatTargetKg,
} from "@/lib/progress-format";
import { useSheetTop } from "@/lib/sheet";
import { useDayStore, todayKey } from "@/store/day";
import { toProfileDraft, useMeStore, type ProfileDraft } from "@/store/me";
import { useProgressStore } from "@/store/progress";
import { useTheme } from "@/theme/useTheme";

type Draft = ProfileDraft;

const USUAL_MEALS: {
  type: Draft["skippedMoments"][number];
  label:
    | "account.profile.breakfast"
    | "common.mealType.lunch"
    | "common.mealType.dinner";
}[] = [
  { type: "breakfast", label: "account.profile.breakfast" },
  { type: "lunch", label: "common.mealType.lunch" },
  { type: "dinner", label: "common.mealType.dinner" },
];

const RATES = [0.25, 0.5, 0.75] as const;

/** What a toggle adds or removes slides in; the blocks below follow instead of jumping. */
const settle = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);
const appear = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
const vanish = FadeOut.duration(140).reduceMotion(ReduceMotion.System);

const GOALS: { value: Draft["goal"]; rate: number }[] = [
  { value: "lose", rate: 0.5 },
  { value: "maintain", rate: 0 },
  { value: "gain", rate: 0.25 },
];

const kg = (value: number) => formatNumber(value);

export default function ProfileSettingsScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const { profile, load, saveProfile } = useMeStore();
  const loadDay = useDayStore((state) => state.load);
  const now = useNow();
  const projection = useProgressStore(
    (state) => state.progress?.projection ?? null
  );

  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [budget, setBudget] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<"body" | "activity" | "meals" | null>(null);
  const saved = useRef(false);
  const [discarded, setDiscarded] = useState(false);

  // Always read afresh: a weigh-in or a review since the last read moves the figures shown here.
  useEffect(() => {
    void load();
    // The arrival date shown here is the one Progrès projects.
    void useProgressStore.getState().load();
  }, [load]);

  // A fresher profile replaces the form as long as nothing was changed in it.
  // Only a new profile resets the form; the draft changing is the person typing.
  const [seenProfile, setSeenProfile] = useState<typeof profile>(null);
  if (profile !== seenProfile) {
    setSeenProfile(profile);
    if (
      profile !== null &&
      (draft === null || JSON.stringify(draft) === JSON.stringify(initial))
    ) {
      const rest = toProfileDraft(profile);
      setDraft(rest);
      setInitial(rest);
      setBudget(profile.baseBudgetKcal);
    }
  }

  const dirty = useMemo(
    () =>
      draft !== null &&
      initial !== null &&
      JSON.stringify(draft) !== JSON.stringify(initial),
    [draft, initial]
  );

  // A swipe or the close button would otherwise drop every change without a word.
  usePreventRemove(dirty && !discarded, ({ repeat }) => {
    if (saved.current) {
      setDiscarded(true);
      repeat();
      return;
    }
    Alert.alert(
      t("account.profile.discard.title"),
      t("account.profile.discard.body"),
      [
        { text: t("common.continue"), style: "cancel" },
        {
          text: t("account.profile.discard.confirm"),
          style: "destructive",
          onPress: () => {
            setDiscarded(true);
            repeat();
          },
        },
      ]
    );
  });

  const save = async () => {
    if (draft === null) return;

    setSaving(true);
    setFailed(false);
    const result = await saveProfile(draft);
    setSaving(false);

    if (result === null) {
      setFailed(true);
      AccessibilityInfo.announceForAccessibility(t("account.profile.failed"));
      return;
    }

    setBudget(result);
    void loadDay(todayKey());
    void useProgressStore.getState().load();
    saved.current = true;
    router.back();
  };

  /**
   * The same arithmetic the server runs, run here as the choices are made:
   * the budget pinned on top answers every change.
   */
  const usual = profile?.usualMovingKcal ?? null;
  const adjust = profile?.adjustKcal ?? 0;
  const live = useMemo(() => {
    if (draft === null) return null;

    const ageYears = ageFromBirthYear(draft.birthYear);
    const body = {
      sex: draft.sex,
      weightKg: draft.weightKg,
      heightCm: draft.heightCm,
      ageYears,
    };
    // Half-typed figures would put a nonsense objective on screen.
    if (
      body.weightKg <= 0 ||
      body.heightCm <= 0 ||
      ageYears <= 0 ||
      ageYears > 120
    )
      return null;

    const budget = computeDailyBudget({
      body,
      activityLevel: draft.activityLevel,
      goal: draft.goal,
      rateKgPerWeek: draft.rateKgPerWeek,
      targetWeightKg: draft.targetWeightKg,
      usualMovingKcal: usual,
      adjustKcal: adjust,
    });

    return {
      maintenance: budget.maintenanceKcal,
      safeRate: safeRateKgPerWeek(budget.maintenanceKcal),
      budget: budget.baseKcal,
    };
  }, [draft, usual, adjust]);

  if (draft === null) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  const maintenance = live?.maintenance ?? profile?.maintenanceKcal ?? 0;
  const safeRate = live?.safeRate ?? profile?.safeRateKgPerWeek ?? 0.25;
  const shown = live?.budget ?? budget;
  const losing = draft.goal === "lose";
  const tooFast =
    losing &&
    maintenance > 0 &&
    Math.abs(dailyDeltaKcal("lose", draft.rateKgPerWeek)) / maintenance >
      MAX_SAFE_DEFICIT_RATIO;

  const floor = lowestHealthyKg(draft.heightCm);
  const minor = draft.birthYear > now.getFullYear() - ADULT_AGE;
  const expectingLoss = losing && draft.expecting;
  const underFloor = losing && draft.weightKg < floor;
  const aimsUnderFloor = losing && (draft.targetWeightKg ?? floor) < floor;
  // Without a weight to aim at, Progrès would have no road to draw.
  const noTarget = draft.goal !== "maintain" && draft.targetWeightKg === null;
  // The server refuses the first four, so Enregistrer says so before the round trip does.
  const unsafe =
    minor || expectingLoss || underFloor || aimsUnderFloor || noTarget;
  const suggested = losing
    ? Math.max(floor, Math.round(draft.weightKg - 5))
    : Math.round(draft.weightKg + 5);

  const pickGoal = (next: Draft["goal"]) => {
    const picked = GOALS.find((option) => option.value === next);
    setDraft({
      ...draft,
      goal: next,
      rateKgPerWeek:
        next === "lose"
          ? Math.min(picked?.rate ?? draft.rateKgPerWeek, safeRate)
          : (picked?.rate ?? draft.rateKgPerWeek),
      targetWeightKg:
        next === "maintain"
          ? null
          : (draft.targetWeightKg ??
            (next === "lose"
              ? Math.max(floor, Math.round(draft.weightKg - 5))
              : Math.round(draft.weightKg + 5))),
    });
  };

  /*
    Each rate says what it takes from a day, the share of what this person
    spends, and when it arrives; the ones past a quarter are named as such
    before being touched.
  */
  const rates = RATES.map((rate) => {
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
      value: String(rate),
      label:
        date === null
          ? t("account.profile.rates.perWeek", { rate: kg(rate) })
          : t("account.profile.rates.byDate", { date }),
      // One shape whatever the figures, so a row keeps its height while they change.
      detail: losing
        ? maintenance === 0
          ? t("account.profile.rates.less", { kcal: formatKcal(daily) })
          : t("account.profile.rates.lessShare", {
              kcal: formatKcal(daily),
              percent: Math.round(part * 100),
            })
        : t("account.profile.rates.more", { kcal: formatKcal(daily) }),
      aside:
        date === null
          ? undefined
          : t("account.profile.rates.perWeek", { rate: kg(rate) }),
      tag:
        part > MAX_SAFE_DEFICIT_RATIO
          ? t("account.profile.rates.tooFast")
          : undefined,
      date,
    };
  });
  const arrival =
    rates.find((rate) => rate.value === String(draft.rateKgPerWeek))?.date ??
    null;
  // The road as saved is the one Progrès draws from the scale: same dates in both places.
  // While the goal or the target is being changed, only the chosen pace can say where it leads.
  const asSaved =
    initial !== null &&
    draft.goal === initial.goal &&
    draft.targetWeightKg === initial.targetWeightKg;
  const trendArrival =
    asSaved && projection !== null ? formatArrival(projection) : null;

  // A refused profile offers its own way out rather than a grey button alone.
  const fix = minor
    ? null
    : expectingLoss || underFloor
      ? {
          label: t("account.profile.fix.maintain"),
          handlePress: () => pickGoal("maintain"),
        }
      : aimsUnderFloor
        ? {
            label: t("account.profile.fix.aim", { kg: floor }),
            handlePress: () => setDraft({ ...draft, targetWeightKg: floor }),
          }
        : noTarget
          ? {
              label: t("account.profile.fix.aim", { kg: suggested }),
              handlePress: () =>
                setDraft({ ...draft, targetWeightKg: suggested }),
            }
          : null;

  const footer = [
    theme.text.caption,
    { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary },
  ];
  const warning = [
    theme.text.caption,
    { paddingHorizontal: theme.space.lg, color: theme.color.accentText },
  ];
  const sexLabel = t(`account.sex.${draft.sex}`);
  const eaten = USUAL_MEALS.filter(
    (meal) => !draft.skippedMoments.includes(meal.type)
  );
  const toggle = (section: "body" | "activity" | "meals") =>
    setOpen(open === section ? null : section);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View
        style={{
          paddingTop: sheetTop,
          paddingHorizontal: theme.space.sm,
          minHeight: sheetTop + 44,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("common.cancel")}
          style={{
            minWidth: 100,
            minHeight: 44,
            paddingHorizontal: theme.space.sm,
            justifyContent: "center",
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("common.cancel")}
          </Text>
        </Tap>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            theme.text.bodyStrong,
            { flex: 1, textAlign: "center", color: theme.color.ink },
          ]}
        >
          {t("account.profile.title")}
        </Text>
        <Tap
          disabled={saving || unsafe}
          onPress={() => void save()}
          accessibilityLabel={t("common.save")}
          accessibilityState={{ disabled: saving || unsafe, busy: saving }}
          dim={!saving}
          style={{
            minWidth: 100,
            minHeight: 44,
            paddingHorizontal: theme.space.sm,
            alignItems: "flex-end",
            justifyContent: "center",
          }}
        >
          {saving ? (
            <ActivityIndicator color={theme.color.accent} />
          ) : (
            <Text
              style={[
                theme.text.bodyStrong,
                { fontWeight: "700", color: theme.color.accentText },
              ]}
            >
              {t("common.save")}
            </Text>
          )}
        </Tap>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
          paddingBottom: insets.bottom + 24,
          gap: theme.space.xl,
        }}
      >
        {shown !== null && (
          <Budget
            value={shown}
            maintenance={maintenance}
            adjust={adjust}
            goal={draft.goal}
            dim={unsafe}
          />
        )}

        <Section label={t("account.profile.goal")}>
          <Segmented
            options={GOALS.map((option) => ({
              value: option.value,
              label: t(`account.profile.goals.${option.value}`),
            }))}
            value={draft.goal}
            onChange={(goal) => pickGoal(goal as Draft["goal"])}
          />
          {expectingLoss && (
            <Animated.View entering={appear} exiting={vanish} layout={settle}>
              <Text style={warning}>{t("account.profile.expecting")}</Text>
            </Animated.View>
          )}

          <Animated.View
            layout={settle}
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              padding: theme.space.lg,
              gap: theme.space.sm,
            }}
          >
            {draft.goal === "maintain" ? (
              <View>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {t("account.profile.stayAround")}
                </Text>
                <Text
                  style={[theme.text.figure, { color: theme.color.ink }]}
                >{`${formatKg(draft.weightKg)}\u00a0kg`}</Text>
              </View>
            ) : (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-end",
                    justifyContent: "space-between",
                    gap: theme.space.md,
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
                    >{`${formatKg(draft.weightKg)}\u00a0kg`}</Text>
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
                        minWidth: 110,
                        minHeight: 44,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: theme.space.xs,
                        paddingHorizontal: theme.space.md,
                        borderRadius: theme.radius.pill,
                        backgroundColor: theme.color.surface,
                      }}
                    >
                      <NumberField
                        value={draft.targetWeightKg}
                        onChange={(targetWeightKg) =>
                          setDraft({ ...draft, targetWeightKg })
                        }
                        placeholder={formatTargetKg(suggested)}
                        accessibilityLabel={t(
                          "account.profile.targetWeightKilos"
                        )}
                        style={[
                          theme.text.figure,
                          {
                            flex: 1,
                            minHeight: 44,
                            padding: 0,
                            textAlign: "right",
                            color: aimsUnderFloor
                              ? theme.color.accentText
                              : theme.color.ink,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          theme.text.meta,
                          { color: theme.color.inkSecondary },
                        ]}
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
                    justifyContent: "space-between",
                    gap: theme.space.md,
                  }}
                >
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {trendArrival === null
                      ? t("account.profile.atThisPace")
                      : t("account.profile.atYourPace")}
                  </Text>
                  <Text style={[theme.text.meta, { color: theme.color.ink }]}>
                    {draft.targetWeightKg === null
                      ? t("account.profile.pickTarget")
                      : trendArrival !== null
                        ? `${trendArrival.charAt(0).toUpperCase()}${trendArrival.slice(1)}`
                        : arrival === null
                          ? t("account.profile.noDate")
                          : t("account.profile.rates.byDate", {
                              date: arrival,
                            })}
                  </Text>
                </View>
              </>
            )}
          </Animated.View>
          {losing && (
            // Always there, as a fact or as a warning, so crossing the floor while typing moves nothing.
            <Animated.Text
              layout={settle}
              style={[
                footer,
                { minHeight: 36 },
                (underFloor || aimsUnderFloor) && {
                  color: theme.color.accentText,
                },
              ]}
            >
              {underFloor || aimsUnderFloor
                ? t("account.profile.floorWarning", { floor })
                : t("account.profile.floorFact", { floor })}
            </Animated.Text>
          )}
          {fix !== null && (
            <Animated.View entering={appear} exiting={vanish} layout={settle}>
              <Button
                label={fix.label}
                variant="secondary"
                onPress={fix.handlePress}
              />
            </Animated.View>
          )}
        </Section>

        {draft.goal !== "maintain" && (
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
                    accessibilityState={{ selected: active, checked: active }}
                    accessibilityLabel={`${option.label}. ${option.detail}${option.tag === undefined ? "" : `. ${option.tag}`}`}
                    style={{ paddingLeft: theme.space.lg }}
                  >
                    <View
                      style={{
                        minHeight: 58,
                        paddingVertical: 10,
                        paddingRight: theme.space.lg,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: theme.space.sm,
                        borderTopWidth:
                          index === 0 ? 0 : StyleSheet.hairlineWidth,
                        borderTopColor: theme.color.line,
                      }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "baseline",
                            justifyContent: "space-between",
                            gap: theme.space.sm,
                          }}
                        >
                          <Text
                            style={[
                              active ? theme.text.bodyStrong : theme.text.body,
                              { flexShrink: 1, color: theme.color.ink },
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
                              marginTop: 4,
                              backgroundColor: theme.color.surface,
                              borderRadius: theme.radius.pill,
                              paddingHorizontal: theme.space.sm,
                              paddingVertical: 3,
                            }}
                          >
                            <Text
                              numberOfLines={1}
                              style={[
                                theme.text.meta,
                                {
                                  fontSize: 12,
                                  lineHeight: 16,
                                  color: theme.color.accentText,
                                },
                              ]}
                            >
                              {option.tag}
                            </Text>
                          </View>
                        )}
                      </View>
                      {/* A fixed slot, so the words beside it keep their place whichever row is ticked. */}
                      <View style={{ width: 24, alignItems: "flex-end" }}>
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
              <Text
                style={[footer, tooFast && { color: theme.color.accentText }]}
              >
                {t("account.profile.maxPace", { rate: kg(safeRate) })}
              </Text>
            )}
          </Section>
        )}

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
              value={`${sexLabel}, ${draft.heightCm}\u00a0cm, ${formatKg(draft.weightKg)}\u00a0kg`}
              accessibilityValue={t(`account.profile.bodyA11y.${draft.sex}`, {
                sex: sexLabel,
                kg: formatKg(draft.weightKg),
                cm: draft.heightCm,
                year: draft.birthYear,
              })}
              open={open === "body"}
              onPress={() => toggle("body")}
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
                    paddingHorizontal: theme.space.lg,
                    paddingBottom: theme.space.md,
                    gap: theme.space.md,
                  }}
                >
                  <Segmented
                    options={[
                      { value: "male", label: t("account.sex.male") },
                      { value: "female", label: t("account.sex.female") },
                    ]}
                    value={draft.sex}
                    onChange={(sex) =>
                      setDraft({
                        ...draft,
                        sex: sex as Draft["sex"],
                        expecting: false,
                      })
                    }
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
                          { value: "no", label: t("account.profile.no") },
                          { value: "yes", label: t("account.profile.yes") },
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
                        paddingHorizontal: theme.space.lg,
                        paddingTop: theme.space.xs,
                        paddingBottom: theme.space.sm,
                        color: theme.color.inkSecondary,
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
              onPress={() => toggle("activity")}
            />
            {open === "activity" && (
              <Animated.View
                entering={appear}
                exiting={vanish}
                layout={settle}
                style={{
                  paddingHorizontal: theme.space.lg,
                  paddingBottom: theme.space.lg,
                  gap: theme.space.md,
                }}
              >
                {usual !== null ? (
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.positiveText },
                    ]}
                  >
                    {t("account.profile.readFromHealth")}
                  </Text>
                ) : healthStoreOffered() ? (
                  <>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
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
                ) : (
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {t("account.profile.typicalDayOnly")}
                  </Text>
                )}
              </Animated.View>
            )}

            <Disclosure
              label={t("account.profile.meals")}
              value={eaten.map((meal) => t(meal.label)).join(", ")}
              open={open === "meals"}
              onPress={() => toggle("meals")}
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
                          skippedMoments: on
                            ? // One meal a day always stays: a day of three fasts is not a habit to plan for.
                              draft.skippedMoments.length < 2
                              ? [...draft.skippedMoments, meal.type]
                              : draft.skippedMoments
                            : draft.skippedMoments.filter(
                                (one) => one !== meal.type
                              ),
                        })
                      }
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      style={{ paddingLeft: theme.space.xxl }}
                    >
                      <View
                        style={{
                          minHeight: 44,
                          paddingRight: theme.space.lg,
                          flexDirection: "row",
                          alignItems: "center",
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: theme.color.line,
                        }}
                      >
                        <Text
                          style={[
                            theme.text.body,
                            { flex: 1, color: theme.color.ink },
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
                      paddingHorizontal: theme.space.lg,
                      paddingVertical: theme.space.md,
                      color: theme.color.inkSecondary,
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

        {failed && (
          <Animated.View entering={appear} exiting={vanish} layout={settle}>
            <Text
              style={[
                theme.text.caption,
                {
                  paddingHorizontal: theme.space.lg,
                  color: theme.color.danger,
                },
              ]}
            >
              {t("account.profile.failed")}
            </Text>
          </Animated.View>
        )}
      </ScrollView>
    </View>
  );
}

/** The figure every choice moves, what it is made of, and for a moment how far it moved. */
function Budget({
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
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const previous = useRef(value);
  const [delta, setDelta] = useState(0);

  useEffect(() => {
    if (value === previous.current) return;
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
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.md,
        gap: 6,
        opacity: dim ? 0.5 : 1,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          gap: theme.space.sm,
        }}
      >
        <Text
          style={[
            theme.text.caption,
            { flex: 1, color: theme.color.inkSecondary },
          ]}
        >
          {t("account.dailyGoal")}
        </Text>
        {/* Its room is kept while empty, so the figure beside it never shifts. */}
        <Text
          numberOfLines={1}
          style={[
            theme.text.meta,
            { width: 76, textAlign: "right", color: theme.color.inkSecondary },
          ]}
        >
          {delta === 0
            ? ""
            : `${delta > 0 ? "+" : ""}${formatKcal(delta)}\u00a0cal`}
        </Text>
        <AnimatedNumber
          value={value}
          format={(figure) => `${formatKcal(figure)}\u00a0cal`}
          style={[theme.text.figure, { color: theme.color.ink }]}
        />
      </View>
      {maintenance > 0 && (
        <View
          style={{
            height: 8,
            borderRadius: 4,
            overflow: "hidden",
            flexDirection: "row",
            backgroundColor:
              goal === "gain" ? `${theme.color.accent}59` : theme.color.track,
          }}
        >
          <View
            style={{
              width: `${share * 100}%`,
              backgroundColor: theme.color.accent,
            }}
          />
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          gap: theme.space.sm,
        }}
      >
        <Text
          numberOfLines={1}
          style={[
            theme.text.caption,
            { flexShrink: 1, color: theme.color.inkSecondary },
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
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Animated.View layout={settle} style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{label}</Eyebrow>
      {children}
    </Animated.View>
  );
}

/** A grouped row that opens its settings in place, with its current value on the trailing side. */
function Disclosure({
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
}) {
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
          minHeight: 48,
          paddingRight: theme.space.md,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.sm,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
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
            { flex: 1, textAlign: "right", color: theme.color.inkSecondary },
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
}

/** One figure of the body, as a form row. */
function Measure({
  label,
  value,
  onChange,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ paddingLeft: theme.space.lg }}>
      <View
        style={{
          minHeight: 48,
          paddingRight: theme.space.lg,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.sm,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        }}
      >
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>
          {label}
        </Text>
        <NumberField
          value={value}
          onChange={onChange}
          accessibilityLabel={
            suffix === undefined
              ? label
              : t("account.profile.inUnit", { label, unit: suffix })
          }
          style={[
            theme.text.body,
            {
              minWidth: 60,
              minHeight: 44,
              padding: 0,
              textAlign: "right",
              color: theme.color.ink,
            },
          ]}
        />
        {suffix !== undefined && (
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {suffix}
          </Text>
        )}
      </View>
    </View>
  );
}
