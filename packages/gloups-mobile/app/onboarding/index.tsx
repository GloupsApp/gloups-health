import {
  ADULT_AGE,
  KCAL_PER_KG,
  ageFromBirthYear,
  computeDailyBudget,
  lowestHealthyKg,
  safeRateKgPerWeek,
} from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { NumberField } from "@/components/number-field";
import { Tap } from "@/components/tap";
import { getHealthBridge } from "@/health/bridge";
import { healthStoreOffered } from "@/health/offered";
import { connectHealth, healthConnected } from "@/health/sync";
import { formatNumber } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { useNow } from "@/lib/now";
import { useDayStore, todayKey } from "@/store/day";
import { useMeStore } from "@/store/me";
import type { ProfileDraft } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

type Draft = ProfileDraft;

const STEPS = 3;

const RATES = [0.25, 0.5, 0.75] as const;

const GOALS: { value: Draft["goal"]; rate: number; icon: IconName }[] = [
  { icon: "trendDown", rate: 0.5, value: "lose" },
  { icon: "equal", rate: 0, value: "maintain" },
  { icon: "trendUp", rate: 0.25, value: "gain" },
];

/** A first guess the person can move: five kilos is a season's worth of work, never below a healthy weight. */
const suggestTarget = (
  weightKg: number,
  heightCm: number,
  goal: Draft["goal"]
): number | null => {
  if (goal === "lose") {
    return Math.max(lowestHealthyKg(heightCm), Math.round(weightKg - 5));
  }

  if (goal === "gain") {
    return Math.round(weightKg + 5);
  }

  return null;
};

const Question = ({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View style={{ gap: theme.space.xl }}>
      <View style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}>
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {title}
        </Text>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {hint}
        </Text>
      </View>
      <View style={{ gap: theme.space.xl }}>{children}</View>
    </View>
  );
};

/** A grouped section, and under it what is wrong with its figures: a greyed button alone says nothing. */
const Group = ({
  hints,
  children,
}: {
  hints: (string | null)[];
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        {children}
      </View>
      {hints.map(
        (hint) =>
          hint !== null && (
            <Text
              key={hint}
              accessibilityLiveRegion="polite"
              style={[
                theme.text.caption,
                {
                  color: theme.color.danger,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {hint}
            </Text>
          )
      )}
    </View>
  );
};

/** The iOS segmented control: a sunken track, the chosen segment raised on it. */
const Segmented = <Value extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}) => {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        backgroundColor: theme.color.track,
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        padding: 2,
      }}
    >
      {options.map((option) => {
        const active = option.value === value;

        return (
          <Tap
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active, selected: active }}
            hitSlop={{ bottom: 4, top: 4 }}
            style={[
              {
                alignItems: "center",
                borderRadius: theme.radius.pill,
                flex: 1,
                justifyContent: "center",
                minHeight: 36,
                paddingHorizontal: theme.space.sm,
              },
              active && {
                backgroundColor:
                  theme.mode === "dark"
                    ? theme.color.surface
                    : theme.color.card,
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.12,
                shadowRadius: 3,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={[theme.text.label, { color: theme.color.ink }]}
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
};

/** What VoiceOver reads for a figure: its label, and its unit when it has one. */
const measureLabel = (
  t: TFunction,
  label: string,
  suffix: string | undefined
) => {
  if (suffix === undefined) {
    return label;
  }

  return suffix === "cm"
    ? t("account.onboarding.inCentimeters", { label })
    : t("account.onboarding.inKilos", { label });
};

/** A form row: the label, then the figure typed in on the trailing side. */
const Measure = ({
  label,
  value,
  onChange,
  suffix,
  wrong,
  first = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  wrong: boolean;
  first?: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={{ paddingLeft: theme.space.lg }}>
      <View
        style={{
          alignItems: "center",
          borderTopColor: theme.color.line,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: 52,
          paddingRight: theme.space.lg,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {label}
        </Text>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.xs,
          }}
        >
          <NumberField
            value={value}
            onChange={onChange}
            accessibilityLabel={measureLabel(t, label, suffix)}
            style={[
              theme.text.body,
              {
                color: wrong ? theme.color.danger : theme.color.ink,
                minHeight: 44,
                minWidth: 44,
                padding: 0,
                textAlign: "right",
              },
            ]}
          />
          {suffix !== undefined && (
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {suffix}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
};

/** The same bounds as the server on the birth year: a real one, and an adult's. */
const yearHintFor = (t: TFunction, birthYear: number, youngest: number) => {
  if (birthYear < 1920) {
    return t("account.onboarding.hints.year");
  }

  return birthYear > youngest
    ? t("account.onboarding.hints.adultsOnly", { age: ADULT_AGE })
    : null;
};

/** What the figures typed so far give, and what is wrong with them. */
const checkDraft = (draft: Draft, thisYear: number, t: TFunction) => {
  const body = {
    ageYears: ageFromBirthYear(draft.birthYear),
    heightCm: draft.heightCm,
    sex: draft.sex,
    weightKg: draft.weightKg,
  };

  const preview = computeDailyBudget({
    activityLevel: draft.activityLevel,
    body,
    goal: draft.goal,
    rateKgPerWeek: draft.rateKgPerWeek,
    targetWeightKg: draft.targetWeightKg,
  });

  const deficit = (draft.rateKgPerWeek * KCAL_PER_KG) / 7;
  // Nobody should leave onboarding on a pace their body cannot hold.
  const tenable = safeRateKgPerWeek(preview.maintenanceKcal);

  const tooFast =
    draft.goal === "lose" && deficit > preview.maintenanceKcal * 0.25;

  const floor = lowestHealthyKg(draft.heightCm);

  // The same bounds as the server, so "Terminer" never sends what it refuses.
  const youngest = thisYear - ADULT_AGE;

  const yearHint = yearHintFor(t, draft.birthYear, youngest);

  const heightHint =
    draft.heightCm < 100 || draft.heightCm > 250
      ? t("account.onboarding.hints.height")
      : null;

  const weightHint =
    draft.weightKg < 30 || draft.weightKg > 400
      ? t("account.onboarding.hints.weight")
      : null;

  const targetHint =
    draft.targetWeightKg !== null &&
    (draft.targetWeightKg < 30 || draft.targetWeightKg > 400)
      ? t("account.onboarding.hints.weight")
      : null;

  const underFloor =
    draft.goal === "lose" &&
    !draft.expecting &&
    (draft.weightKg < floor || (draft.targetWeightKg ?? floor) < floor);

  return {
    floor,
    heightHint,
    preview,
    targetHint,
    tenable,
    tooFast,
    underFloor,
    weightHint,
    yearHint,
  };
};

/** Whether the step on screen can be left: each one asks for its own figures. */
const readyAt = (
  step: number,
  draft: Draft,
  {
    yearHint,
    heightHint,
    weightHint,
    targetHint,
    underFloor,
  }: {
    yearHint: string | null;
    heightHint: string | null;
    weightHint: string | null;
    targetHint: string | null;
    underFloor: boolean;
  }
) =>
  [
    yearHint === null,
    heightHint === null && weightHint === null,
    yearHint === null &&
      heightHint === null &&
      weightHint === null &&
      targetHint === null &&
      !(draft.goal === "lose" && draft.expecting) &&
      !underFloor,
  ][step];

/** Health, offered once: what it fills in, and the button that asks for it. */
const HealthCard = ({
  asking,
  onConnect,
  onLater,
}: {
  asking: boolean;
  onConnect: () => void;
  onLater: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: theme.space.md,
        padding: theme.space.lg,
      }}
    >
      <View style={{ flexDirection: "row", gap: theme.space.md }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            borderRadius: 8,
            height: 30,
            justifyContent: "center",
            width: 30,
          }}
        >
          <Icon name="heart" fill={theme.color.danger} size={17} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
            {t("account.onboarding.healthCard.title", {
              store: t("account.healthStore.ios"),
            })}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("account.onboarding.healthCard.body")}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: theme.space.sm }}>
        <Button
          label={t("account.onboarding.healthCard.connect")}
          size="compact"
          loading={asking}
          onPress={onConnect}
        />
        <Button
          label={t("common.later")}
          size="compact"
          variant="ghost"
          disabled={asking}
          onPress={onLater}
        />
      </View>
    </View>
  );
};

/** The figure the three questions were for, before committing to it. */
const BudgetPreview = ({
  budget,
  baseKcal,
}: {
  budget: number | null;
  baseKcal: number;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {budget === null
          ? t("account.onboarding.dailyGoalWouldBe")
          : t("account.dailyGoal")}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={[theme.text.figure, { color: theme.color.ink }]}
      >
        {formatKcal(budget ?? baseKcal)}
        <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
          {"\u00A0cal"}
        </Text>
      </Text>
    </View>
  );
};

const OnboardingScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState(0);
  const thisYear = useNow().getFullYear();

  const [draft, setDraft] = useState<Draft>({
    // Stands in only until Health has a week of watch: a quiet guess costs nobody a meal.
    activityLevel: "light",
    birthYear: thisYear - 30,
    expecting: false,
    goal: "lose",
    heightCm: 175,
    rateKgPerWeek: 0.5,
    sex: "male",
    skippedMoments: [],
    targetWeightKg: 70,
    weightKg: 75,
  });

  const [budget, setBudget] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // The Health sheet only ever opens from the card's own button, never over a question.
  const [health, setHealth] = useState<"hidden" | "offer" | "asking">("hidden");

  const readBody = useCallback(async () => {
    const known = await getHealthBridge()
      ?.readBody()
      .catch(() => null);

    if (known === null || known === undefined) {
      return;
    }

    setDraft((current) => ({
      ...current,
      birthYear: known.birthYear ?? current.birthYear,
      heightCm: known.heightCm ?? current.heightCm,
      sex: known.sex ?? current.sex,
      weightKg: known.weightKg ?? current.weightKg,
    }));
  }, []);

  // Whatever Health already knows of the body is not asked twice.
  useEffect(() => {
    // Android has no store to connect: the card never shows there.
    const bridge = healthStoreOffered() ? getHealthBridge() : null;

    if (bridge === null) {
      return;
    }

    void (async () => {
      if (!(await bridge.isAvailable())) {
        return;
      }

      if (await healthConnected()) {
        await readBody();
      } else {
        setHealth("offer");
      }
    })();
  }, [readBody]);

  const connect = async () => {
    setHealth("asking");
    const granted = await connectHealth(getHealthBridge());
    setHealth("hidden");

    if (granted) {
      await readBody();
    }
  };

  const finish = async () => {
    setSaving(true);
    setSaveFailed(false);
    const result = await useMeStore.getState().saveProfile(draft);
    setSaving(false);

    if (result === null) {
      setSaveFailed(true);

      return;
    }

    setBudget(result);
    void useDayStore.getState().load(todayKey());
    // Let the figure land before leaving: it is the answer to three questions.
    setTimeout(() => router.replace("/(tabs)"), 900);
  };

  const {
    floor,
    heightHint,
    preview,
    targetHint,
    tenable,
    tooFast,
    underFloor,
    weightHint,
    yearHint,
  } = checkDraft(draft, thisYear, t);

  const ready = readyAt(step, draft, {
    heightHint,
    targetHint,
    underFloor,
    weightHint,
    yearHint,
  });

  const next = () => {
    if (step === STEPS - 1) {
      void finish();
    } else {
      setStep(step + 1);
    }
  };

  const last = step === STEPS - 1;

  const warning = [
    theme.text.caption,
    { color: theme.color.accentText, paddingHorizontal: theme.space.lg },
  ];

  return (
    <View
      style={{
        backgroundColor: theme.color.background,
        flex: 1,
        paddingTop: insets.top + theme.space.xs,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "space-between",
          paddingHorizontal: theme.space.sm,
        }}
      >
        {/* Nothing sits behind step 0: consent replaced this screen. */}
        <Tap
          onPress={() => {
            if (step === 0) {
              router.replace("/welcome");
            } else {
              setStep(step - 1);
            }
          }}
          accessibilityLabel={t("common.back")}
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 2,
            minHeight: 44,
            minWidth: 90,
          }}
        >
          <Icon
            name="back"
            size={20}
            weight="bold"
            color={theme.color.accentText}
          />
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("common.back")}
          </Text>
        </Tap>
        <View style={{ flexDirection: "row", gap: 4, width: 84 }}>
          {Array.from({ length: STEPS }, (_, index) => (
            <View
              key={index}
              style={{
                backgroundColor:
                  index <= step ? theme.color.accent : theme.color.track,
                borderRadius: theme.radius.pill,
                flex: 1,
                height: 4,
              }}
            />
          ))}
        </View>
        <Text
          accessibilityLabel={t("account.onboarding.stepLabel", {
            step: step + 1,
            total: STEPS,
          })}
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              minWidth: 90,
              paddingRight: theme.space.sm,
              textAlign: "right",
            },
          ]}
        >
          {t("account.onboarding.stepCount", { step: step + 1, total: STEPS })}
        </Text>
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: theme.space.xl,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.md,
        }}
      >
        {step === 0 && (
          <Question
            title={t("account.onboarding.who.title")}
            hint={t("account.onboarding.who.hint")}
          >
            <Segmented
              options={[
                { label: t("account.sex.male"), value: "male" },
                { label: t("account.sex.female"), value: "female" },
              ]}
              value={draft.sex}
              onChange={(sex) =>
                setDraft((current) => ({
                  ...current,
                  expecting: false,
                  sex,
                }))
              }
            />
            {draft.sex === "female" && (
              <Segmented
                options={[
                  {
                    label: t("account.onboarding.who.notExpecting"),
                    value: "no",
                  },
                  {
                    label: t("account.onboarding.who.expecting"),
                    value: "yes",
                  },
                ]}
                value={draft.expecting ? "yes" : "no"}
                onChange={(value) =>
                  setDraft((current) =>
                    // A deficit is not on the table: the goal steps back to maintaining.
                    value === "yes" && current.goal === "lose"
                      ? {
                          ...current,
                          expecting: true,
                          goal: "maintain",
                          rateKgPerWeek: 0,
                          targetWeightKg: null,
                        }
                      : { ...current, expecting: value === "yes" }
                  )
                }
              />
            )}
            <Group hints={[yearHint]}>
              <Measure
                first
                label={t("account.onboarding.who.birthYear")}
                value={draft.birthYear}
                onChange={(birthYear) =>
                  setDraft((current) => ({
                    ...current,
                    birthYear: Math.round(birthYear),
                  }))
                }
                wrong={yearHint !== null}
              />
            </Group>
          </Question>
        )}

        {step === 0 && health !== "hidden" && (
          <HealthCard
            asking={health === "asking"}
            onConnect={() => {
              void connect();
            }}
            onLater={() => setHealth("hidden")}
          />
        )}

        {step === 1 && (
          <Question
            title={t("account.onboarding.body.title")}
            hint={t("account.onboarding.body.hint")}
          >
            <Group hints={[heightHint, weightHint]}>
              <Measure
                first
                label={t("account.measure.height")}
                value={draft.heightCm}
                onChange={(heightCm) =>
                  setDraft((current) => ({
                    ...current,
                    heightCm: Math.round(heightCm),
                  }))
                }
                suffix="cm"
                wrong={heightHint !== null}
              />
              <Measure
                label={t("account.measure.weight")}
                value={draft.weightKg}
                onChange={(weightKg) =>
                  setDraft((current) => ({ ...current, weightKg }))
                }
                suffix="kg"
                wrong={weightHint !== null}
              />
            </Group>
          </Question>
        )}

        {step === 2 && (
          <Question
            title={t("account.onboarding.goal.title")}
            hint={t("account.onboarding.goal.hint")}
          >
            <View
              accessibilityRole="radiogroup"
              style={{
                backgroundColor: theme.color.card,
                borderRadius: theme.radius.card,
                overflow: "hidden",
              }}
            >
              {GOALS.map((option, index) => {
                const selected = draft.goal === option.value;

                return (
                  <Tap
                    key={option.value}
                    onPress={() =>
                      setDraft((current) => ({
                        ...current,
                        goal: option.value,
                        rateKgPerWeek:
                          option.value === "lose"
                            ? Math.min(option.rate, tenable)
                            : option.rate,
                        targetWeightKg: suggestTarget(
                          current.weightKg,
                          current.heightCm,
                          option.value
                        ),
                      }))
                    }
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, selected }}
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      paddingLeft: theme.space.lg,
                    }}
                  >
                    <View
                      style={{
                        alignItems: "center",
                        backgroundColor: theme.color.accent,
                        borderRadius: 7,
                        height: 30,
                        justifyContent: "center",
                        width: 30,
                      }}
                    >
                      <Icon
                        name={option.icon}
                        size={17}
                        weight="semibold"
                        color={theme.color.onPrimary}
                      />
                    </View>
                    <View
                      style={{
                        alignItems: "center",
                        borderTopColor: theme.color.line,
                        borderTopWidth:
                          index === 0 ? 0 : StyleSheet.hairlineWidth,
                        flex: 1,
                        flexDirection: "row",
                        gap: theme.space.md,
                        marginLeft: theme.space.md,
                        minHeight: 60,
                        paddingRight: theme.space.lg,
                        paddingVertical: 10,
                      }}
                    >
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text
                          style={[
                            theme.text.bodyStrong,
                            { color: theme.color.ink },
                          ]}
                        >
                          {t(`account.onboarding.goals.${option.value}.label`)}
                        </Text>
                        <Text
                          style={[
                            theme.text.caption,
                            { color: theme.color.inkSecondary },
                          ]}
                        >
                          {t(`account.onboarding.goals.${option.value}.detail`)}
                        </Text>
                      </View>
                      {selected && (
                        <Icon
                          name="check"
                          size={18}
                          weight="bold"
                          color={theme.color.accent}
                        />
                      )}
                    </View>
                  </Tap>
                );
              })}
            </View>
            {draft.expecting && (
              <Text style={warning}>
                {t("account.onboarding.goal.expecting")}
              </Text>
            )}

            {draft.targetWeightKg !== null && (
              <>
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                    {t("account.targetWeight")}
                  </Eyebrow>
                  <Group hints={[targetHint]}>
                    <View
                      style={{
                        alignItems: "center",
                        flexDirection: "row",
                        gap: theme.space.xs,
                        minHeight: 52,
                        paddingLeft: theme.space.lg,
                        paddingRight: theme.space.sm,
                      }}
                    >
                      <NumberField
                        value={draft.targetWeightKg}
                        onChange={(targetWeightKg) =>
                          setDraft((current) => ({
                            ...current,
                            targetWeightKg,
                          }))
                        }
                        accessibilityLabel={t(
                          "account.onboarding.goal.targetWeightKilos"
                        )}
                        style={[
                          theme.text.body,
                          {
                            color:
                              targetHint === null
                                ? theme.color.ink
                                : theme.color.danger,
                            minHeight: 44,
                            padding: 0,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          theme.text.body,
                          { color: theme.color.inkSecondary, flex: 1 },
                        ]}
                      >
                        kg
                      </Text>
                      <View
                        style={{
                          alignItems: "center",
                          backgroundColor: theme.color.surface,
                          borderRadius: theme.radius.pill,
                          flexDirection: "row",
                        }}
                      >
                        {([-1, 1] as const).map((delta) => (
                          <Tap
                            key={delta}
                            onPress={() =>
                              setDraft((current) =>
                                current.targetWeightKg === null
                                  ? current
                                  : {
                                      ...current,
                                      targetWeightKg:
                                        current.targetWeightKg + delta,
                                    }
                              )
                            }
                            accessibilityLabel={
                              delta < 0
                                ? t("account.onboarding.goal.kiloLess")
                                : t("account.onboarding.goal.kiloMore")
                            }
                            style={{
                              alignItems: "center",
                              borderLeftColor: theme.color.line,
                              borderLeftWidth:
                                delta > 0 ? StyleSheet.hairlineWidth : 0,
                              height: 36,
                              justifyContent: "center",
                              width: 48,
                            }}
                            hitSlop={4}
                          >
                            <Icon
                              name={delta < 0 ? "minus" : "plus"}
                              size={17}
                              weight="bold"
                            />
                          </Tap>
                        ))}
                      </View>
                    </View>
                  </Group>
                </View>
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                    {t("account.onboarding.goal.pace")}
                  </Eyebrow>
                  <Segmented
                    options={RATES.map((rate) => ({
                      label: t("account.onboarding.goal.rate", {
                        rate: formatNumber(rate),
                      }),
                      value: String(rate),
                    }))}
                    value={String(draft.rateKgPerWeek)}
                    onChange={(rate) =>
                      setDraft((current) => ({
                        ...current,
                        rateKgPerWeek: Number(rate),
                      }))
                    }
                  />
                  {tooFast && (
                    <Text style={warning}>
                      {t("account.onboarding.goal.tooFast", {
                        rate: formatNumber(tenable),
                      })}
                    </Text>
                  )}
                </View>
              </>
            )}
            {underFloor && (
              <Text style={warning}>
                {t("account.onboarding.goal.underFloor", { floor })}
              </Text>
            )}
          </Question>
        )}
      </ScrollView>

      <View
        style={{
          gap: theme.space.sm,
          paddingBottom: insets.bottom + theme.space.sm,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
      >
        {saveFailed && (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              theme.text.caption,
              {
                color: theme.color.danger,
                paddingHorizontal: theme.space.lg,
                textAlign: "center",
              },
            ]}
          >
            {t("account.onboarding.saveFailed")}
          </Text>
        )}
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.md,
          }}
        >
          {/* The figure the three questions were for, before committing to it. */}
          {last && (
            <BudgetPreview budget={budget} baseKcal={preview.baseKcal} />
          )}
          <Button
            label={last ? t("account.onboarding.finish") : t("common.continue")}
            loading={saving}
            disabled={!ready || budget !== null}
            onPress={next}
            style={last ? undefined : { flex: 1 }}
          />
        </View>
      </View>
    </View>
  );
};

export default OnboardingScreen;
